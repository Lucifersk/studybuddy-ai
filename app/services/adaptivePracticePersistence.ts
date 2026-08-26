import type { Difficulty } from "../types";
import { parseStoredGenerationSettings } from "../utils/generationSettings.ts";
import { chooseAdaptiveQuestion, nextAdaptiveDifficulty, normalizeAdaptiveQuestion, startingDifficulty, ADAPTIVE_MAX_QUESTIONS } from "../utils/adaptiveSelection.ts";
import { getLearningInsights } from "./learningAnalytics.ts";
import { completeStudyPlanTaskForActivity } from "./studyPlanPersistence.ts";
import { StudyPersistenceError, type D1DatabaseLike } from "./studyPersistence.ts";
import type { AdaptiveCandidate, AdaptiveFeedback, AdaptivePerformance, AdaptiveQuestion, AdaptiveScopeType, AdaptiveSessionResponse, AdaptiveSummary } from "./adaptivePracticeTypes.ts";
import type { GeneratedAdaptiveQuestion } from "./adaptiveQuestionProvider.ts";
import { mistakeFailureStatement, mistakeSuccessStatement } from "./mistakeCapture.ts";
import { questionCountBucket } from "./productAnalyticsSchema.ts";

const ID = /^[A-Za-z0-9_-]{1,128}$/;
type SourceRow = { id: string | null; title: string; source_text: string; source_type: "manual" | "pdf" | "lecture"; generation_settings_json: string | null; chapter_id: string | null; chapter_title: string | null; lecture_id: string | null; lecture_title: string | null };
type SessionRow = { id: string; user_id: string; scope_type: AdaptiveScopeType; study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; topic_key: string | null; target_question_count: number; starting_difficulty: Difficulty; status: "active" | "completed" | "abandoned"; plan_task_id: string | null; started_at: number; completed_at: number | null; updated_at: number };
type BankRow = { id: string; source_question_id?: string | null; topic_key: string; topic_title: string; difficulty: Difficulty; question: string; options_json: string; correct_index: number; explanation: string; hint: string; study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; used_count: number; last_used_at: number | null; unresolved_mistake_count?: number };
type EventRow = { id: string; question_bank_id: string | null; topic_key: string; topic_title: string; difficulty: Difficulty; result: "correct" | "incorrect" | "skipped"; hint_used: number; selected_index: number | null; question_snapshot: string; options_json: string; correct_index: number; explanation: string; created_at: number };

async function safeAdaptiveCompletion(db: D1DatabaseLike, userId: string, session: SessionRow, now: number) {
  try {
    const [{ trackServerEvent }, { actorForUser, resolveAuthenticatedPlan }] = await Promise.all([import("./productAnalyticsPersistence.ts"), import("./usagePersistence.ts")]);
    const actor = actorForUser(userId, await resolveAuthenticatedPlan(db, userId, now));
    const scopeType = session.scope_type === "study_set" || session.scope_type === "lecture" || session.scope_type === "chapter" ? session.scope_type : "general";
    await trackServerEvent(db, actor, "adaptive_practice_completed", { scopeType, questionCountBucket: questionCountBucket(session.target_question_count), startingDifficulty: session.starting_difficulty, feature: "adaptive_practice" }, { dedupeKey: `adaptive:${session.id}:completed`, occurredAt: now });
  } catch { /* Practice completion remains authoritative. */ }
}
export type AdaptiveGenerator = (args: { sourceContext: string; sourceType: SourceRow["source_type"]; topic: string; difficulty: Difficulty; count: number; sessionId: string }) => Promise<{ items: GeneratedAdaptiveQuestion[]; source: "ai" | "smart-fallback"; provider: string; model: string | null }>;

function object(value: unknown) { if (!value || typeof value !== "object" || Array.isArray(value)) throw new StudyPersistenceError("Adaptive practice details are invalid.", 400); return value as Record<string, unknown>; }
function parseOptions(value: string) { try { const options = JSON.parse(value); if (Array.isArray(options) && options.length === 4 && options.every((item) => typeof item === "string")) return options as string[]; } catch { /* handled below */ } throw new StudyPersistenceError("Saved adaptive question is invalid.", 500); }
function asQuestion(row: BankRow): AdaptiveQuestion { return { id: row.id, topicKey: row.topic_key, topicTitle: row.topic_title, difficulty: row.difficulty, question: row.question, options: parseOptions(row.options_json), explanation: row.explanation, hint: row.hint, studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id }; }
function sourceTopic(row: SourceRow) { return row.chapter_id ? { key: `chapter:${row.chapter_id}`, title: row.chapter_title || row.title } : row.lecture_id ? { key: `lecture:${row.lecture_id}`, title: row.lecture_title || row.title } : { key: `study-set:${row.id!}`, title: row.title }; }

export function parseAdaptiveSessionInput(raw: unknown) {
  const input = object(raw); const scopeType = input.scopeType;
  if (scopeType !== "weak_topics" && scopeType !== "study_set" && scopeType !== "lecture" && scopeType !== "chapter" && scopeType !== "mixed") throw new StudyPersistenceError("Practice scope is invalid.", 400);
  const target = Number(input.targetQuestionCount); if (![5, 10, 15, 20, 30].includes(target)) throw new StudyPersistenceError("Choose 5, 10, 15, 20, or 30 questions.", 400);
  const optionalId = (value: unknown) => typeof value === "string" && ID.test(value) ? value : null;
  const studySetId = optionalId(input.studySetId); const lectureId = optionalId(input.lectureId); const chapterId = optionalId(input.chapterId); const topicKey = typeof input.topicKey === "string" && input.topicKey.length <= 160 ? input.topicKey : null;
  if (scopeType === "study_set" && !studySetId) throw new StudyPersistenceError("Choose a study set.", 400);
  if (scopeType === "lecture" && !lectureId) throw new StudyPersistenceError("Choose a lecture.", 400);
  if (scopeType === "chapter" && !chapterId) throw new StudyPersistenceError("Choose a chapter.", 400);
  return { scopeType: scopeType as AdaptiveScopeType, targetQuestionCount: target, studySetId, lectureId, chapterId, topicKey, planTaskId: optionalId(input.planTaskId) };
}

async function sourceRows(db: D1DatabaseLike, userId: string) {
  const [sets, lectures, chapters] = await Promise.all([
    db.prepare(`SELECT s.id,s.title,s.source_text,s.source_type,s.generation_settings_json,cs.chapter_id,c.title chapter_title,COALESCE(cs.lecture_id,ls.lecture_id) lecture_id,COALESCE(cl.title,fl.title) lecture_title FROM study_sets s LEFT JOIN chapter_study_sets cs ON cs.study_set_id=s.id AND cs.user_id=s.user_id LEFT JOIN lecture_chapters c ON c.id=cs.chapter_id AND c.user_id=s.user_id LEFT JOIN lectures cl ON cl.id=cs.lecture_id AND cl.user_id=s.user_id LEFT JOIN lecture_study_sets ls ON ls.study_set_id=s.id AND ls.user_id=s.user_id LEFT JOIN lectures fl ON fl.id=ls.lecture_id AND fl.user_id=s.user_id WHERE s.user_id=? ORDER BY s.updated_at DESC LIMIT 100`).bind(userId).all<SourceRow>(),
    db.prepare(`SELECT NULL id,l.title,l.edited_transcript source_text,'lecture' source_type,NULL generation_settings_json,NULL chapter_id,NULL chapter_title,l.id lecture_id,l.title lecture_title FROM lectures l WHERE l.user_id=? AND l.transcription_status='complete' ORDER BY l.updated_at DESC LIMIT 50`).bind(userId).all<SourceRow>(),
    db.prepare(`SELECT NULL id,c.title,substr(l.edited_transcript,c.start_text_offset+1,c.end_text_offset-c.start_text_offset) source_text,'lecture' source_type,NULL generation_settings_json,c.id chapter_id,c.title chapter_title,l.id lecture_id,l.title lecture_title FROM lecture_chapters c INNER JOIN lectures l ON l.id=c.lecture_id AND l.user_id=c.user_id WHERE c.user_id=? AND c.study_relevant=1 ORDER BY c.updated_at DESC LIMIT 100`).bind(userId).all<SourceRow>(),
  ]);
  return [...sets.results, ...lectures.results, ...chapters.results];
}

async function resolveScope(db: D1DatabaseLike, userId: string, input: ReturnType<typeof parseAdaptiveSessionInput>, now: number) {
  const [sources, insights] = await Promise.all([sourceRows(db, userId), getLearningInsights(db, userId, now)]);
  const insightByKey = new Map(insights.topics.map((topic) => [topic.key, topic]));
  let selected = sources;
  if (input.scopeType === "study_set") selected = sources.filter((row) => row.id === input.studySetId);
  if (input.scopeType === "lecture") selected = sources.filter((row) => row.lecture_id === input.lectureId);
  if (input.scopeType === "chapter") selected = sources.filter((row) => row.chapter_id === input.chapterId);
  if (input.scopeType === "weak_topics") {
    const weakKeys = new Set(insights.topics.filter((topic) => topic.status === "needs_review" || topic.status === "developing").map((topic) => topic.key));
    selected = sources.filter((row) => weakKeys.has(sourceTopic(row).key));
    const maintenance = sources.find((row) => insightByKey.get(sourceTopic(row).key)?.status === "strong" && !selected.includes(row));
    if (selected.length > 1 && maintenance) selected = [...selected, maintenance];
    if (!selected.length) selected = sources;
  }
  if (input.topicKey) selected = selected.filter((row) => sourceTopic(row).key === input.topicKey);
  if (!selected.length) throw new StudyPersistenceError("No saved study material is available for this practice scope.", 400);
  const primary = [...selected].sort((a, b) => { const left = insightByKey.get(sourceTopic(a).key); const right = insightByKey.get(sourceTopic(b).key); return (left?.score ?? 50) - (right?.score ?? 50); })[0];
  const primaryInsight = insightByKey.get(sourceTopic(primary).key);
  return { selected, insights, insightByKey, primary, difficulty: startingDifficulty(primaryInsight?.status || "insufficient_data") };
}

async function seedSavedQuestions(db: D1DatabaseLike, userId: string, sources: SourceRow[], now: number) {
  const statements = [];
  for (const source of sources) {
    if (!source.id) continue;
    const questions = await db.prepare("SELECT id,question,options_json,correct_index FROM quiz_questions WHERE study_set_id=? ORDER BY position LIMIT 30").bind(source.id).all<{ id: string; question: string; options_json: string; correct_index: number }>();
    const topic = sourceTopic(source); const difficulty = parseStoredGenerationSettings(source.generation_settings_json)?.difficulty || "medium";
    for (const question of questions.results) { const options = parseOptions(question.options_json); statements.push(db.prepare(`INSERT OR IGNORE INTO adaptive_question_bank (id,user_id,source_question_id,study_set_id,lecture_id,chapter_id,topic_key,topic_title,difficulty,question,normalized_question,options_json,correct_index,explanation,hint,source_type,provider,model,used_count,last_used_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'saved',NULL,NULL,0,NULL,?)`).bind(crypto.randomUUID(), userId, question.id, source.id, source.lecture_id, source.chapter_id, topic.key, topic.title, difficulty, question.question, normalizeAdaptiveQuestion(question.question), JSON.stringify(options), question.correct_index, `The saved source supports “${options[question.correct_index]}” as the correct answer.`, "Look for the source statement that most directly connects the key terms in this question.", now)); }
  }
  if (statements.length) await db.batch(statements);
}

async function saveGenerated(db: D1DatabaseLike, userId: string, source: SourceRow, difficulty: Difficulty, generated: Awaited<ReturnType<AdaptiveGenerator>>, now: number) {
  const topic = sourceTopic(source); const statements = [];
  for (const item of generated.items.slice(0, 5)) {
    const normalized = normalizeAdaptiveQuestion(item.question); const duplicate = await db.prepare("SELECT id FROM adaptive_question_bank WHERE user_id=? AND topic_key=? AND normalized_question=? LIMIT 1").bind(userId, topic.key, normalized).first<{ id: string }>(); if (duplicate) continue;
    statements.push(db.prepare("INSERT INTO adaptive_question_bank (id,user_id,source_question_id,study_set_id,lecture_id,chapter_id,topic_key,topic_title,difficulty,question,normalized_question,options_json,correct_index,explanation,hint,source_type,provider,model,used_count,last_used_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,NULL,?)").bind(crypto.randomUUID(), userId, null, source.id, source.lecture_id, source.chapter_id, topic.key, topic.title, difficulty, item.question, normalized, JSON.stringify(item.options), item.correctIndex, item.explanation, item.hint, generated.source, generated.provider, generated.model, now));
  }
  if (statements.length) await db.batch(statements);
}

async function candidates(db: D1DatabaseLike, userId: string, sources: SourceRow[], insightByKey: Map<string, Awaited<ReturnType<typeof getLearningInsights>>["topics"][number]>) {
  const ids = [...new Set(sources.map((row) => row.id).filter((id): id is string => Boolean(id)))];
  const lectureIds = [...new Set(sources.map((row) => row.lecture_id).filter((id): id is string => Boolean(id)))];
  const chapterIds = [...new Set(sources.map((row) => row.chapter_id).filter((id): id is string => Boolean(id)))];
  const filters: string[] = []; const values: string[] = [];
  if (chapterIds.length && sources.every((row) => Boolean(row.chapter_id))) { filters.push(`chapter_id IN (${chapterIds.map(() => "?").join(",")})`); values.push(...chapterIds); }
  else if (lectureIds.length && sources.every((row) => Boolean(row.lecture_id))) { filters.push(`lecture_id IN (${lectureIds.map(() => "?").join(",")})`); values.push(...lectureIds); }
  else {
    if (ids.length) { filters.push(`study_set_id IN (${ids.map(() => "?").join(",")})`); values.push(...ids); }
    if (lectureIds.length) { filters.push(`lecture_id IN (${lectureIds.map(() => "?").join(",")})`); values.push(...lectureIds); }
    if (chapterIds.length) { filters.push(`chapter_id IN (${chapterIds.map(() => "?").join(",")})`); values.push(...chapterIds); }
  }
  if (!filters.length) return [];
  const rows = await db.prepare(`SELECT b.id,b.source_question_id,b.topic_key,b.topic_title,b.difficulty,b.question,b.options_json,b.correct_index,b.explanation,b.hint,b.study_set_id,b.lecture_id,b.chapter_id,b.used_count,b.last_used_at,(SELECT COALESCE(SUM(m.mistake_count),0) FROM mistake_records m WHERE m.user_id=b.user_id AND m.status<>'resolved' AND m.topic_key=b.topic_key) unresolved_mistake_count FROM adaptive_question_bank b WHERE b.user_id=? AND (${filters.map((filter) => `b.${filter}`).join(" OR ")}) ORDER BY COALESCE(b.last_used_at,0) ASC LIMIT 120`).bind(userId, ...values).all<BankRow>();
  return rows.results.map((row): AdaptiveCandidate => ({ ...asQuestion(row), correctIndex: Number(row.correct_index), usedCount: Number(row.used_count), lastUsedAt: row.last_used_at, masteryStatus: insightByKey.get(row.topic_key)?.status || "insufficient_data", unresolvedMistakeCount: Number(row.unresolved_mistake_count || 0) }));
}

function performance(rows: EventRow[]): AdaptivePerformance[] { return rows.map((row) => ({ questionId: row.question_bank_id || row.id, topicKey: row.topic_key, difficulty: row.difficulty, result: row.result, hintUsed: Boolean(row.hint_used) })); }
function currentDifficulty(session: SessionRow, rows: EventRow[]) { const current = rows.at(-1)?.difficulty || session.starting_difficulty; return nextAdaptiveDifficulty(current, performance(rows)); }
async function eventRows(db: D1DatabaseLike, userId: string, sessionId: string) { return (await db.prepare("SELECT * FROM adaptive_answer_events WHERE session_id=? AND user_id=? ORDER BY created_at,id").bind(sessionId, userId).all<EventRow>()).results; }

function summary(rows: EventRow[]): AdaptiveSummary {
  const correct = rows.filter((row) => row.result === "correct").length; const incorrect = rows.filter((row) => row.result === "incorrect").length; const skipped = rows.filter((row) => row.result === "skipped").length;
  const topics = new Map<string, { key: string; title: string; correct: number; incorrect: number; skipped: number }>(); for (const row of rows) { const value = topics.get(row.topic_key) || { key: row.topic_key, title: row.topic_title, correct: 0, incorrect: 0, skipped: 0 }; value[row.result] += 1; topics.set(row.topic_key, value); }
  return { attempted: rows.length, correct, incorrect, skipped, accuracy: correct + incorrect ? Math.round(100 * correct / (correct + incorrect)) : null, topics: [...topics.values()].map((topic) => ({ ...topic, state: topic.incorrect > topic.correct ? "Needs More Practice" : topic.correct >= 2 ? "Improving" : "Practiced" })), mistakes: rows.filter((row) => row.result !== "correct").map((row) => ({ question: row.question_snapshot, options: parseOptions(row.options_json), selectedIndex: row.selected_index, correctIndex: row.correct_index, explanation: row.explanation, result: row.result as "incorrect" | "skipped", topicTitle: row.topic_title, difficulty: row.difficulty })) };
}

async function ownedSession(db: D1DatabaseLike, userId: string, id: string) { if (!ID.test(id)) throw new StudyPersistenceError("Adaptive session not found.", 404); const row = await db.prepare("SELECT * FROM adaptive_practice_sessions WHERE id=? AND user_id=? LIMIT 1").bind(id, userId).first<SessionRow>(); if (!row) throw new StudyPersistenceError("Adaptive session not found.", 404); return row; }

export async function createAdaptiveSession(db: D1DatabaseLike, userId: string, raw: unknown, generator: AdaptiveGenerator, now = Date.now(), sessionId = crypto.randomUUID()): Promise<AdaptiveSessionResponse & { generatedSource: "ai" | "smart-fallback" | null }> {
  if (!ID.test(sessionId)) throw new StudyPersistenceError("Adaptive session ID is invalid.", 400);
  const input = parseAdaptiveSessionInput(raw); const scope = await resolveScope(db, userId, input, now); const id = sessionId; await seedSavedQuestions(db, userId, scope.selected, now);
  let pool = await candidates(db, userId, scope.selected, scope.insightByKey); let generatedSource: "ai" | "smart-fallback" | null = null;
  if (pool.filter((candidate) => candidate.difficulty === scope.difficulty).length < Math.min(3, input.targetQuestionCount)) {
    try { const generated = await generator({ sourceContext: scope.primary.source_text, sourceType: scope.primary.source_type, topic: sourceTopic(scope.primary).title, difficulty: scope.difficulty, count: Math.min(5, input.targetQuestionCount), sessionId: id }); generatedSource = generated.source; await saveGenerated(db, userId, scope.primary, scope.difficulty, generated, now); pool = await candidates(db, userId, scope.selected, scope.insightByKey); }
    catch (error) { if (!pool.length) throw error; }
  }
  if (!pool.length) throw new StudyPersistenceError("Buddy AI couldn't prepare the next practice question.", 503);
  await db.batch([db.prepare("UPDATE adaptive_practice_sessions SET status='abandoned',updated_at=? WHERE user_id=? AND status='active'").bind(now, userId), db.prepare("INSERT INTO adaptive_practice_sessions (id,user_id,scope_type,study_set_id,lecture_id,chapter_id,topic_key,target_question_count,starting_difficulty,status,plan_task_id,started_at,completed_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'active',?,?,NULL,?)").bind(id, userId, input.scopeType, input.studySetId, input.lectureId, input.chapterId, input.topicKey, Math.min(ADAPTIVE_MAX_QUESTIONS, input.targetQuestionCount), scope.difficulty, input.planTaskId, now, now)]);
  const question = chooseAdaptiveQuestion(pool, scope.difficulty, [], now); return { session: { id, scopeType: input.scopeType, targetQuestionCount: input.targetQuestionCount, answeredCount: 0, startingDifficulty: scope.difficulty, currentDifficulty: scope.difficulty, completed: false, planTaskId: input.planTaskId }, question: question ? asQuestion({ ...question, topic_key: question.topicKey, topic_title: question.topicTitle, options_json: JSON.stringify(question.options), correct_index: question.correctIndex, study_set_id: question.studySetId, lecture_id: question.lectureId, chapter_id: question.chapterId, used_count: question.usedCount, last_used_at: question.lastUsedAt } as BankRow) : null, generatedSource };
}

export async function getAdaptiveSession(db: D1DatabaseLike, userId: string, id: string, now = Date.now()): Promise<AdaptiveSessionResponse> {
  const session = await ownedSession(db, userId, id); const rows = await eventRows(db, userId, id); if (session.status === "completed") return { session: { id, scopeType: session.scope_type, targetQuestionCount: session.target_question_count, answeredCount: rows.length, startingDifficulty: session.starting_difficulty, currentDifficulty: currentDifficulty(session, rows), completed: true, planTaskId: session.plan_task_id }, question: null, summary: summary(rows) };
  const scope = await resolveScope(db, userId, { scopeType: session.scope_type, targetQuestionCount: session.target_question_count, studySetId: session.study_set_id, lectureId: session.lecture_id, chapterId: session.chapter_id, topicKey: session.topic_key, planTaskId: session.plan_task_id }, now); const desired = currentDifficulty(session, rows); const question = chooseAdaptiveQuestion(await candidates(db, userId, scope.selected, scope.insightByKey), desired, performance(rows), now);
  return { session: { id, scopeType: session.scope_type, targetQuestionCount: session.target_question_count, answeredCount: rows.length, startingDifficulty: session.starting_difficulty, currentDifficulty: desired, completed: false, planTaskId: session.plan_task_id }, question: question ? asQuestion({ ...question, topic_key: question.topicKey, topic_title: question.topicTitle, options_json: JSON.stringify(question.options), correct_index: question.correctIndex, study_set_id: question.studySetId, lecture_id: question.lectureId, chapter_id: question.chapterId, used_count: question.usedCount, last_used_at: question.lastUsedAt } as BankRow) : null };
}

export async function answerAdaptiveQuestion(db: D1DatabaseLike, userId: string, sessionId: string, raw: unknown, now = Date.now()): Promise<AdaptiveSessionResponse> {
  const session = await ownedSession(db, userId, sessionId); if (session.status !== "active") return getAdaptiveSession(db, userId, sessionId, now); const input = object(raw); const questionId = typeof input.questionId === "string" && ID.test(input.questionId) ? input.questionId : ""; const clientKey = typeof input.clientAnswerKey === "string" && ID.test(input.clientAnswerKey) ? input.clientAnswerKey : ""; if (!questionId || !clientKey) throw new StudyPersistenceError("Adaptive answer is invalid.", 400);
  const existing = await db.prepare("SELECT id FROM adaptive_answer_events WHERE user_id=? AND client_answer_key=? LIMIT 1").bind(userId, clientKey).first<{ id: string }>(); if (existing) return getAdaptiveSession(db, userId, sessionId, now);
  const question = await db.prepare("SELECT * FROM adaptive_question_bank WHERE id=? AND user_id=? LIMIT 1").bind(questionId, userId).first<BankRow>(); if (!question) throw new StudyPersistenceError("Adaptive question not found.", 404);
  if ((session.study_set_id && question.study_set_id !== session.study_set_id) || (session.lecture_id && question.lecture_id !== session.lecture_id) || (session.chapter_id && question.chapter_id !== session.chapter_id) || (session.topic_key && question.topic_key !== session.topic_key)) throw new StudyPersistenceError("Adaptive question is outside this session.", 409);
  const options = parseOptions(question.options_json); const skip = input.skipped === true; const selectedIndex = skip ? null : Number(input.selectedIndex); if (!skip && (!Number.isInteger(selectedIndex) || selectedIndex === null || selectedIndex < 0 || selectedIndex > 3)) throw new StudyPersistenceError("Choose an answer or skip this question.", 400); const result: AdaptiveFeedback["result"] = skip ? "skipped" : selectedIndex === question.correct_index ? "correct" : "incorrect"; const hintUsed = input.hintUsed === true;
  const statements = [db.prepare("INSERT INTO adaptive_answer_events (id,user_id,session_id,question_bank_id,client_answer_key,topic_key,topic_title,study_set_id,lecture_id,chapter_id,difficulty,result,hint_used,selected_index,question_snapshot,options_json,correct_index,explanation,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), userId, sessionId, question.id, clientKey, question.topic_key, question.topic_title, question.study_set_id, question.lecture_id, question.chapter_id, question.difficulty, result, hintUsed ? 1 : 0, selectedIndex, question.question, JSON.stringify(options), question.correct_index, question.explanation, now), db.prepare("UPDATE adaptive_question_bank SET used_count=used_count+1,last_used_at=? WHERE id=? AND user_id=?").bind(now, question.id, userId), db.prepare("UPDATE adaptive_practice_sessions SET updated_at=? WHERE id=? AND user_id=?").bind(now, sessionId, userId)];
  const dedupeKey = `adaptive:${question.topic_key}`;
  if (result === "correct") statements.push(mistakeSuccessStatement(db, userId, dedupeKey, now));
  else statements.push(mistakeFailureStatement(db, userId, { dedupeKey, studySetId: question.study_set_id, lectureId: question.lecture_id, chapterId: question.chapter_id, topicKey: question.topic_key, topicTitle: question.topic_title, sourceType: result === "skipped" ? "adaptive_skipped" : "adaptive_incorrect", prompt: question.question, userAnswer: result === "skipped" ? "Skipped" : options[selectedIndex as number] || null, correctAnswer: options[question.correct_index], explanation: question.explanation, difficulty: question.difficulty }, now));
  await db.batch(statements);
  const rows = await eventRows(db, userId, sessionId); const completed = rows.length >= session.target_question_count; if (completed) { await db.prepare("UPDATE adaptive_practice_sessions SET status='completed',completed_at=?,updated_at=? WHERE id=? AND user_id=?").bind(now, now, sessionId, userId).run(); if (session.plan_task_id && session.study_set_id) await completeStudyPlanTaskForActivity(db, userId, session.plan_task_id, "adaptive_practice", session.study_set_id, now); await safeAdaptiveCompletion(db, userId, session, now); }
  const feedback: AdaptiveFeedback = { result, correctIndex: question.correct_index, correctAnswer: options[question.correct_index], explanation: question.explanation, hintUsed };
  if (completed) return { session: { id: sessionId, scopeType: session.scope_type, targetQuestionCount: session.target_question_count, answeredCount: rows.length, startingDifficulty: session.starting_difficulty, currentDifficulty: currentDifficulty(session, rows), completed: true, planTaskId: session.plan_task_id }, question: null, feedback, summary: summary(rows) };
  const next = await getAdaptiveSession(db, userId, sessionId, now); return { ...next, feedback };
}
