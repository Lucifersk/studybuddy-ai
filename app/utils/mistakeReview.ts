import type { Difficulty } from "../types";
import type { MistakeReviewRating, MistakeStatus } from "../services/mistakeTypes";

const DAY = 86_400_000;

export function mistakePriority(input: { mistakeCount: number; status: MistakeStatus; lastSeenAt: number; difficulty: Difficulty | null; topicScore?: number | null; examDate?: string | null }, now = Date.now()) {
  const repeat = Math.min(40, Math.max(0, input.mistakeCount - 1) * 10);
  const weakness = input.topicScore == null ? 12 : Math.max(0, Math.min(28, (100 - input.topicScore) * .28));
  const ageDays = Math.max(0, (now - input.lastSeenAt) / DAY);
  const recency = Math.max(0, 18 - ageDays * 1.5);
  const difficulty = input.difficulty === "hard" ? 10 : input.difficulty === "medium" ? 6 : 2;
  const examDays = input.examDate ? Math.ceil((Date.parse(`${input.examDate}T23:59:59Z`) - now) / DAY) : null;
  const exam = examDays !== null && examDays >= 0 && examDays <= 3 ? 18 : examDays !== null && examDays <= 14 ? 9 : 0;
  const state = input.status === "unresolved" ? 8 : input.status === "reviewing" ? 5 : input.status === "improving" ? 2 : -30;
  return Math.round((repeat + weakness + recency + difficulty + exam + state) * 10) / 10;
}

export function nextMistakeReviewState(input: { status: MistakeStatus; mistakeCount: number; successfulStreak: number }, rating: MistakeReviewRating, now = Date.now()) {
  if (rating === "still_confused") return { status: "unresolved" as const, successfulStreak: 0, successIncrement: 0, confusedIncrement: 1, nextReviewAt: now + DAY, resolvedAt: null };
  const streak = input.successfulStreak + 1;
  const resolved = rating === "got_it" && (input.mistakeCount <= 1 || streak >= 2);
  return { status: resolved ? "resolved" as const : "improving" as const, successfulStreak: streak, successIncrement: 1, confusedIncrement: 0, nextReviewAt: resolved ? null : now + 3 * DAY, resolvedAt: resolved ? now : null };
}

