import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { LearningInsightsData, LearningInsightsSummary, LearningTrend, MasteryStatus, NormalizedLearningSignal, TopicInsight } from "./learningAnalyticsTypes.ts";
import { adaptiveEvidenceValue } from "../utils/adaptiveSelection.ts";

export const MASTERY_THRESHOLDS = { minimumSignals: 3, needsReviewMax: 39, developingMax: 59, goodMax: 79, trendMinimumSignals: 6, trendDelta: 8 } as const;
const SOURCE_WEIGHTS = { quiz: .45, review: .45, tutor: .1 } as const;
const DAY = 86_400_000;

type TopicSeed = { key: string; kind: TopicInsight["kind"]; id: string; title: string; parentTitle: string | null; studySetId: string | null; lectureId: string | null; chapterId: string | null; signals: NormalizedLearningSignal[] };
type SetRow = { study_set_id: string; study_set_title: string; source_type: string; generation_settings_json: string | null; chapter_id: string | null; chapter_title: string | null; chapter_lecture_id: string | null; lecture_title: string | null; full_lecture_id: string | null; full_lecture_title: string | null };
type ChapterRow = { chapter_id: string; chapter_title: string; lecture_id: string; lecture_title: string; study_set_id: string | null };
type SignalRow = { study_set_id: string; flashcard_id?: string; generation_settings_json?: string | null; outcome: string; created_at: number; chapter_id: string | null; chapter_title: string | null; chapter_lecture_id: string | null; lecture_title: string | null; full_lecture_id: string | null; full_lecture_title: string | null };
type TutorRow = { study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; outcome: string; weight: number; created_at: number; chapter_title: string | null; lecture_title: string | null };
type AdaptiveRow = { topic_key: string; topic_title: string; study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; difficulty: "easy" | "medium" | "hard"; outcome: "correct" | "incorrect"; hint_used: number; created_at: number };
type MistakeAnalyticsRow = { topic_key: string; topic_title: string; study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; mistake_count: number; last_seen_at: number };

function clamp(value: number) { return Math.max(0, Math.min(100, value)); }
function round(value: number) { return Math.round(clamp(value)); }
function ageWeight(createdAt: number, now: number) { return Math.max(.2, Math.pow(.5, Math.max(0, now - createdAt) / (90 * DAY))); }

export function statusForMastery(score: number | null, meaningfulSignals: number): MasteryStatus {
  if (score === null || meaningfulSignals < MASTERY_THRESHOLDS.minimumSignals) return "insufficient_data";
  if (score <= MASTERY_THRESHOLDS.needsReviewMax) return "needs_review";
  if (score <= MASTERY_THRESHOLDS.developingMax) return "developing";
  if (score <= MASTERY_THRESHOLDS.goodMax) return "good";
  return "strong";
}

export function calculateTopicTrend(signals: NormalizedLearningSignal[]): LearningTrend {
  const meaningful = signals.filter((signal) => signal.outcome !== "help_requested").sort((a, b) => a.createdAt - b.createdAt);
  if (meaningful.length < MASTERY_THRESHOLDS.trendMinimumSignals) return null;
  const split = Math.floor(meaningful.length / 2);
  const average = (items: NormalizedLearningSignal[]) => items.reduce((sum, item) => sum + item.value, 0) / items.length;
  const delta = average(meaningful.slice(split)) - average(meaningful.slice(0, split));
  if (delta >= MASTERY_THRESHOLDS.trendDelta) return "improving";
  if (delta <= -MASTERY_THRESHOLDS.trendDelta) return "needs_attention";
  return "stable";
}

export function calculateTopicMastery(signals: NormalizedLearningSignal[], now = Date.now()) {
  const meaningfulSignals = signals.filter((signal) => signal.outcome !== "help_requested").length;
  if (!signals.length) return { score: null, status: "insufficient_data" as const, meaningfulSignals, trend: null as LearningTrend };
  const buckets = new Map<NormalizedLearningSignal["sourceType"], { sum: number; weight: number }>();
  for (const signal of signals) {
    const weight = Math.max(.05, signal.weight) * ageWeight(signal.createdAt, now);
    const bucket = buckets.get(signal.sourceType) || { sum: 0, weight: 0 };
    bucket.sum += signal.value * weight; bucket.weight += weight; buckets.set(signal.sourceType, bucket);
  }
  let sum = 0; let sourceWeight = 0;
  for (const [source, bucket] of buckets) { const weight = SOURCE_WEIGHTS[source]; sum += (bucket.sum / bucket.weight) * weight; sourceWeight += weight; }
  const score = round(sum / sourceWeight);
  return { score, status: statusForMastery(score, meaningfulSignals), meaningfulSignals, trend: calculateTopicTrend(signals) };
}

function difficulty(raw: string | null | undefined) {
  try { const value = raw ? JSON.parse(raw) as { difficulty?: string } : {}; return value.difficulty === "easy" || value.difficulty === "hard" ? value.difficulty : "medium"; }
  catch { return "medium"; }
}
function quizValue(correct: boolean, level: string) { return correct ? level === "hard" ? 100 : level === "easy" ? 85 : 92 : level === "hard" ? 30 : level === "easy" ? 0 : 15; }
function reviewValue(rating: string) { return rating === "easy" ? 100 : rating === "good" ? 78 : rating === "hard" ? 35 : 0; }
function tutorValue(outcome: string) { return outcome === "correct_teach_back" ? 90 : outcome === "misconception" ? 35 : 50; }

function setTopic(row: Pick<SetRow, "study_set_id" | "study_set_title" | "chapter_id" | "chapter_title" | "chapter_lecture_id" | "lecture_title" | "full_lecture_id" | "full_lecture_title">): Omit<TopicSeed, "signals"> {
  if (row.chapter_id) return { key: `chapter:${row.chapter_id}`, kind: "chapter", id: row.chapter_id, title: row.chapter_title || row.study_set_title, parentTitle: row.lecture_title, studySetId: row.study_set_id, lectureId: row.chapter_lecture_id, chapterId: row.chapter_id };
  if (row.full_lecture_id) return { key: `lecture:${row.full_lecture_id}`, kind: "lecture", id: row.full_lecture_id, title: row.full_lecture_title || row.study_set_title, parentTitle: null, studySetId: row.study_set_id, lectureId: row.full_lecture_id, chapterId: null };
  return { key: `study-set:${row.study_set_id}`, kind: "study-set", id: row.study_set_id, title: row.study_set_title, parentTitle: null, studySetId: row.study_set_id, lectureId: null, chapterId: null };
}

function actions(seed: TopicSeed) {
  const result: TopicInsight["actions"] = [];
  if (seed.studySetId) result.push({ label: "Practice This Topic", href: `/adaptive?scope=study_set&studySet=${encodeURIComponent(seed.studySetId)}&topicKey=${encodeURIComponent(seed.key)}`, primary: true }, { label: "Review Flashcards", href: `/review?studySet=${encodeURIComponent(seed.studySetId)}` }, { label: "Take Quiz", href: `/study/${encodeURIComponent(seed.studySetId)}` });
  if (seed.lectureId) result.push({ label: "Open Lecture", href: `/lecture/${encodeURIComponent(seed.lectureId)}` }, { label: "Ask Buddy", href: `/lecture/${encodeURIComponent(seed.lectureId)}?tab=tutor` });
  return result;
}

function explanation(signals: NormalizedLearningSignal[], quizAccuracy: number | null, hardAgainCount: number, status: MasteryStatus) {
  if (status === "insufficient_data") return "More practice is needed before Buddy can estimate your progress.";
  const wrong = signals.filter((signal) => signal.sourceType === "quiz" && signal.outcome === "incorrect").length;
  if (status === "needs_review" && wrong) return `${wrong} recent or repeated quiz answer${wrong === 1 ? " was" : "s were"} incorrect.`;
  if ((status === "needs_review" || status === "developing") && hardAgainCount) return `${hardAgainCount} flashcard review${hardAgainCount === 1 ? " was" : "s were"} rated Hard or Again.`;
  if (quizAccuracy !== null && quizAccuracy >= 80) return `Quiz accuracy is ${quizAccuracy}% across the available evidence.`;
  return "Recent quiz and flashcard activity are moving this topic forward.";
}

function insight(seed: TopicSeed, now: number): TopicInsight {
  const mastery = calculateTopicMastery(seed.signals, now);
  const quizzes = seed.signals.filter((signal) => signal.sourceType === "quiz");
  const reviews = seed.signals.filter((signal) => signal.sourceType === "review");
  const quizAccuracy = quizzes.length ? round(100 * quizzes.filter((signal) => signal.outcome === "correct").length / quizzes.length) : null;
  const reviewSuccessRate = reviews.length ? round(100 * reviews.filter((signal) => signal.outcome === "good" || signal.outcome === "easy").length / reviews.length) : null;
  const hardAgainCount = reviews.filter((signal) => signal.outcome === "hard" || signal.outcome === "again").length;
  const last = seed.signals.reduce((value, signal) => Math.max(value, signal.createdAt), 0);
  const { signals: _signals, ...topic } = seed;
  void _signals;
  return { ...topic, score: mastery.status === "insufficient_data" ? null : mastery.score, status: mastery.status, trend: mastery.trend, confidence: mastery.meaningfulSignals >= 12 ? "strong" : mastery.meaningfulSignals >= 6 ? "growing" : "limited", signalCount: mastery.meaningfulSignals, quizAccuracy, quizAnswerCount: quizzes.length, reviewSuccessRate, reviewCount: reviews.length, hardAgainCount, tutorSignalCount: seed.signals.filter((signal) => signal.sourceType === "tutor").length, lastActivityAt: last ? new Date(last).toISOString() : null, explanation: explanation(seed.signals, quizAccuracy, hardAgainCount, mastery.status), actions: actions(seed) };
}

export async function getLearningInsights(db: D1DatabaseLike, userId: string, now = Date.now()): Promise<LearningInsightsData> {
  const topicJoin = `FROM study_sets s LEFT JOIN chapter_study_sets cs ON cs.study_set_id = s.id AND cs.user_id = s.user_id LEFT JOIN lecture_chapters c ON c.id = cs.chapter_id AND c.user_id = s.user_id LEFT JOIN lectures cl ON cl.id = c.lecture_id AND cl.user_id = s.user_id LEFT JOIN lecture_study_sets ls ON ls.study_set_id = s.id AND ls.user_id = s.user_id LEFT JOIN lectures fl ON fl.id = ls.lecture_id AND fl.user_id = s.user_id`;
  const [sets, chapters, quizRows, reviewRows, tutorRows, adaptiveRows, mistakeRows] = await Promise.all([
    db.prepare(`SELECT s.id study_set_id, s.title study_set_title, s.source_type, s.generation_settings_json, c.id chapter_id, c.title chapter_title, c.lecture_id chapter_lecture_id, cl.title lecture_title, fl.id full_lecture_id, fl.title full_lecture_title ${topicJoin} WHERE s.user_id = ?`).bind(userId).all<SetRow>(),
    db.prepare(`SELECT c.id chapter_id, c.title chapter_title, c.lecture_id, l.title lecture_title, mapped.id study_set_id FROM lecture_chapters c INNER JOIN lectures l ON l.id = c.lecture_id AND l.user_id = c.user_id LEFT JOIN chapter_study_sets cs ON cs.chapter_id = c.id AND cs.user_id = c.user_id LEFT JOIN study_sets mapped ON mapped.id = cs.study_set_id AND mapped.user_id = c.user_id WHERE c.user_id = ? AND c.study_relevant = 1`).bind(userId).all<ChapterRow>(),
    db.prepare(`SELECT s.id study_set_id, s.generation_settings_json, CASE WHEN qa.was_correct = 1 THEN 'correct' ELSE 'incorrect' END outcome, a.completed_at created_at, c.id chapter_id, c.title chapter_title, c.lecture_id chapter_lecture_id, cl.title lecture_title, fl.id full_lecture_id, fl.title full_lecture_title FROM quiz_answers qa INNER JOIN quiz_attempts a ON a.id = qa.attempt_id INNER JOIN study_sets s ON s.id = a.study_set_id AND s.user_id = a.user_id LEFT JOIN chapter_study_sets cs ON cs.study_set_id = s.id AND cs.user_id = s.user_id LEFT JOIN lecture_chapters c ON c.id = cs.chapter_id AND c.user_id = s.user_id LEFT JOIN lectures cl ON cl.id = c.lecture_id AND cl.user_id = s.user_id LEFT JOIN lecture_study_sets ls ON ls.study_set_id = s.id AND ls.user_id = s.user_id LEFT JOIN lectures fl ON fl.id = ls.lecture_id AND fl.user_id = s.user_id WHERE a.user_id = ? ORDER BY a.completed_at ASC`).bind(userId).all<SignalRow>(),
    db.prepare(`SELECT s.id study_set_id, re.flashcard_id, re.rating outcome, re.reviewed_at created_at, c.id chapter_id, c.title chapter_title, c.lecture_id chapter_lecture_id, cl.title lecture_title, fl.id full_lecture_id, fl.title full_lecture_title FROM flashcard_review_events re INNER JOIN flashcards f ON f.id = re.flashcard_id INNER JOIN study_sets s ON s.id = f.study_set_id AND s.user_id = re.user_id LEFT JOIN chapter_study_sets cs ON cs.study_set_id = s.id AND cs.user_id = s.user_id LEFT JOIN lecture_chapters c ON c.id = cs.chapter_id AND c.user_id = s.user_id LEFT JOIN lectures cl ON cl.id = c.lecture_id AND cl.user_id = s.user_id LEFT JOIN lecture_study_sets ls ON ls.study_set_id = s.id AND ls.user_id = s.user_id LEFT JOIN lectures fl ON fl.id = ls.lecture_id AND fl.user_id = s.user_id WHERE re.user_id = ? ORDER BY re.reviewed_at ASC`).bind(userId).all<SignalRow>(),
    db.prepare(`SELECT s.id study_set_id, l.id lecture_id, c.id chapter_id, t.outcome, t.weight, t.created_at, c.title chapter_title, l.title lecture_title FROM topic_learning_signals t LEFT JOIN study_sets s ON s.id = t.study_set_id AND s.user_id = t.user_id LEFT JOIN lecture_chapters c ON c.id = t.chapter_id AND c.user_id = t.user_id LEFT JOIN lectures l ON l.id = t.lecture_id AND l.user_id = t.user_id WHERE t.user_id = ? ORDER BY t.created_at ASC`).bind(userId).all<TutorRow>(),
    db.prepare(`SELECT topic_key,topic_title,study_set_id,lecture_id,chapter_id,difficulty,result outcome,hint_used,created_at FROM adaptive_answer_events WHERE user_id=? AND result IN ('correct','incorrect') ORDER BY created_at ASC`).bind(userId).all<AdaptiveRow>(),
    db.prepare(`SELECT topic_key,topic_title,study_set_id,lecture_id,chapter_id,mistake_count,last_seen_at FROM mistake_records WHERE user_id=? AND status<>'resolved' AND mistake_count>1 ORDER BY last_seen_at ASC`).bind(userId).all<MistakeAnalyticsRow>(),
  ]);
  const topics = new Map<string, TopicSeed>();
  for (const row of sets.results) { const seed = setTopic(row); topics.set(seed.key, { ...seed, signals: [] }); }
  for (const row of chapters.results) { const key = `chapter:${row.chapter_id}`; if (!topics.has(key)) topics.set(key, { key, kind: "chapter", id: row.chapter_id, title: row.chapter_title, parentTitle: row.lecture_title, studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id, signals: [] }); }
  const setById = new Map(sets.results.map((row) => [row.study_set_id, row]));
  const addSetSignal = (row: SignalRow, signal: NormalizedLearningSignal) => { const source = setById.get(row.study_set_id); if (!source) return; const key = setTopic(source).key; topics.get(key)?.signals.push(signal); };
  for (const row of quizRows.results) { const level = difficulty(row.generation_settings_json); addSetSignal(row, { sourceType: "quiz", outcome: row.outcome, value: quizValue(row.outcome === "correct", level), weight: 1, createdAt: Number(row.created_at) }); }
  for (const row of reviewRows.results) addSetSignal(row, { sourceType: "review", outcome: row.outcome, value: reviewValue(row.outcome), weight: 1, createdAt: Number(row.created_at) });
  for (const row of tutorRows.results) {
    const key = row.chapter_id ? `chapter:${row.chapter_id}` : row.study_set_id ? `study-set:${row.study_set_id}` : row.lecture_id ? `lecture:${row.lecture_id}` : "";
    if (key && !topics.has(key)) topics.set(key, { key, kind: row.chapter_id ? "chapter" : row.study_set_id ? "study-set" : "lecture", id: row.chapter_id || row.study_set_id || row.lecture_id!, title: row.chapter_title || row.lecture_title || "Saved topic", parentTitle: row.chapter_id ? row.lecture_title : null, studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id, signals: [] });
    const seed = topics.get(key); if (seed) seed.signals.push({ sourceType: "tutor", outcome: row.outcome, value: tutorValue(row.outcome), weight: Math.min(1, Math.max(.1, Number(row.weight))), createdAt: Number(row.created_at) });
  }
  for (const row of adaptiveRows.results) {
    if (!topics.has(row.topic_key)) topics.set(row.topic_key, { key: row.topic_key, kind: row.chapter_id ? "chapter" : row.lecture_id ? "lecture" : "study-set", id: row.chapter_id || row.lecture_id || row.study_set_id || row.topic_key, title: row.topic_title, parentTitle: null, studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id, signals: [] });
    topics.get(row.topic_key)?.signals.push({ sourceType: "quiz", outcome: row.outcome, value: adaptiveEvidenceValue(row.outcome, row.difficulty, Boolean(row.hint_used)), weight: .9, createdAt: Number(row.created_at) });
  }
  for (const row of mistakeRows.results) {
    if (!topics.has(row.topic_key)) topics.set(row.topic_key, { key: row.topic_key, kind: row.chapter_id ? "chapter" : row.lecture_id ? "lecture" : "study-set", id: row.chapter_id || row.lecture_id || row.study_set_id || row.topic_key, title: row.topic_title, parentTitle: null, studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id, signals: [] });
    topics.get(row.topic_key)?.signals.push({ sourceType: "quiz", outcome: "incorrect", value: 12, weight: Math.min(.6, .2 + Number(row.mistake_count) * .08), createdAt: Number(row.last_seen_at) });
  }
  const all = [...topics.values()].map((seed) => insight(seed, now)).sort((a, b) => (b.lastActivityAt || "").localeCompare(a.lastActivityAt || "") || a.title.localeCompare(b.title));
  const weakTopics = all.filter((topic) => topic.status === "needs_review" || topic.status === "developing").sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
  const strongTopics = all.filter((topic) => topic.status === "strong").sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const combinedQuiz = [...quizRows.results.map((row) => ({ outcome: row.outcome, created_at: row.created_at })), ...adaptiveRows.results.map((row) => ({ outcome: row.outcome, created_at: row.created_at }))];
  const totalQuiz = combinedQuiz.length; const correctQuiz = combinedQuiz.filter((row) => row.outcome === "correct").length;
  const recentStart = now - 7 * DAY; const recentQuiz = combinedQuiz.filter((row) => Number(row.created_at) >= recentStart); const recentReviews = reviewRows.results.filter((row) => Number(row.created_at) >= recentStart);
  const reviewedCards = new Set(reviewRows.results.map((row) => row.flashcard_id).filter(Boolean)).size;
  return { generatedAt: new Date(now).toISOString(), overview: { topicsStudied: all.filter((topic) => topic.signalCount > 0).length, reviewsCompleted: reviewRows.results.length, quizAccuracy: totalQuiz ? round(100 * correctQuiz / totalQuiz) : null, cardsReviewed: reviewedCards, needsReview: all.filter((topic) => topic.status === "needs_review").length, developing: all.filter((topic) => topic.status === "developing").length, strong: strongTopics.length }, recent: { days: 7, quizAccuracy: recentQuiz.length ? round(100 * recentQuiz.filter((row) => row.outcome === "correct").length / recentQuiz.length) : null, flashcardsReviewed: recentReviews.length, topicsImproved: all.filter((topic) => topic.trend === "improving").length }, topics: all, weakTopics, strongTopics };
}

export async function getLearningInsightsSummary(db: D1DatabaseLike, userId: string, now = Date.now()): Promise<LearningInsightsSummary> {
  const data = await getLearningInsights(db, userId, now);
  return { overview: data.overview, weakTopics: data.weakTopics.slice(0, 3), strongTopics: data.strongTopics.slice(0, 3) };
}
