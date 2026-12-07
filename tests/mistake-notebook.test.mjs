import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { getMistakeNotebook, getSmartMistakeReview, saveMistakeReview } from "../app/services/mistakePersistence.ts";
import { saveFlashcardReview, saveQuizAttempt, saveStudySet } from "../app/services/studyPersistence.ts";
import { mistakeFailureStatement } from "../app/services/mistakeCapture.ts";
import { mistakePriority, nextMistakeReviewState } from "../app/utils/mistakeReview.ts";

const NOW = Date.UTC(2026, 7, 23, 12);
class Statement { constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; } bind(...values) { return new Statement(this.database, this.sql, values); } async first(columnName) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return columnName && row ? row[columnName] ?? null : row; } async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; } runSync() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; } async run() { return this.runSync(); } }
class Database { constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys=ON"); } prepare(sql) { return new Statement(this, sql); } async batch(statements) { this.sqlite.exec("BEGIN IMMEDIATE"); try { const result = statements.map((item) => item.runSync()); this.sqlite.exec("COMMIT"); return result; } catch (error) { this.sqlite.exec("ROLLBACK"); throw error; } } }
async function database() { const db = new Database(); const names = ["0000_strong_pride.sql", "0001_lonely_molly_hayes.sql", "0002_perpetual_ghost_rider.sql", "0003_equal_captain_marvel.sql", "0004_amused_the_leader.sql", "0005_brave_morph.sql", "0006_safe_titania.sql", "0007_concerned_dexter_bennett.sql", "0008_tricky_gateway.sql", "0009_pale_darwin.sql", "0010_bizarre_trish_tilby.sql", "0011_faithful_diamondback.sql", "0012_vengeful_romulus.sql", "0013_tranquil_gargoyle.sql", "0014_flimsy_calypso.sql", "0025_study_source_page_spans.sql"]; for (const name of names) { const migration = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8"); for (const statement of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(statement); } return db; }
const base = { sourceType: "manual", sourceText: "Private study material with enough detail for reliable learning content.", sourceFileName: null, sourcePageCount: null, sourceWordCount: 10, extractionMethod: null, pdfStudyMode: null, selectedPageStart: null, selectedPageEnd: null, studiedWordCount: 10, generationSettings: { difficulty: "medium", subject: "biology", customSubject: "", examType: "university-exam", flashcardCount: 10, quizQuestionCount: 10 } };
function quizSource() { return { ...base, clientSaveKey: "mistake-quiz-set", studySetId: null, title: "Cell Biology", contentType: "quiz", flashcards: [], quiz: [{ question: "Where is DNA stored?", options: ["Nucleus", "Ribosome", "Membrane", "Cytoplasm"], correctIndex: 0 }, { question: "What makes proteins?", options: ["Nucleus", "Ribosome", "Membrane", "Cytoplasm"], correctIndex: 1 }, { question: "What releases energy?", options: ["Nucleus", "Mitochondria", "Membrane", "Cytoplasm"], correctIndex: 1 }, { question: "What surrounds a cell?", options: ["Nucleus", "Ribosome", "Membrane", "Cytoplasm"], correctIndex: 2 }] }; }
function flashSource() { return { ...base, clientSaveKey: "mistake-flash-set", studySetId: null, title: "Chemistry", contentType: "flashcards", flashcards: [{ question: "What is H2O?", answer: "Water" }, { question: "What is NaCl?", answer: "Salt" }, { question: "What is CO2?", answer: "Carbon dioxide" }, { question: "What is O2?", answer: "Oxygen" }], quiz: [] }; }

test("priority and deterministic resolution account for repeats, confusion, and one-off mastery", () => {
  assert.ok(mistakePriority({ mistakeCount: 4, status: "unresolved", lastSeenAt: NOW, difficulty: "hard", topicScore: 25 }, NOW) > mistakePriority({ mistakeCount: 1, status: "improving", lastSeenAt: NOW - 20 * 86_400_000, difficulty: "easy", topicScore: 85 }, NOW));
  assert.equal(nextMistakeReviewState({ status: "unresolved", mistakeCount: 1, successfulStreak: 0 }, "got_it", NOW).status, "resolved");
  assert.equal(nextMistakeReviewState({ status: "unresolved", mistakeCount: 3, successfulStreak: 0 }, "got_it", NOW).status, "improving");
  assert.equal(nextMistakeReviewState({ status: "improving", mistakeCount: 3, successfulStreak: 1 }, "got_it", NOW).status, "resolved");
  assert.equal(nextMistakeReviewState({ status: "improving", mistakeCount: 2, successfulStreak: 1 }, "still_confused", NOW).successfulStreak, 0);
});

test("quiz mistakes capture, merge, review, resolve, reopen, stay private, and cascade with source", async () => {
  const db = await database(); const saved = await saveStudySet(db, "owner-a", quizSource());
  await saveQuizAttempt(db, "owner-a", { studySetId: saved.studySetId, clientAttemptKey: "mistake-attempt-one", answers: [1, 1, 1, 2] });
  await saveQuizAttempt(db, "owner-a", { studySetId: saved.studySetId, clientAttemptKey: "mistake-attempt-two", answers: [2, 1, 1, 2] });
  let notebook = await getMistakeNotebook(db, "owner-a", {}, NOW); assert.equal(notebook.mistakes.length, 1); assert.equal(notebook.mistakes[0].mistakeCount, 2); assert.equal(notebook.mistakes[0].userAnswer, "Membrane");
  assert.equal((await getMistakeNotebook(db, "owner-b", {}, NOW)).mistakes.length, 0);
  const id = notebook.mistakes[0].id; await saveMistakeReview(db, "owner-a", id, { rating: "got_it", clientReviewKey: "mistake-review-one" }, NOW + 1); notebook = await getMistakeNotebook(db, "owner-a", {}, NOW + 1); assert.equal(notebook.mistakes[0].status, "improving");
  await saveMistakeReview(db, "owner-a", id, { rating: "got_it", clientReviewKey: "mistake-review-two" }, NOW + 2); notebook = await getMistakeNotebook(db, "owner-a", {}, NOW + 2); assert.equal(notebook.mistakes[0].status, "resolved");
  await db.batch([mistakeFailureStatement(db, "owner-a", { dedupeKey: `quiz:${db.sqlite.prepare("SELECT id FROM quiz_questions WHERE study_set_id=? ORDER BY position LIMIT 1").get(saved.studySetId).id}`, studySetId: saved.studySetId, topicKey: `study-set:${saved.studySetId}`, topicTitle: "Cell Biology", sourceType: "quiz_incorrect", prompt: "Where is DNA stored?", userAnswer: "Cytoplasm", correctAnswer: "Nucleus" }, NOW + 3)]);
  notebook = await getMistakeNotebook(db, "owner-a", {}, NOW + 3); assert.equal(notebook.mistakes[0].status, "unresolved"); assert.equal(notebook.mistakes[0].successfulReviewCount, 2);
  db.sqlite.prepare("DELETE FROM study_sets WHERE id=? AND user_id=?").run(saved.studySetId, "owner-a"); assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM mistake_records WHERE user_id='owner-a'").get().count, 0);
});

test("Again captures immediately, one Hard does not, repeated Hard does, and Smart Review is bounded", async () => {
  const db = await database(); const saved = await saveStudySet(db, "flash-owner", flashSource()); const cards = db.sqlite.prepare("SELECT id FROM flashcards WHERE study_set_id=? ORDER BY position").all(saved.studySetId);
  await saveFlashcardReview(db, "flash-owner", { flashcardId: cards[0].id, clientReviewKey: "flash-again-0001", rating: "again" }, NOW);
  await saveFlashcardReview(db, "flash-owner", { flashcardId: cards[1].id, clientReviewKey: "flash-hard-00001", rating: "hard" }, NOW + 1);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM mistake_records WHERE user_id='flash-owner'").get().count, 1);
  await saveFlashcardReview(db, "flash-owner", { flashcardId: cards[1].id, clientReviewKey: "flash-hard-00002", rating: "hard" }, NOW + 2);
  const notebook = await getMistakeNotebook(db, "flash-owner", {}, NOW + 2); assert.equal(notebook.mistakes.length, 2); assert.ok(notebook.mistakes.some((row) => row.sourceType === "flashcard_repeated_hard"));
  await db.batch(["a", "b", "c"].map((topic, index) => mistakeFailureStatement(db, "flash-owner", { dedupeKey: `manual:${topic}`, topicKey: `topic:${topic}`, topicTitle: `Topic ${topic.toUpperCase()}`, sourceType: "misconception", prompt: `Repair topic ${topic}` }, NOW + 3 + index)));
  const review = await getSmartMistakeReview(db, "flash-owner", 5, NOW + 6); assert.equal(review.mistakes.length, 5); assert.ok(review.mistakes.every((row) => row.status !== "resolved")); assert.ok(new Set(review.mistakes.slice(0, 4).map((row) => row.topicKey)).size >= 3, "the first pass varies topics before filling remaining slots");
});
