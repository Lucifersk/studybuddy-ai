import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { getReviewSession } from "../app/services/studyPersistence.ts";
import { getMeaningfulContinuation, getRetentionDashboard, retentionLocalDate } from "../app/services/retentionPersistence.ts";
import { parseProductEventInput } from "../app/services/onboardingPersistence.ts";
import { caughtUpToday, classifyReturningState, getNextStudyAction, reviewBatchSize } from "../app/utils/retentionPriority.ts";

const NOW = Date.parse("2026-08-27T01:00:00Z");

function plan(overrides = {}) {
  return {
    planId: "plan-1", title: "Operating Systems Final", mode: "exam", examDate: "2026-09-01", daysUntilExam: 5, examPassed: false, needsRebalance: false,
    completedTasks: 0, totalTasks: 2, plannedMinutes: 30,
    nextTask: { id: "task-1", title: "CPU Scheduling", type: "adaptive_practice", estimatedMinutes: 15, actionHref: "/adaptive?planTask=task-1", actionLabel: "Practice Now" },
    tasks: [], ...overrides,
  };
}

function priority(overrides = {}) {
  return { dueCount: 0, newAvailableCount: 0, reviewedToday: 0, plan: null, repeatedMistakes: 0, unresolvedMistakes: 0, weakTopic: null, continuation: null, aiLimitReached: false, ...overrides };
}

test("due cards outrank routine work and a 300-card backlog becomes a bounded catch-up", () => {
  const due = getNextStudyAction(priority({ dueCount: 20, plan: plan(), repeatedMistakes: 4 }));
  assert.equal(due?.type, "flashcard_review");
  assert.match(due?.destination || "", /limit=20/);
  const backlog = getNextStudyAction(priority({ dueCount: 300 }));
  assert.equal(backlog?.title, "Quick Catch-Up: 20 cards");
  assert.equal(backlog?.destination, "/review?limit=20");
  assert.equal(reviewBatchSize(300), 20);
});

test("today's next pending plan task is resumed and completed plans are not restarted", () => {
  const next = getNextStudyAction(priority({ plan: plan({ completedTasks: 1 }) }));
  assert.equal(next?.type, "study_plan");
  assert.equal(next?.label, "Continue Today's Plan");
  const completePlan = plan({ completedTasks: 2, totalTasks: 2, nextTask: null });
  const none = getNextStudyAction(priority({ plan: completePlan }));
  assert.equal(none, null);
  assert.equal(caughtUpToday(none, completePlan), true);
});

test("exam-close Study Plan priority is reused instead of creating a competing recommendation", () => {
  const urgent = getNextStudyAction(priority({ dueCount: 12, plan: plan({ daysUntilExam: 2 }) }));
  assert.equal(urgent?.returnReason, "exam_preparation");
  assert.equal(urgent?.destination, "/adaptive?planTask=task-1");
});

test("missed plans offer a non-shaming rebalance path and passed exams never show negative countdown work", () => {
  const missed = getNextStudyAction(priority({ plan: plan({ nextTask: null, totalTasks: 0, needsRebalance: true }) }));
  assert.equal(missed?.label, "Update My Plan");
  assert.doesNotMatch(missed?.detail || "", /broke|failed|streak/i);
  const passed = getNextStudyAction(priority({ plan: plan({ examPassed: true, daysUntilExam: 0, nextTask: { id: "old", title: "Old exam task", type: "quiz", estimatedMinutes: 10, actionHref: "/study/old", actionLabel: "Quiz" } }) }));
  assert.equal(passed?.destination, "/study-plan");
  assert.doesNotMatch(passed?.title || "", /-\d/);
});

test("repeated mistakes outrank weak topics, then weak-topic practice uses saved content", () => {
  const mistake = getNextStudyAction(priority({ repeatedMistakes: 3, weakTopic: { title: "Processes", studySetId: "set-process", actionHref: "/adaptive" } }));
  assert.equal(mistake?.type, "mistake_review");
  const weak = getNextStudyAction(priority({ weakTopic: { title: "Processes", studySetId: "set-process", actionHref: "/adaptive" } }));
  assert.equal(weak?.type, "weak_topic");
  assert.equal(weak?.destination, "/study/set-process");
  assert.equal(weak?.requiresAi, false);
});

test("AI exhaustion skips a blocked plan action and keeps non-AI learning useful", () => {
  const blockedPlan = plan({ nextTask: { id: "task-ai", title: "Ask Buddy", type: "ask_buddy", estimatedMinutes: 10, actionHref: "/lecture/lecture-1?tab=tutor", actionLabel: "Ask Buddy" } });
  const continuation = { type: "unfinished_study", returnReason: "unfinished_study", title: "Study saved flashcards", detail: "Ready", label: "Continue Studying", destination: "/study/set-1", estimatedMinutes: 10, requiresAi: false };
  const next = getNextStudyAction(priority({ plan: blockedPlan, continuation, aiLimitReached: true }));
  assert.equal(next?.destination, "/study/set-1");
  assert.equal(next?.requiresAi, false);
});

test("continuation favors recent saved learning, ignores stale work, and avoids AI generation at the limit", () => {
  const recent = new Date(NOW - 2 * 86_400_000).toISOString();
  const stale = new Date(NOW - 40 * 86_400_000).toISOString();
  const sets = [{ id: "recent-set", title: "Algorithms", sourceType: "manual", sourceFileName: null, flashcardCount: 12, quizQuestionCount: 8, latestScore: null, reviewDueCount: 0, reviewNewCount: 12, createdAt: recent, updatedAt: recent, lastStudiedAt: recent }, { id: "stale-set", title: "Old Notes", sourceType: "manual", sourceFileName: null, flashcardCount: 20, quizQuestionCount: 0, latestScore: null, reviewDueCount: 0, reviewNewCount: 20, createdAt: stale, updatedAt: stale, lastStudiedAt: stale }];
  const lectures = [{ id: "lecture-new", title: "Operating Systems", sourceType: "lecture", sourceFileName: null, durationSeconds: 1200, wordCount: 2000, hasAiNotes: false, flashcardCount: 0, quizQuestionCount: 0, chapterCount: 0, createdAt: recent, updatedAt: recent, lastStudiedAt: recent }];
  assert.equal(getMeaningfulContinuation(sets, lectures, false, NOW)?.destination, "/study/recent-set");
  assert.equal(getMeaningfulContinuation([], lectures, true, NOW), null);
});

test("returning states and local day boundaries are deterministic and non-punitive", () => {
  assert.equal(classifyReturningState(NOW - 14 * 86_400_000, NOW, true), "inactive");
  assert.equal(classifyReturningState(NOW - 31 * 86_400_000, NOW, true), "long_inactive");
  assert.equal(retentionLocalDate(Date.parse("2026-08-26T19:00:00Z"), -330), "2026-08-27");
});

test("retention analytics accepts only coarse enumerated metadata", () => {
  assert.deepEqual(parseProductEventInput({ eventName: "start_studying_clicked", eventContext: "due_reviews" }), { eventName: "start_studying_clicked", sourceType: null, studyMode: null, eventContext: "due_reviews" });
  assert.throws(() => parseProductEventInput({ eventName: "today_viewed", eventContext: "today_dashboard", topic: "private topic" }), /safe metadata only/);
});

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(column) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return column && row ? row[column] ?? null : row; }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  runSync() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
  async run() { return this.runSync(); }
}
class Database {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys=ON"); }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) { this.sqlite.exec("BEGIN IMMEDIATE"); try { const result = statements.map((statement) => statement.runSync()); this.sqlite.exec("COMMIT"); return result; } catch (error) { this.sqlite.exec("ROLLBACK"); throw error; } }
}
async function database() {
  const db = new Database(); const directory = new URL("../drizzle/", import.meta.url);
  const names = (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  for (const name of names) { const migration = await readFile(new URL(name, directory), "utf8"); for (const sql of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(sql); }
  return db;
}
function insertSet(db, id, userId, now) {
  db.sqlite.prepare("INSERT INTO study_sets (id,user_id,client_save_key,title,source_type,source_text,source_word_count,studied_word_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, userId, `key-${id}`, id, "manual", "private material", 2, 2, now, now);
}
function emptySignals() {
  return {
    dashboard: { studySets: [], lectures: [], recentAttempts: [], progress: { totalStudySets: 1, totalLectures: 0, totalAttempts: 0, averageScore: null }, review: { dueCount: 0, newCount: 0, newAvailableCount: 0, sessionCardCount: 0, remainingDueCount: 0, reviewedToday: 0 } },
    lectures: [], learningInsights: { overview: { topicsStudied: 0, reviewsCompleted: 0, quizAccuracy: null, cardsReviewed: 0, needsReview: 0, developing: 0, strong: 0 }, weakTopics: [], strongTopics: [] }, todayPlan: null, mistakes: { unresolved: 0, repeated: 0 },
    planOverview: { plan: { type: "free", label: "Free", status: "active", accessUntil: null }, limits: {}, features: {}, usage: { ai: { limitReached: false }, tutor: {}, transcription: {}, adaptive: {} } },
  };
}

test("retention aggregation is owner-scoped, timezone-correct, and uses indexed summary queries", async () => {
  const db = await database(); const ownerTime = Date.parse("2026-08-26T18:45:00Z");
  insertSet(db, "set-owner", "owner-a", ownerTime); insertSet(db, "set-other", "owner-b", ownerTime);
  db.sqlite.prepare("INSERT INTO quiz_attempts (id,study_set_id,user_id,client_attempt_key,score,total_questions,percentage,completed_at) VALUES (?,?,?,?,?,?,?,?)").run("attempt-owner", "set-owner", "owner-a", "owner-key", 4, 5, 80, ownerTime);
  db.sqlite.prepare("INSERT INTO quiz_attempts (id,study_set_id,user_id,client_attempt_key,score,total_questions,percentage,completed_at) VALUES (?,?,?,?,?,?,?,?)").run("attempt-other", "set-other", "owner-b", "other-key", 5, 5, 100, ownerTime);
  const result = await getRetentionDashboard(db, "owner-a", emptySignals(), -330, NOW);
  assert.equal(result.localDate, "2026-08-27");
  assert.equal(result.today.quizzesCompleted, 1);
  assert.equal(result.today.actualActivityCount, 1);
  assert.equal(result.returning.lastActivityAt, new Date(ownerTime).toISOString());
  const queryPlan = db.sqlite.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM quiz_attempts WHERE user_id=? AND completed_at>=? AND completed_at<?").all("owner-a", ownerTime - 1, NOW);
  assert.ok(queryPlan.some((row) => /quiz_attempts_user_completed_idx/.test(String(row.detail))));
});

test("the existing spaced-repetition engine honors the retention catch-up limit", async () => {
  const db = await database(); insertSet(db, "review-set", "review-owner", NOW - 1000);
  const insertCard = db.sqlite.prepare("INSERT INTO flashcards (id,study_set_id,question,answer,position,created_at) VALUES (?,?,?,?,?,?)");
  const insertState = db.sqlite.prepare("INSERT INTO flashcard_review_states (flashcard_id,user_id,status,ease_factor,interval_days,repetitions,last_reviewed_at,next_review_at,total_reviews,correct_reviews,incorrect_reviews,created_at,updated_at) VALUES (?,?,'review',2.5,1,1,?,?,1,1,0,?,?)");
  for (let index = 0; index < 30; index += 1) { const id = `card-${index}`; insertCard.run(id, "review-set", `Question ${index}`, `Answer ${index}`, index, NOW - 1000); insertState.run(id, "review-owner", NOW - 2000, NOW - 1000, NOW - 3000, NOW - 1000); }
  const session = await getReviewSession(db, "review-owner", null, -330, NOW, 20);
  assert.equal(session.cards.length, 20);
  assert.equal(session.summary.dueCount, 30);
  assert.equal(session.summary.remainingDueCount, 10);
});
