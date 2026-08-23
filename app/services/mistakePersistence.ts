import { mistakePriority, nextMistakeReviewState } from "../utils/mistakeReview.ts";
import { mistakeFailureStatement } from "./mistakeCapture.ts";
import type { MistakeNotebookData, MistakeRecord, MistakeReviewRating, MistakeSourceType, MistakeStatus } from "./mistakeTypes.ts";
import { completeStudyPlanTaskByType } from "./studyPlanPersistence.ts";
import { StudyPersistenceError, type D1DatabaseLike } from "./studyPersistence.ts";

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const DAY = 86_400_000;
const SOURCE_GROUPS = { quiz: ["quiz_incorrect"], flashcards: ["flashcard_again", "flashcard_repeated_hard"], adaptive: ["adaptive_incorrect", "adaptive_skipped"], tutor: ["misconception", "teach_back_gap"] } as const;

type Row = { id: string; dedupe_key: string; study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; source_conversation_id: string | null; topic_key: string; topic_title: string; source_type: MistakeSourceType; prompt: string; user_answer: string | null; correct_answer: string | null; explanation: string | null; difficulty: "easy" | "medium" | "hard" | null; status: MistakeStatus; mistake_count: number; successful_review_count: number; successful_streak: number; confused_review_count: number; first_seen_at: number; last_seen_at: number; next_review_at: number | null; resolved_at: number | null };
type QuizBackfill = { question_id: string; study_set_id: string; title: string; question: string; options_json: string; correct_index: number; selected_index: number; completed_at: number };
type FlashBackfill = { flashcard_id: string; study_set_id: string; title: string; question: string; answer: string; rating: "again" | "hard"; reviewed_at: number; hard_count: number };
type AdaptiveBackfill = { question_bank_id: string | null; topic_key: string; topic_title: string; study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; difficulty: "easy" | "medium" | "hard"; result: "incorrect" | "skipped"; selected_index: number | null; question_snapshot: string; options_json: string; correct_index: number; explanation: string; created_at: number };

function options(value: string) { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed.map(String) : []; } catch { return []; } }
function sourceLabel(type: MistakeSourceType): MistakeRecord["sourceLabel"] { return type.startsWith("quiz") ? "Quiz" : type.startsWith("flashcard") ? "Flashcards" : type.startsWith("adaptive") ? "Adaptive" : "Tutor"; }
function sourceHref(row: Row) { return row.lecture_id ? `/lecture/${encodeURIComponent(row.lecture_id)}${row.source_type === "misconception" || row.source_type === "teach_back_gap" ? "?tab=tutor" : ""}` : row.study_set_id ? `/study/${encodeURIComponent(row.study_set_id)}` : null; }
function mapRow(row: Row, now: number, topicScores: Map<string, number | null>, examDate: string | null): MistakeRecord {
  return { id: row.id, topicKey: row.topic_key, topicTitle: row.topic_title, sourceType: row.source_type, sourceLabel: sourceLabel(row.source_type), prompt: row.prompt, userAnswer: row.user_answer, correctAnswer: row.correct_answer, explanation: row.explanation, difficulty: row.difficulty, status: row.status, mistakeCount: Number(row.mistake_count), successfulReviewCount: Number(row.successful_review_count), successfulStreak: Number(row.successful_streak), confusedReviewCount: Number(row.confused_review_count), firstSeenAt: new Date(row.first_seen_at).toISOString(), lastSeenAt: new Date(row.last_seen_at).toISOString(), nextReviewAt: row.next_review_at ? new Date(row.next_review_at).toISOString() : null, resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null, priority: mistakePriority({ mistakeCount: Number(row.mistake_count), status: row.status, lastSeenAt: Number(row.last_seen_at), difficulty: row.difficulty, topicScore: topicScores.get(row.topic_key), examDate }, now), source: { studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id, conversationId: row.source_conversation_id, href: sourceHref(row) } };
}

export async function ensureMistakeBackfill(db: D1DatabaseLike, userId: string, now = Date.now()) {
  const done = await db.prepare("SELECT user_id FROM mistake_backfills WHERE user_id=? LIMIT 1").bind(userId).first<{ user_id: string }>();
  if (done) return false;
  const cutoff = now - 90 * DAY;
  const [quiz, flash, adaptive, existing] = await Promise.all([
    db.prepare(`SELECT q.id question_id,s.id study_set_id,s.title,q.question,q.options_json,q.correct_index,qa.selected_index,a.completed_at FROM quiz_answers qa INNER JOIN quiz_attempts a ON a.id=qa.attempt_id INNER JOIN quiz_questions q ON q.id=qa.question_id INNER JOIN study_sets s ON s.id=a.study_set_id AND s.user_id=a.user_id WHERE a.user_id=? AND qa.was_correct=0 AND a.completed_at>=? ORDER BY a.completed_at DESC LIMIT 100`).bind(userId, cutoff).all<QuizBackfill>(),
    db.prepare(`SELECT f.id flashcard_id,s.id study_set_id,s.title,f.question,f.answer,re.rating,re.reviewed_at,(SELECT COUNT(*) FROM flashcard_review_events h WHERE h.user_id=re.user_id AND h.flashcard_id=re.flashcard_id AND h.rating='hard' AND h.reviewed_at>=?) hard_count FROM flashcard_review_events re INNER JOIN flashcards f ON f.id=re.flashcard_id INNER JOIN study_sets s ON s.id=f.study_set_id AND s.user_id=re.user_id WHERE re.user_id=? AND re.reviewed_at>=? AND re.rating IN ('again','hard') ORDER BY re.reviewed_at DESC LIMIT 100`).bind(cutoff, userId, cutoff).all<FlashBackfill>(),
    db.prepare(`SELECT question_bank_id,topic_key,topic_title,study_set_id,lecture_id,chapter_id,difficulty,result,selected_index,question_snapshot,options_json,correct_index,explanation,created_at FROM adaptive_answer_events WHERE user_id=? AND result IN ('incorrect','skipped') AND created_at>=? ORDER BY created_at DESC LIMIT 100`).bind(userId, cutoff).all<AdaptiveBackfill>(),
    db.prepare("SELECT dedupe_key FROM mistake_records WHERE user_id=? LIMIT 500").bind(userId).all<{ dedupe_key: string }>(),
  ]);
  const existingKeys = new Set(existing.results.map((row) => row.dedupe_key)); const statements = [];
  for (const row of quiz.results) { const key = `quiz:${row.question_id}`; if (existingKeys.has(key)) continue; const list = options(row.options_json); statements.push(mistakeFailureStatement(db, userId, { dedupeKey: key, studySetId: row.study_set_id, sourceQuestionId: row.question_id, topicKey: `study-set:${row.study_set_id}`, topicTitle: row.title, sourceType: "quiz_incorrect", prompt: row.question, userAnswer: list[row.selected_index] || "No answer", correctAnswer: list[row.correct_index] || null }, row.completed_at)); }
  for (const row of flash.results) { if (row.rating === "hard" && Number(row.hard_count) < 2) continue; const key = `flashcard:${row.flashcard_id}`; if (existingKeys.has(key)) continue; statements.push(mistakeFailureStatement(db, userId, { dedupeKey: key, studySetId: row.study_set_id, sourceFlashcardId: row.flashcard_id, topicKey: `study-set:${row.study_set_id}`, topicTitle: row.title, sourceType: row.rating === "again" ? "flashcard_again" : "flashcard_repeated_hard", prompt: row.question, userAnswer: row.rating === "again" ? "Rated Again" : "Rated Hard repeatedly", correctAnswer: row.answer }, row.reviewed_at)); }
  for (const row of adaptive.results) { const key = `adaptive:${row.topic_key}`; if (existingKeys.has(key)) continue; const list = options(row.options_json); statements.push(mistakeFailureStatement(db, userId, { dedupeKey: key, studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id, topicKey: row.topic_key, topicTitle: row.topic_title, sourceType: row.result === "skipped" ? "adaptive_skipped" : "adaptive_incorrect", prompt: row.question_snapshot, userAnswer: row.selected_index === null ? "Skipped" : list[row.selected_index] || null, correctAnswer: list[row.correct_index] || null, explanation: row.explanation, difficulty: row.difficulty }, row.created_at)); }
  statements.push(db.prepare("INSERT OR IGNORE INTO mistake_backfills (user_id,cutoff_at,completed_at) VALUES (?,?,?)").bind(userId, cutoff, now));
  await db.batch(statements);
  return true;
}

export async function getMistakeNotebook(db: D1DatabaseLike, userId: string, input: { source?: string | null; topic?: string | null; q?: string | null } = {}, now = Date.now()): Promise<MistakeNotebookData> {
  await ensureMistakeBackfill(db, userId, now);
  const [rows, scores, exam] = await Promise.all([
    db.prepare("SELECT * FROM mistake_records WHERE user_id=? ORDER BY last_seen_at DESC LIMIT 300").bind(userId).all<Row>(),
    db.prepare("SELECT topic_key,AVG(CASE WHEN outcome='correct' OR outcome='correct_teach_back' THEN 90 ELSE 25 END) score FROM (SELECT topic_key,result outcome FROM adaptive_answer_events WHERE user_id=? UNION ALL SELECT COALESCE('study-set:'||study_set_id,'lecture:'||lecture_id) topic_key,outcome FROM topic_learning_signals WHERE user_id=?) GROUP BY topic_key").bind(userId, userId).all<{ topic_key: string; score: number }>(),
    db.prepare("SELECT exam_date FROM study_plans WHERE user_id=? AND status='active' ORDER BY updated_at DESC LIMIT 1").bind(userId).first<{ exam_date: string | null }>(),
  ]);
  const scoreMap = new Map(scores.results.map((row) => [row.topic_key, row.score == null ? null : Number(row.score)]));
  const all = rows.results.map((row) => mapRow(row, now, scoreMap, exam?.exam_date || null)).sort((a, b) => b.priority - a.priority || b.lastSeenAt.localeCompare(a.lastSeenAt));
  const summary = { needsReview: all.filter((row) => row.status === "unresolved" || row.status === "reviewing").length, repeated: all.filter((row) => row.mistakeCount > 1 && row.status !== "resolved").length, improving: all.filter((row) => row.status === "improving").length, resolved: all.filter((row) => row.status === "resolved").length };
  const topicCounts = new Map<string, { key: string; title: string; count: number }>(); for (const row of all) { const item = topicCounts.get(row.topicKey) || { key: row.topicKey, title: row.topicTitle, count: 0 }; item.count += 1; topicCounts.set(row.topicKey, item); }
  const sourceTypes = input.source && input.source in SOURCE_GROUPS ? new Set(SOURCE_GROUPS[input.source as keyof typeof SOURCE_GROUPS]) : null;
  const q = input.q?.trim().toLocaleLowerCase() || "";
  const mistakes = all.filter((row) => (!sourceTypes || sourceTypes.has(row.sourceType as never)) && (!input.topic || row.topicKey === input.topic) && (!q || `${row.topicTitle} ${row.prompt}`.toLocaleLowerCase().includes(q)));
  return { generatedAt: new Date(now).toISOString(), summary, topics: [...topicCounts.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)), mistakes };
}

export async function getSmartMistakeReview(db: D1DatabaseLike, userId: string, count = 10, now = Date.now()) {
  const size = [5, 10, 15, 20].includes(count) ? count : 10;
  const notebook = await getMistakeNotebook(db, userId, {}, now);
  const due = notebook.mistakes.filter((row) => row.status !== "resolved" && (!row.nextReviewAt || Date.parse(row.nextReviewAt) <= now));
  const fallback = notebook.mistakes.filter((row) => row.status !== "resolved" && !due.includes(row));
  const ranked = [...due, ...fallback]; const selected: MistakeRecord[] = []; const topicCounts = new Map<string, number>();
  for (const maximumPerTopic of [2, Number.POSITIVE_INFINITY]) {
    for (const row of ranked) { if (selected.length >= size) break; if (selected.some((item) => item.id === row.id)) continue; if ((topicCounts.get(row.topicKey) || 0) >= maximumPerTopic) continue; selected.push(row); topicCounts.set(row.topicKey, (topicCounts.get(row.topicKey) || 0) + 1); }
  }
  return { count: selected.length, mistakes: selected };
}

export async function saveMistakeReview(db: D1DatabaseLike, userId: string, mistakeId: string, raw: unknown, now = Date.now()) {
  if (!ID.test(mistakeId)) throw new StudyPersistenceError("Mistake not found.", 404);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new StudyPersistenceError("Review details are invalid.", 400);
  const input = raw as Record<string, unknown>; const rating = input.rating as MistakeReviewRating; const clientKey = typeof input.clientReviewKey === "string" && ID.test(input.clientReviewKey) ? input.clientReviewKey : "";
  if (!clientKey || !["still_confused", "getting_better", "got_it"].includes(rating)) throw new StudyPersistenceError("Review rating is invalid.", 400);
  const duplicate = await db.prepare("SELECT mistake_id,new_status FROM mistake_review_events WHERE user_id=? AND client_review_key=? LIMIT 1").bind(userId, clientKey).first<{ mistake_id: string; new_status: MistakeStatus }>();
  if (duplicate) { if (duplicate.mistake_id !== mistakeId) throw new StudyPersistenceError("Review key has already been used.", 409); return { mistakeId, status: duplicate.new_status, duplicate: true }; }
  const row = await db.prepare("SELECT id,status,mistake_count,successful_streak FROM mistake_records WHERE id=? AND user_id=? LIMIT 1").bind(mistakeId, userId).first<{ id: string; status: MistakeStatus; mistake_count: number; successful_streak: number }>();
  if (!row) throw new StudyPersistenceError("Mistake not found.", 404);
  const next = nextMistakeReviewState({ status: row.status, mistakeCount: Number(row.mistake_count), successfulStreak: Number(row.successful_streak) }, rating, now);
  await db.batch([
    db.prepare("INSERT INTO mistake_review_events (id,user_id,mistake_id,client_review_key,rating,previous_status,new_status,reviewed_at) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), userId, mistakeId, clientKey, rating, row.status, next.status, now),
    db.prepare("UPDATE mistake_records SET status=?,successful_review_count=successful_review_count+?,successful_streak=?,confused_review_count=confused_review_count+?,next_review_at=?,resolved_at=?,updated_at=? WHERE id=? AND user_id=?").bind(next.status, next.successIncrement, next.successfulStreak, next.confusedIncrement, next.nextReviewAt, next.resolvedAt, now, mistakeId, userId),
  ]);
  if (input.final === true && typeof input.planTaskId === "string") await completeStudyPlanTaskByType(db, userId, input.planTaskId, "mistake_review", now);
  return { mistakeId, status: next.status, duplicate: false };
}

export async function getMistakeDashboardSummary(db: D1DatabaseLike, userId: string, now = Date.now()) {
  await ensureMistakeBackfill(db, userId, now);
  const rows = await db.prepare("SELECT id,topic_title,prompt,mistake_count,last_seen_at FROM mistake_records WHERE user_id=? AND status<>'resolved' ORDER BY mistake_count DESC,last_seen_at DESC LIMIT 3").bind(userId).all<{ id: string; topic_title: string; prompt: string; mistake_count: number; last_seen_at: number }>();
  const counts = await db.prepare("SELECT COUNT(*) unresolved,SUM(CASE WHEN mistake_count>1 THEN 1 ELSE 0 END) repeated FROM mistake_records WHERE user_id=? AND status<>'resolved'").bind(userId).first<{ unresolved: number; repeated: number }>();
  return { unresolved: Number(counts?.unresolved || 0), repeated: Number(counts?.repeated || 0), top: rows.results.map((row) => ({ id: row.id, topicTitle: row.topic_title, prompt: row.prompt, mistakeCount: Number(row.mistake_count) })) };
}
