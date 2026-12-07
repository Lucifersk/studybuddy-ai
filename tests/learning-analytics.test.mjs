import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { calculateTopicMastery, calculateTopicTrend, getLearningInsights } from "../app/services/learningAnalytics.ts";
import { deleteLecture } from "../app/services/lecturePersistence.ts";
import { saveFlashcardReview, saveQuizAttempt, saveStudySet } from "../app/services/studyPersistence.ts";

const NOW = Date.UTC(2026, 7, 23, 12);
const signal = (sourceType, outcome, value, daysAgo = 0, weight = 1) => ({ sourceType, outcome, value, weight, createdAt: NOW - daysAgo * 86_400_000 });

test("one quiz error is insufficient evidence instead of an instant weakness label", () => {
  const result = calculateTopicMastery([signal("quiz", "incorrect", 0)], NOW);
  assert.equal(result.status, "insufficient_data");
});

test("repeated quiz errors and Again/Hard reviews produce explainable weakness", () => {
  const quiz = Array.from({ length: 10 }, (_, index) => signal("quiz", index < 3 ? "correct" : "incorrect", index < 3 ? 92 : 15));
  assert.equal(calculateTopicMastery(quiz, NOW).status, "needs_review");
  const reviews = [signal("review", "again", 0), signal("review", "again", 0), signal("review", "hard", 35)];
  assert.equal(calculateTopicMastery(reviews, NOW).status, "needs_review");
});

test("recent success raises mastery and reports an improving trend", () => {
  const evidence = [signal("quiz", "incorrect", 0, 40), signal("review", "again", 0, 35), signal("quiz", "incorrect", 15, 30), signal("quiz", "correct", 100, 2), signal("review", "easy", 100, 1), signal("quiz", "correct", 100, 0)];
  assert.equal(calculateTopicTrend(evidence), "improving");
  assert.ok(calculateTopicMastery(evidence, NOW).score > calculateTopicMastery(evidence.slice(0, 3), NOW).score);
});

test("repeated successful quiz and review evidence becomes Strong", () => {
  const evidence = [...Array.from({ length: 5 }, () => signal("quiz", "correct", 100)), ...Array.from({ length: 5 }, () => signal("review", "easy", 100))];
  assert.equal(calculateTopicMastery(evidence, NOW).status, "strong");
});

test("help requests and one misconception stay modest beside strong performance", () => {
  const strongQuiz = Array.from({ length: 6 }, () => signal("quiz", "correct", 100));
  const help = Array.from({ length: 6 }, () => signal("tutor", "help_requested", 50, 0, .25));
  assert.equal(calculateTopicMastery([...strongQuiz, ...help], NOW).status, "strong");
  assert.equal(calculateTopicMastery([...strongQuiz, signal("tutor", "misconception", 35)], NOW).status, "strong");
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
function source(title, contentType, items) {
  return { clientSaveKey: `${title.toLowerCase().replaceAll(" ", "-")}-${contentType}`, studySetId: null, title, sourceType: "manual", sourceText: "Operating systems study material with enough content for persistent learning analytics.", sourceFileName: null, sourcePageCount: null, sourceWordCount: 12, extractionMethod: null, pdfStudyMode: null, selectedPageStart: null, selectedPageEnd: null, studiedWordCount: 12, contentType, generationSettings: { difficulty: "medium", subject: "computer-science", customSubject: "", examType: "university-exam", flashcardCount: 10, quizQuestionCount: 10 }, flashcards: contentType === "flashcards" ? items : [], quiz: contentType === "quiz" ? items : [] };
}

test("server aggregation keeps chapter mappings, old sets, users, and deletion private and safe", async () => {
  const db = await database();
  const quiz = Array.from({ length: 10 }, (_, index) => ({ question: `Question ${index + 1}?`, options: ["A", "B", "C", "D"], correctIndex: 0 }));
  const saved = await saveStudySet(db, "owner-alpha", source("Scheduling Set", "quiz", quiz));
  const lectureId = "lecture_alpha"; const chapterId = "chapter_alpha";
  db.sqlite.prepare("INSERT INTO lectures (id,user_id,client_save_key,title,raw_transcript,edited_transcript,duration_seconds,word_count,transcription_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(lectureId, "owner-alpha", "lecture-save-alpha", "Operating Systems", "Scheduling transcript", "Scheduling transcript", 300, 2, "complete", NOW, NOW);
  db.sqlite.prepare("INSERT INTO lecture_chapters (id,lecture_id,user_id,position,title,summary,start_time_seconds,end_time_seconds,start_text_offset,end_text_offset,key_concepts_json,study_relevant,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(chapterId, lectureId, "owner-alpha", 0, "CPU Scheduling", "Scheduling chapter", 0, 300, 0, 21, "[]", 1, NOW, NOW);
  db.sqlite.prepare("INSERT INTO chapter_study_sets (chapter_id,study_set_id,lecture_id,user_id,focus,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(chapterId, saved.studySetId, lectureId, "owner-alpha", "balanced", NOW, NOW);
  await saveQuizAttempt(db, "owner-alpha", { studySetId: saved.studySetId, clientAttemptKey: "attempt-alpha-weak", answers: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1] }, NOW);
  db.sqlite.prepare("INSERT INTO topic_learning_signals (id,user_id,study_set_id,lecture_id,chapter_id,source_type,outcome,weight,created_at) VALUES (?,?,?,?,?,'tutor','misconception',1,?)").run("signal_alpha", "owner-alpha", null, lectureId, chapterId, NOW);

  const oldCards = Array.from({ length: 4 }, (_, index) => ({ question: `Old card ${index + 1}?`, answer: `Answer ${index + 1}` }));
  const oldSet = await saveStudySet(db, "owner-alpha", source("Legacy PDF Topic", "flashcards", oldCards));
  const oldCardId = db.sqlite.prepare("SELECT id FROM flashcards WHERE study_set_id = ? ORDER BY position LIMIT 1").get(oldSet.studySetId).id;
  await saveFlashcardReview(db, "owner-alpha", { flashcardId: oldCardId, clientReviewKey: "legacy-review-1", rating: "good" }, NOW - 2);
  await saveFlashcardReview(db, "owner-alpha", { flashcardId: oldCardId, clientReviewKey: "legacy-review-2", rating: "easy" }, NOW - 1);
  await saveFlashcardReview(db, "owner-alpha", { flashcardId: oldCardId, clientReviewKey: "legacy-review-3", rating: "good" }, NOW);

  const foreign = await saveStudySet(db, "owner-beta", source("Private Strong Topic", "quiz", quiz));
  await saveQuizAttempt(db, "owner-beta", { studySetId: foreign.studySetId, clientAttemptKey: "attempt-beta-strong", answers: Array(10).fill(0) }, NOW);
  db.sqlite.prepare("INSERT INTO lectures (id,user_id,client_save_key,title,raw_transcript,edited_transcript,duration_seconds,word_count,transcription_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run("lecture_beta", "owner-beta", "lecture-save-beta", "Private Beta Lecture", "Private transcript", "Private transcript", 120, 2, "complete", NOW, NOW);
  db.sqlite.prepare("INSERT INTO lecture_chapters (id,lecture_id,user_id,position,title,summary,start_time_seconds,end_time_seconds,start_text_offset,end_text_offset,key_concepts_json,study_relevant,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("chapter_beta", "lecture_beta", "owner-beta", 0, "Private Beta Chapter", "Private", 0, 120, 0, 18, "[]", 1, NOW, NOW);
  db.sqlite.prepare("INSERT INTO chapter_study_sets (chapter_id,study_set_id,lecture_id,user_id,focus,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run("chapter_beta", oldSet.studySetId, "lecture_beta", "owner-alpha", "balanced", NOW, NOW);

  const insights = await getLearningInsights(db, "owner-alpha", NOW);
  const chapter = insights.topics.find((topic) => topic.key === `chapter:${chapterId}`);
  assert.equal(chapter?.title, "CPU Scheduling"); assert.equal(chapter?.status, "needs_review"); assert.equal(chapter?.tutorSignalCount, 1);
  assert.ok(insights.topics.some((topic) => topic.key === `study-set:${oldSet.studySetId}`), "old data falls back to study-set level");
  assert.ok(insights.topics.every((topic) => topic.title !== "Private Strong Topic" && topic.title !== "Private Beta Chapter"), "another user's analytics never leak even after direct mapping manipulation");

  await deleteLecture(db, "owner-alpha", lectureId);
  const afterDelete = await getLearningInsights(db, "owner-alpha", NOW);
  assert.ok(afterDelete.topics.every((topic) => topic.chapterId !== chapterId));
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM topic_learning_signals WHERE user_id = 'owner-alpha'").get().count, 0);
});
