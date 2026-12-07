import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { completeStudyPlanTaskForActivity, createStudyPlan, getStudyPlan, rebalanceStudyPlan, updateStudyPlanTask } from "../app/services/studyPlanPersistence.ts";
import { deleteStudySet, saveStudySet, StudyPersistenceError } from "../app/services/studyPersistence.ts";
import { buildStudyPlanDays, normalizeAvailability } from "../app/utils/studyPlanner.ts";

const NOW = Date.UTC(2026, 7, 23, 12);
const TODAY = "2026-08-23";
const topic = (title, status, score, overrides = {}) => ({ key: `study-set:${title}`, title, status, score, trend: null, studySetId: title, lectureId: null, chapterId: null, hasQuiz: true, ...overrides });
const availability = (minutes) => normalizeAvailability(minutes);

test("planner favors weak evidence and scales a realistic day from 20 to 120 minutes", () => {
  const topics = [topic("Strong algebra", "strong", 91), topic("Weak geometry", "needs_review", 24), topic("Developing calculus", "developing", 51), topic("New statistics", "insufficient_data", null), topic("Good trigonometry", "good", 74)];
  const short = buildStudyPlanDays({ today: TODAY, examDate: null, defaultDailyMinutes: 20, availability: availability(20), topics, dueGroups: [] })[0];
  const long = buildStudyPlanDays({ today: TODAY, examDate: null, defaultDailyMinutes: 120, availability: availability(120), topics, dueGroups: [] })[0];
  assert.ok(short.tasks.length <= 2); assert.match(short.tasks[0].title, /Weak geometry/);
  assert.ok(long.tasks.length >= 4); assert.ok(long.tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0) <= 120);
  assert.ok(long.tasks.some((task) => /Strong algebra/.test(task.title)), "a long day includes light strong-topic maintenance after weak work");
});

test("30 and 300 due cards are capped instead of swallowing the day", () => {
  for (const dueCount of [30, 300]) {
    const day = buildStudyPlanDays({ today: TODAY, examDate: null, defaultDailyMinutes: 60, availability: availability(60), topics: [topic("Biology", "developing", 52)], dueGroups: [{ studySetId: "Biology", title: "Biology", dueCount }] })[0];
    const review = day.tasks.find((task) => task.type === "flashcard_review");
    assert.ok(review); assert.ok(review.estimatedMinutes <= 30); assert.ok(day.tasks.some((task) => task.type !== "flashcard_review"));
  }
});

test("exam proximity shortens the horizon and shifts weak topics to active recall", () => {
  const topics = [topic("Organic chemistry", "needs_review", 28)];
  const far = buildStudyPlanDays({ today: TODAY, examDate: "2026-09-22", defaultDailyMinutes: 30, availability: availability(30), topics, dueGroups: [] });
  const near = buildStudyPlanDays({ today: TODAY, examDate: "2026-08-26", defaultDailyMinutes: 30, availability: availability(30), topics, dueGroups: [] });
  const tomorrow = buildStudyPlanDays({ today: TODAY, examDate: "2026-08-24", defaultDailyMinutes: 30, availability: availability(30), topics, dueGroups: [] });
  const ongoing = buildStudyPlanDays({ today: TODAY, examDate: null, defaultDailyMinutes: 30, availability: availability(30), topics, dueGroups: [] });
  assert.equal(far.length, 7); assert.equal(near.length, 4); assert.equal(tomorrow.length, 2); assert.equal(ongoing.length, 7);
  assert.equal(near[0].tasks[0].type, "adaptive_practice"); assert.match(near[0].tasks[0].reason, /Exam is close/);
});

test("a newly weak topic moves ahead while an improving topic can receive less repair time", () => {
  const before = buildStudyPlanDays({ today: TODAY, examDate: null, defaultDailyMinutes: 20, availability: availability(20), topics: [topic("Networks", "needs_review", 25), topic("Databases", "strong", 90)], dueGroups: [] })[0];
  const after = buildStudyPlanDays({ today: TODAY, examDate: null, defaultDailyMinutes: 20, availability: availability(20), topics: [topic("Networks", "good", 76, { trend: "improving" }), topic("Databases", "needs_review", 31, { trend: "needs_attention" })], dueGroups: [] })[0];
  assert.match(before.tasks[0].title, /Networks/); assert.match(after.tasks[0].title, /Databases/);
});

test("planner schedules one bounded mistake review without duplicating topic logic", () => {
  const day = buildStudyPlanDays({ today: TODAY, examDate: null, defaultDailyMinutes: 45, availability: availability(45), topics: [topic("Biology", "developing", 52)], dueGroups: [], mistakes: { unresolvedCount: 6, repeatedCount: 3 } })[0];
  const tasks = day.tasks.filter((task) => task.type === "mistake_review"); assert.equal(tasks.length, 1); assert.ok(tasks[0].estimatedMinutes <= 15); assert.equal(tasks[0].topicKey, "mistake-notebook");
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
function source(title, contentType = "flashcards") {
  const flashcards = Array.from({ length: 4 }, (_, index) => ({ question: `${title} card ${index + 1}?`, answer: `Answer ${index + 1}` }));
  const quiz = Array.from({ length: 4 }, (_, index) => ({ question: `${title} quiz ${index + 1}?`, options: ["A", "B", "C", "D"], correctIndex: 0 }));
  return { clientSaveKey: `${title}-key-${contentType}`, studySetId: null, title, sourceType: "manual", sourceText: "Enough private material to build a deterministic personalized study plan.", sourceFileName: null, sourcePageCount: null, sourceWordCount: 10, extractionMethod: null, pdfStudyMode: null, selectedPageStart: null, selectedPageEnd: null, studiedWordCount: 10, contentType, generationSettings: { difficulty: "medium", subject: "biology", customSubject: "", examType: "university-exam", flashcardCount: 10, quizQuestionCount: 15 }, flashcards: contentType === "flashcards" ? flashcards : [], quiz: contentType === "quiz" ? quiz : [] };
}
const input = (overrides = {}) => ({ title: "Final exam", mode: "exam", examDate: "2026-08-26", defaultDailyMinutes: 45, weeklyAvailability: null, selectedStudySetIds: null, today: TODAY, ...overrides });

test("new user stays empty, ownership is private, missed days do not snowball, and activity auto-completes exact tasks", async () => {
  const db = await database();
  assert.equal((await getStudyPlan(db, "new-user", TODAY, NOW)).plan, null);
  const flash = await saveStudySet(db, "owner-a", source("Memory"));
  const quiz = await saveStudySet(db, "owner-a", source("Practice", "quiz"));
  const card = db.sqlite.prepare("SELECT id FROM flashcards WHERE study_set_id = ? LIMIT 1").get(flash.studySetId).id;
  db.sqlite.prepare("UPDATE flashcard_review_states SET status='review', next_review_at=? WHERE flashcard_id=?").run(NOW - 1, card);
  await createStudyPlan(db, "owner-a", input(), NOW);
  const plan = await getStudyPlan(db, "owner-a", TODAY, NOW);
  assert.equal(plan.plan?.title, "Final exam"); assert.ok(plan.days.length > 0); assert.ok(plan.days[0].tasks.length > 0);
  assert.equal((await getStudyPlan(db, "owner-b", TODAY, NOW)).plan, null);
  const reviewTask = plan.days.flatMap((day) => day.tasks).find((task) => task.type === "flashcard_review"); assert.ok(reviewTask);
  assert.equal(await completeStudyPlanTaskForActivity(db, "owner-b", reviewTask.id, "flashcard_review", flash.studySetId, NOW), false);
  assert.equal(await completeStudyPlanTaskForActivity(db, "owner-a", reviewTask.id, "flashcard_review", flash.studySetId, NOW), true);
  assert.equal((await getStudyPlan(db, "owner-a", TODAY, NOW)).days.flatMap((day) => day.tasks).find((task) => task.id === reviewTask.id)?.status, "completed");
  await assert.rejects(() => updateStudyPlanTask(db, "owner-b", reviewTask.id, { status: "skipped" }, NOW), (error) => error instanceof StudyPersistenceError && error.status === 404);
  const quizPlan = await createStudyPlan(db, "owner-a", input({ selectedStudySetIds: [quiz.studySetId] }), NOW + 1);
  assert.ok(quizPlan.planId); const quizData = await getStudyPlan(db, "owner-a", TODAY, NOW + 1); const quizTask = quizData.days.flatMap((day) => day.tasks).find((task) => task.type === "quiz"); assert.ok(quizTask);
  assert.equal(await completeStudyPlanTaskForActivity(db, "owner-a", quizTask.id, "quiz", quiz.studySetId, NOW + 2), true);
  const tomorrow = "2026-08-24"; await getStudyPlan(db, "owner-a", tomorrow, NOW + 86_400_000);
  assert.equal(db.sqlite.prepare("SELECT status FROM study_plan_days WHERE plan_id=? AND plan_date=?").get(quizPlan.planId, TODAY).status, "missed");
  const futureBefore = db.sqlite.prepare("SELECT COUNT(*) count FROM study_plan_tasks t JOIN study_plan_days d ON d.id=t.plan_day_id WHERE t.plan_id=? AND d.plan_date>?").get(quizPlan.planId, tomorrow).count;
  await rebalanceStudyPlan(db, "owner-a", tomorrow, NOW + 86_400_000);
  const futureAfter = db.sqlite.prepare("SELECT COUNT(*) count FROM study_plan_tasks t JOIN study_plan_days d ON d.id=t.plan_day_id WHERE t.plan_id=? AND d.plan_date>?").get(quizPlan.planId, tomorrow).count;
  assert.ok(futureAfter > 0); assert.ok(futureAfter <= futureBefore + 5, "missed work is not copied into every future day");
});

test("source deletion makes pending plan tasks unavailable without exposing or breaking history", async () => {
  const db = await database(); const saved = await saveStudySet(db, "owner-delete", source("Disposable"));
  const card = db.sqlite.prepare("SELECT id FROM flashcards WHERE study_set_id=? LIMIT 1").get(saved.studySetId).id; db.sqlite.prepare("UPDATE flashcard_review_states SET status='review',next_review_at=? WHERE flashcard_id=?").run(NOW - 1, card);
  await createStudyPlan(db, "owner-delete", input({ selectedStudySetIds: [saved.studySetId] }), NOW);
  await deleteStudySet(db, "owner-delete", saved.studySetId);
  const rows = db.sqlite.prepare("SELECT status,study_set_id FROM study_plan_tasks WHERE user_id='owner-delete' AND task_type != 'recap'").all();
  assert.ok(rows.length); assert.ok(rows.every((row) => row.status === "unavailable" && row.study_set_id === null));
});
