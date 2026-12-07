import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { answerAdaptiveQuestion, createAdaptiveSession, getAdaptiveSession } from "../app/services/adaptivePracticePersistence.ts";
import { getLearningInsights } from "../app/services/learningAnalytics.ts";
import { StudyPersistenceError, saveStudySet } from "../app/services/studyPersistence.ts";
import { adaptiveEvidenceValue, adaptiveQuestionPriority, chooseAdaptiveQuestion, nextAdaptiveDifficulty, startingDifficulty } from "../app/utils/adaptiveSelection.ts";

const NOW = Date.UTC(2026, 7, 23, 12);
const candidate = (id, overrides = {}) => ({ id, topicKey: "topic:a", topicTitle: "Topic A", difficulty: "medium", question: `${id}?`, options: ["A", "B", "C", "D"], correctIndex: 0, explanation: "Because A.", hint: "Recall the definition.", studySetId: "set-a", lectureId: null, chapterId: null, usedCount: 0, lastUsedAt: null, masteryStatus: "developing", ...overrides });
const event = (questionId, result, overrides = {}) => ({ questionId, topicKey: "topic:a", difficulty: "medium", result, hintUsed: false, ...overrides });

test("mastery chooses the documented starting difficulty", () => {
  assert.equal(startingDifficulty("needs_review"), "easy");
  assert.equal(startingDifficulty("developing"), "medium");
  assert.equal(startingDifficulty("good"), "medium");
  assert.equal(startingDifficulty("strong"), "hard");
});

test("difficulty changes only after two clear graded answers and skips are neutral", () => {
  assert.equal(nextAdaptiveDifficulty("medium", [event("1", "correct")]), "medium");
  assert.equal(nextAdaptiveDifficulty("medium", [event("1", "correct"), event("2", "correct")]), "hard");
  assert.equal(nextAdaptiveDifficulty("medium", [event("1", "incorrect"), event("2", "incorrect")]), "easy");
  assert.equal(nextAdaptiveDifficulty("medium", [event("1", "correct", { hintUsed: true }), event("2", "correct")]), "medium");
  assert.equal(nextAdaptiveDifficulty("medium", [event("1", "correct"), event("2", "skipped"), event("3", "correct")]), "hard");
  assert.ok(adaptiveEvidenceValue("correct", "medium", true) < adaptiveEvidenceValue("correct", "medium", false));
});

test("selection prioritizes weakness and coverage while cooling recent questions", () => {
  const weak = candidate("weak", { topicKey: "topic:weak", masteryStatus: "needs_review" });
  const strong = candidate("strong", { topicKey: "topic:strong", masteryStatus: "strong" });
  assert.ok(adaptiveQuestionPriority(weak, "medium", [], NOW) > adaptiveQuestionPriority(strong, "medium", [], NOW));
  const history = [event("weak", "incorrect", { topicKey: "topic:weak" }), event("other-1", "correct", { topicKey: "topic:weak" }), event("other-2", "correct", { topicKey: "topic:weak" })];
  assert.equal(chooseAdaptiveQuestion([weak, strong], "medium", history, NOW)?.id, "strong", "recent weak question cools down and another topic gets coverage");
  assert.ok(adaptiveQuestionPriority(candidate("mistake", { unresolvedMistakeCount: 3 }), "medium", [], NOW) > adaptiveQuestionPriority(candidate("clear", { unresolvedMistakeCount: 0 }), "medium", [], NOW));
});

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(columnName) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return columnName && row ? row[columnName] ?? null : row; }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  runSync() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
  async run() { return this.runSync(); }
}
class Database {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys = ON"); }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) { this.sqlite.exec("BEGIN IMMEDIATE"); try { const result = statements.map((item) => item.runSync()); this.sqlite.exec("COMMIT"); return result; } catch (error) { this.sqlite.exec("ROLLBACK"); throw error; } }
}
async function database() {
  const db = new Database();
  const names = ["0000_strong_pride.sql", "0001_lonely_molly_hayes.sql", "0002_perpetual_ghost_rider.sql", "0003_equal_captain_marvel.sql", "0004_amused_the_leader.sql", "0005_brave_morph.sql", "0006_safe_titania.sql", "0007_concerned_dexter_bennett.sql", "0008_tricky_gateway.sql", "0009_pale_darwin.sql", "0010_bizarre_trish_tilby.sql", "0011_faithful_diamondback.sql", "0012_vengeful_romulus.sql", "0013_tranquil_gargoyle.sql", "0014_flimsy_calypso.sql", "0025_study_source_page_spans.sql"];
  for (const name of names) { const migration = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8"); for (const statement of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(statement); }
  return db;
}
function source() {
  return { clientSaveKey: "adaptive-source-key", studySetId: null, title: "Cell biology", sourceType: "manual", sourceText: "Cells contain membranes. Mitochondria release usable energy. Ribosomes make proteins. The nucleus stores genetic information. Cytoplasm supports reactions.", sourceFileName: null, sourcePageCount: null, sourceWordCount: 18, extractionMethod: null, pdfStudyMode: null, selectedPageStart: null, selectedPageEnd: null, studiedWordCount: 18, contentType: "flashcards", generationSettings: { difficulty: "medium", subject: "biology", customSubject: "", examType: "university-exam", flashcardCount: 10, quizQuestionCount: 10 }, flashcards: Array.from({ length: 4 }, (_, index) => ({ question: `Cell card ${index + 1}?`, answer: `Cell answer ${index + 1}` })), quiz: [] };
}
const generated = Array.from({ length: 5 }, (_, index) => ({ question: `Generated cell question ${index + 1}?`, options: ["A", "B", "C", "D"], correctIndex: 0, explanation: "The source supports A.", hint: "Review the matching cell structure." }));

test("saved sessions generate a small batch, persist private events, and return a summary", async () => {
  const db = await database(); const saved = await saveStudySet(db, "owner-a", source()); let requested = 0;
  db.sqlite.prepare("INSERT INTO study_plans (id,user_id,title,mode,exam_date,status,default_daily_minutes,weekly_availability_json,selected_study_set_ids_json,created_at,updated_at) VALUES (?,?,?,?,?,'active',?,?,?,?,?)").run("adaptive-plan", "owner-a", "Adaptive plan", "ongoing", null, 30, "{}", JSON.stringify([saved.studySetId]), NOW, NOW);
  db.sqlite.prepare("INSERT INTO study_plan_days (id,plan_id,user_id,plan_date,available_minutes,status,created_at,updated_at) VALUES (?,?,?,?,?,'upcoming',?,?)").run("adaptive-day", "adaptive-plan", "owner-a", "2026-08-23", 30, NOW, NOW);
  db.sqlite.prepare("INSERT INTO study_plan_tasks (id,plan_day_id,plan_id,user_id,task_type,title,reason,estimated_minutes,priority,study_set_id,lecture_id,chapter_id,topic_key,status,created_at,updated_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,NULL)").run("adaptive-task", "adaptive-day", "adaptive-plan", "owner-a", "adaptive_practice", "Adaptive Practice", "Weak topic", 15, 90, saved.studySetId, null, null, `study-set:${saved.studySetId}`, NOW, NOW);
  const generator = async ({ count }) => { requested = count; return { items: generated.slice(0, count), source: "smart-fallback", provider: "test", model: null }; };
  const session = await createAdaptiveSession(db, "owner-a", { scopeType: "study_set", studySetId: saved.studySetId, targetQuestionCount: 5, planTaskId: "adaptive-task" }, generator, NOW);
  assert.ok(requested >= 3 && requested <= 5); assert.equal(session.session.targetQuestionCount, 5); assert.ok(session.question);
  await assert.rejects(() => getAdaptiveSession(db, "owner-b", session.session.id, NOW), (error) => error instanceof StudyPersistenceError && error.status === 404);
  let current = session;
  for (let index = 0; index < 5; index += 1) current = await answerAdaptiveQuestion(db, "owner-a", session.session.id, { questionId: current.question.id, clientAnswerKey: `answer-${index}`, selectedIndex: 0, skipped: false, hintUsed: index === 0 }, NOW + index + 1);
  assert.equal(current.session.completed, true); assert.equal(current.summary.attempted, 5); assert.equal(current.summary.correct, 5);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM adaptive_answer_events WHERE user_id='owner-a'").get().count, 5);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM adaptive_answer_events WHERE user_id='owner-b'").get().count, 0);
  assert.equal(db.sqlite.prepare("SELECT status FROM study_plan_tasks WHERE id='adaptive-task'").get().status, "completed");
  const insights = await getLearningInsights(db, "owner-a", NOW + 10); assert.equal(insights.topics.find((topic) => topic.studySetId === saved.studySetId)?.status, "strong");
  const repeat = await createAdaptiveSession(db, "owner-a", { scopeType: "study_set", studySetId: saved.studySetId, targetQuestionCount: 5 }, generator, NOW + 20); assert.equal(repeat.session.startingDifficulty, "hard");
});

test("chapter scope can generate from its private transcript before a chapter study set exists", async () => {
  const db = await database();
  db.sqlite.prepare("INSERT INTO lectures (id,user_id,client_save_key,title,raw_transcript,edited_transcript,duration_seconds,word_count,transcription_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run("lecture-direct", "chapter-owner", "lecture-direct-key", "Direct Lecture", "Cells contain membranes and nuclei store DNA.", "Cells contain membranes and nuclei store DNA.", 60, 7, "complete", NOW, NOW);
  db.sqlite.prepare("INSERT INTO lecture_chapters (id,lecture_id,user_id,position,title,summary,start_time_seconds,end_time_seconds,start_text_offset,end_text_offset,key_concepts_json,study_relevant,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("chapter-direct", "lecture-direct", "chapter-owner", 0, "Cell Structure", "Cell parts", 0, 60, 0, 43, "[]", 1, NOW, NOW);
  let context = "";
  const session = await createAdaptiveSession(db, "chapter-owner", { scopeType: "chapter", chapterId: "chapter-direct", lectureId: "lecture-direct", targetQuestionCount: 5 }, async (args) => { context = args.sourceContext; return { items: generated, source: "smart-fallback", provider: "test", model: null }; }, NOW);
  assert.match(context, /nuclei store/); assert.equal(session.question.chapterId, "chapter-direct"); assert.equal(session.question.lectureId, "lecture-direct"); assert.equal(session.question.studySetId, null);
});
