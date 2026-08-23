import type { Difficulty } from "../types";
import type { MasteryStatus } from "../services/learningAnalyticsTypes";
import type { AdaptiveCandidate, AdaptivePerformance } from "../services/adaptivePracticeTypes";

export const ADAPTIVE_MAX_QUESTIONS = 30;
export const ADAPTIVE_RECENT_COOLDOWN = 5;
export const ADAPTIVE_DIFFICULTY_STREAK = 2;
export const ADAPTIVE_PRIORITY_WEIGHTS = { weakness: 50, mistake: 14, notebookMistake: 8, overdue: 10, coverage: 12, difficultyFit: 10, overexposure: 18 } as const;
const LEVELS: Difficulty[] = ["easy", "medium", "hard"];

export function normalizeAdaptiveQuestion(value: string) { return value.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim(); }
export function startingDifficulty(status: MasteryStatus): Difficulty { return status === "needs_review" ? "easy" : status === "strong" ? "hard" : "medium"; }
function difficultyIndex(value: Difficulty) { return LEVELS.indexOf(value); }

export function nextAdaptiveDifficulty(current: Difficulty, events: AdaptivePerformance[]): Difficulty {
  const graded = events.filter((event) => event.result !== "skipped").slice(-ADAPTIVE_DIFFICULTY_STREAK);
  if (graded.length < ADAPTIVE_DIFFICULTY_STREAK) return current;
  const assisted = graded.some((event) => event.hintUsed);
  const index = difficultyIndex(current);
  if (!assisted && graded.every((event) => event.result === "correct")) return LEVELS[Math.min(LEVELS.length - 1, index + 1)];
  if (graded.every((event) => event.result === "incorrect")) return LEVELS[Math.max(0, index - 1)];
  return current;
}

function weakness(status: MasteryStatus) { return status === "needs_review" ? 1 : status === "developing" ? .72 : status === "insufficient_data" ? .55 : status === "good" ? .3 : .15; }

export function adaptiveQuestionPriority(candidate: AdaptiveCandidate, desiredDifficulty: Difficulty, events: AdaptivePerformance[], now = Date.now()) {
  const topicEvents = events.filter((event) => event.topicKey === candidate.topicKey);
  const mistakes = topicEvents.slice(-5).filter((event) => event.result === "incorrect").length;
  const exposure = topicEvents.slice(-4).length;
  const topicCounts = new Map<string, number>(); for (const event of events) topicCounts.set(event.topicKey, (topicCounts.get(event.topicKey) || 0) + 1);
  const minimumCount = topicCounts.size ? Math.min(...topicCounts.values()) : 0;
  const coverage = Math.max(0, 2 - ((topicCounts.get(candidate.topicKey) || 0) - minimumCount));
  const daysUnused = candidate.lastUsedAt ? Math.min(10, Math.max(0, (now - candidate.lastUsedAt) / 86_400_000)) : 10;
  const sameTopicTail = events.slice(-2).filter((event) => event.topicKey === candidate.topicKey).length;
  return weakness(candidate.masteryStatus) * ADAPTIVE_PRIORITY_WEIGHTS.weakness
    + mistakes * ADAPTIVE_PRIORITY_WEIGHTS.mistake
    + Math.min(4, candidate.unresolvedMistakeCount || 0) * ADAPTIVE_PRIORITY_WEIGHTS.notebookMistake
    + (daysUnused / 10) * ADAPTIVE_PRIORITY_WEIGHTS.overdue
    + coverage * ADAPTIVE_PRIORITY_WEIGHTS.coverage
    - Math.abs(difficultyIndex(candidate.difficulty) - difficultyIndex(desiredDifficulty)) * ADAPTIVE_PRIORITY_WEIGHTS.difficultyFit
    - exposure * 3
    - (sameTopicTail >= 2 ? ADAPTIVE_PRIORITY_WEIGHTS.overexposure : 0)
    - Math.min(12, candidate.usedCount * 1.5);
}

export function chooseAdaptiveQuestion(candidates: AdaptiveCandidate[], desiredDifficulty: Difficulty, events: AdaptivePerformance[], now = Date.now()) {
  if (!candidates.length) return null;
  const recent = events.slice(-ADAPTIVE_RECENT_COOLDOWN);
  const recentIds = new Set(recent.map((event) => event.questionId));
  const available = candidates.filter((candidate) => !recentIds.has(candidate.id));
  const pool = available.length ? available : candidates.filter((candidate) => candidate.id !== events.at(-1)?.questionId);
  return [...(pool.length ? pool : candidates)].sort((a, b) => adaptiveQuestionPriority(b, desiredDifficulty, events, now) - adaptiveQuestionPriority(a, desiredDifficulty, events, now) || a.usedCount - b.usedCount || a.id.localeCompare(b.id))[0] || null;
}

export function adaptiveEvidenceValue(result: "correct" | "incorrect", difficulty: Difficulty, hintUsed: boolean) {
  const correct = difficulty === "hard" ? 100 : difficulty === "medium" ? 90 : 82;
  const incorrect = difficulty === "easy" ? 0 : difficulty === "medium" ? 15 : 30;
  const value = result === "correct" ? correct : incorrect;
  return hintUsed && result === "correct" ? Math.round(value * .78) : value;
}
