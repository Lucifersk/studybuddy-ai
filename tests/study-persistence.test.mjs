import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { filterAndSortStudySets } from "../app/utils/studySetManagement.ts";
import {
  StudyPersistenceError,
  deleteStudySet,
  getDashboardSummary,
  getQuizAttemptDetails,
  getReviewSession,
  getStudySet,
  parseFlashcardReviewInput,
  renameStudySet,
  saveFlashcardReview,
  saveQuizAttempt,
  saveStudySet,
} from "../app/services/studyPersistence.ts";

class LocalD1Statement {
  constructor(database, sql, values = []) {
    this.database = database;
    this.sql = sql;
    this.values = values;
  }

  bind(...values) {
    return new LocalD1Statement(this.database, this.sql, values);
  }

  async first(columnName) {
    const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null;
    return columnName && row ? row[columnName] ?? null : row;
  }

  async all() {
    return { results: this.database.sqlite.prepare(this.sql).all(...this.values), success: true, meta: {} };
  }

  runSync() {
    const result = this.database.sqlite.prepare(this.sql).run(...this.values);
    return { results: [], success: true, meta: { changes: Number(result.changes) } };
  }

  async run() {
    return this.runSync();
  }
}

class LocalD1Database {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys = ON");
  }

  prepare(sql) {
    return new LocalD1Statement(this, sql);
  }

  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.runSync());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  count(table) {
    return Number(this.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count);
  }
}

const userA = { userId: "user_a_stable_123", email: "a@example.com" };
const userB = { userId: "user_b_stable_456", email: "b@example.com" };

function quizPayload(overrides = {}) {
  return {
    clientSaveKey: "save_quiz_session_123",
    studySetId: null,
    title: "Cell Biology",
    sourceType: "manual",
    sourceText: "Cells contain membranes nuclei ribosomes mitochondria and cytoplasm for essential biological functions.",
    sourceFileName: null,
    sourcePageCount: null,
    sourceWordCount: 11,
    extractionMethod: null,
    pdfStudyMode: null,
    selectedPageStart: null,
    selectedPageEnd: null,
    studiedWordCount: 11,
    contentType: "quiz",
    generationSettings: {
      difficulty: "hard",
      subject: "biology",
      customSubject: "",
      examType: "university-exam",
      flashcardCount: 10,
      quizQuestionCount: 15,
    },
    flashcards: [],
    quiz: [
      { question: "Question 1?", options: ["A1", "B1", "C1", "D1"], correctIndex: 0 },
      { question: "Question 2?", options: ["A2", "B2", "C2", "D2"], correctIndex: 1 },
      { question: "Question 3?", options: ["A3", "B3", "C3", "D3"], correctIndex: 2 },
      { question: "Question 4?", options: ["A4", "B4", "C4", "D4"], correctIndex: 3 },
    ],
    ...overrides,
  };
}

function pdfFlashcardPayload() {
  const sourceText = "Selected page content about forces motion energy momentum waves and electricity for revision.";
  return {
    clientSaveKey: "save_large_pdf_session_456",
    studySetId: null,
    title: "Physics revision",
    sourceType: "pdf",
    sourceText,
    sourcePageSpans: [{ pageNumber: 20, start: 0, end: sourceText.length }],
    sourceFileName: "Physics revision.pdf",
    sourcePageCount: 80,
    sourceWordCount: 24_000,
    extractionMethod: "hybrid",
    pdfStudyMode: "selected",
    selectedPageStart: 20,
    selectedPageEnd: 35,
    studiedWordCount: 4_800,
    contentType: "flashcards",
    flashcards: [
      { question: "Card 1?", answer: "Answer 1" },
      { question: "Card 2?", answer: "Answer 2" },
      { question: "Card 3?", answer: "Answer 3" },
      { question: "Card 4?", answer: "Answer 4" },
    ],
    quiz: [],
  };
}

async function createHarness() {
  const database = new LocalD1Database();
  for (const name of ["0000_strong_pride.sql", "0001_lonely_molly_hayes.sql", "0002_perpetual_ghost_rider.sql", "0003_equal_captain_marvel.sql", "0004_amused_the_leader.sql", "0005_brave_morph.sql", "0006_safe_titania.sql", "0007_concerned_dexter_bennett.sql", "0008_tricky_gateway.sql", "0009_pale_darwin.sql", "0010_bizarre_trish_tilby.sql", "0011_faithful_diamondback.sql", "0012_vengeful_romulus.sql", "0013_tranquil_gargoyle.sql", "0014_flimsy_calypso.sql"]) {
    const migration = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) database.sqlite.exec(statement);
  }
  database.sqlite.exec(await readFile(new URL("../drizzle/0025_study_source_page_spans.sql", import.meta.url), "utf8"));

  async function request(path, { identity, method = "GET", body } = {}) {
    if (!identity) return Response.json({ error: "Sign in to save and access study sets." }, { status: 401 });
    try {
      const url = new URL(path, "http://local.test");
      const pathname = url.pathname;
      if (pathname === "/api/study-sets" && method === "POST") {
        const saved = await saveStudySet(database, identity.userId, body);
        return Response.json(saved, { status: saved.duplicate ? 200 : 201 });
      }
      if (pathname === "/api/quiz-attempts" && method === "POST") {
        const saved = await saveQuizAttempt(database, identity.userId, body);
        return Response.json(saved, { status: saved.duplicate ? 200 : 201 });
      }
      if (pathname === "/api/dashboard" && method === "GET") {
        return Response.json(await getDashboardSummary(database, identity.userId, 6, 5, Number(url.searchParams.get("timezoneOffset") ?? 0)));
      }
      if (pathname === "/api/reviews" && method === "GET") {
        return Response.json(await getReviewSession(database, identity.userId, url.searchParams.get("studySetId"), Number(url.searchParams.get("timezoneOffset") ?? 0)));
      }
      if (pathname === "/api/reviews" && method === "POST") {
        return Response.json(await saveFlashcardReview(database, identity.userId, body));
      }
      const attemptId = pathname.match(/^\/api\/quiz-attempts\/([^/]+)$/)?.[1];
      if (attemptId && method === "GET") {
        return Response.json(await getQuizAttemptDetails(database, identity.userId, attemptId));
      }
      const id = pathname.match(/^\/api\/study-sets\/([^/]+)$/)?.[1];
      if (!id) return Response.json({ error: "Not found" }, { status: 404 });
      if (method === "GET") return Response.json(await getStudySet(database, identity.userId, id));
      if (method === "PATCH") return Response.json(await renameStudySet(database, identity.userId, id, body));
      if (method === "DELETE") {
        await deleteStudySet(database, identity.userId, id);
        return new Response(null, { status: 204 });
      }
      return Response.json({ error: "Method not allowed" }, { status: 405 });
    } catch (error) {
      if (error instanceof StudyPersistenceError) return Response.json({ error: error.message }, { status: error.status });
      throw error;
    }
  }
  return { database, request };
}

test("authenticated study persistence is atomic, ordered, idempotent, and owner-isolated", async () => {
  const { database, request } = await createHarness();

  const guestSave = await request("/api/study-sets", { method: "POST", body: quizPayload() });
  assert.equal(guestSave.status, 401);
  assert.equal(database.count("study_sets"), 0);

  const injectedIdentity = await request("/api/study-sets", { identity: userA, method: "POST", body: quizPayload({ userId: userB.userId }) });
  assert.equal(injectedIdentity.status, 400);

  const createQuiz = await request("/api/study-sets", { identity: userA, method: "POST", body: quizPayload() });
  assert.equal(createQuiz.status, 201);
  const { studySetId } = await createQuiz.json();
  assert.ok(studySetId);
  assert.equal(database.count("study_sets"), 1);
  assert.equal(database.count("quiz_questions"), 4);
  const originalQuestionIds = database.sqlite.prepare("SELECT id FROM quiz_questions ORDER BY position").all().map((row) => row.id);

  const duplicateSave = await request("/api/study-sets", { identity: userA, method: "POST", body: quizPayload() });
  assert.equal(duplicateSave.status, 200);
  assert.equal((await duplicateSave.json()).studySetId, studySetId);
  assert.equal(database.count("study_sets"), 1);
  assert.equal(database.count("quiz_questions"), 4);
  assert.deepEqual(database.sqlite.prepare("SELECT id FROM quiz_questions ORDER BY position").all().map((row) => row.id), originalQuestionIds);

  const ownRead = await request(`/api/study-sets/${studySetId}`, { identity: userA });
  assert.equal(ownRead.status, 200);
  const ownSet = await ownRead.json();
  assert.deepEqual(ownSet.quiz.map((question) => question.position), [0, 1, 2, 3]);
  assert.deepEqual(ownSet.quiz[2].options, ["A3", "B3", "C3", "D3"]);
  assert.equal(ownSet.quiz[2].correctIndex, 2);
  assert.deepEqual(ownSet.studySet.generationSettings, quizPayload().generationSettings);

  for (const [method, body] of [["GET", undefined], ["PATCH", { title: "Stolen" }], ["DELETE", undefined]]) {
    const response = await request(`/api/study-sets/${studySetId}`, { identity: userB, method, body });
    assert.equal(response.status, 404, `${method} must hide another user's study set`);
  }
  assert.equal(database.count("study_sets"), 1);

  const foreignAttempt = await request("/api/quiz-attempts", { identity: userB, method: "POST", body: { studySetId, clientAttemptKey: "attempt_foreign_123", answers: [0, 0, 2, 1] } });
  assert.equal(foreignAttempt.status, 404);

  const saveAttempt = await request("/api/quiz-attempts", { identity: userA, method: "POST", body: { studySetId, clientAttemptKey: "attempt_owner_123", answers: [0, 0, 2, 1] } });
  assert.equal(saveAttempt.status, 201);
  const attempt = await saveAttempt.json();
  assert.equal(attempt.score, 2);
  assert.equal(attempt.totalQuestions, 4);
  assert.equal(attempt.percentage, 50);
  assert.equal(database.count("quiz_attempts"), 1);
  assert.equal(database.count("quiz_answers"), 4);

  const duplicateAttempt = await request("/api/quiz-attempts", { identity: userA, method: "POST", body: { studySetId, clientAttemptKey: "attempt_owner_123", answers: [0, 0, 2, 1] } });
  assert.equal(duplicateAttempt.status, 200);
  assert.equal(database.count("quiz_attempts"), 1);

  const attemptRead = await request(`/api/quiz-attempts/${attempt.attemptId}`, { identity: userA });
  assert.equal(attemptRead.status, 200);
  const savedAttempt = await attemptRead.json();
  assert.equal(savedAttempt.attempt.percentage, 50);
  assert.deepEqual(savedAttempt.answers, [0, 0, 2, 1]);
  assert.deepEqual(savedAttempt.questions.map((question) => question.position), [0, 1, 2, 3]);
  assert.equal((await request(`/api/quiz-attempts/${attempt.attemptId}`, { identity: userB })).status, 404);

  const rename = await request(`/api/study-sets/${studySetId}`, { identity: userA, method: "PATCH", body: { title: "Renamed biology" } });
  assert.equal(rename.status, 200);
  assert.equal((await rename.json()).title, "Renamed biology");

  const createPdf = await request("/api/study-sets", { identity: userA, method: "POST", body: pdfFlashcardPayload() });
  assert.equal(createPdf.status, 201);
  const pdfSetId = (await createPdf.json()).studySetId;
  const pdfRead = await request(`/api/study-sets/${pdfSetId}`, { identity: userA });
  assert.equal((await request(`/api/study-sets/${pdfSetId}`, { identity: userB })).status, 404, "another user must not load a deck for export");
  const pdfSet = await pdfRead.json();
  assert.equal(pdfSet.studySet.sourceFileName, "Physics revision.pdf");
  assert.equal(pdfSet.studySet.sourcePageCount, 80);
  assert.equal(pdfSet.studySet.sourceWordCount, 24_000);
  assert.equal(pdfSet.studySet.extractionMethod, "hybrid");
  assert.equal(pdfSet.studySet.pdfStudyMode, "selected");
  assert.equal(pdfSet.studySet.selectedPageStart, 20);
  assert.equal(pdfSet.studySet.selectedPageEnd, 35);
  assert.deepEqual(pdfSet.studySet.sourcePageSpans, [{ pageNumber: 20, start: 0, end: pdfFlashcardPayload().sourceText.length }]);
  assert.equal(pdfSet.studySet.studiedWordCount, 4_800);
  assert.deepEqual(pdfSet.flashcards.map((card) => card.position), [0, 1, 2, 3]);

  const dashboardResponse = await request("/api/dashboard", { identity: userA });
  assert.equal(dashboardResponse.status, 200);
  const dashboard = await dashboardResponse.json();
  assert.equal(dashboard.progress.totalStudySets, 2);
  assert.equal(dashboard.progress.totalAttempts, 1);
  assert.equal(dashboard.progress.averageScore, 50);
  assert.equal(dashboard.studySets.find((set) => set.id === studySetId).quizQuestionCount, 4);
  assert.equal(dashboard.studySets.find((set) => set.id === pdfSetId).flashcardCount, 4);
  assert.equal(dashboard.studySets.find((set) => set.id === pdfSetId).reviewNewCount, 4);
  assert.deepEqual(dashboard.review, { dueCount: 0, newCount: 4, newAvailableCount: 4, sessionCardCount: 4, remainingDueCount: 0, reviewedToday: 0 });
  assert.equal(JSON.stringify(dashboard).includes("Selected page content about forces"), false, "dashboard summaries must omit source text");
  assert.deepEqual(await (await request("/api/dashboard", { identity: userB })).json(), {
    studySets: [], lectures: [], recentAttempts: [], progress: { totalStudySets: 0, totalLectures: 0, totalAttempts: 0, averageScore: null }, review: { dueCount: 0, newCount: 0, newAvailableCount: 0, sessionCardCount: 0, remainingDueCount: 0, reviewedToday: 0 },
  });

  const removePdf = await request(`/api/study-sets/${pdfSetId}`, { identity: userA, method: "DELETE" });
  assert.equal(removePdf.status, 204);
  assert.equal((await request(`/api/study-sets/${pdfSetId}`, { identity: userA })).status, 404, "deleted decks must not remain exportable");
  assert.equal(database.count("flashcards"), 0);
  assert.equal(database.count("flashcard_review_states"), 0);
});

test("existing flashcards migrate as new without regeneration", async () => {
  const database = new LocalD1Database();
  for (const name of ["0000_strong_pride.sql", "0001_lonely_molly_hayes.sql", "0002_perpetual_ghost_rider.sql"]) {
    const migration = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) database.sqlite.exec(statement);
  }
  const createdAt = Date.parse("2026-08-01T00:00:00.000Z");
  database.sqlite.prepare("INSERT INTO study_sets (id, user_id, client_save_key, title, source_type, source_text, source_word_count, studied_word_count, created_at, updated_at) VALUES (?, ?, ?, ?, 'manual', ?, 5, 5, ?, ?)")
    .run("legacy_set_123", userA.userId, "legacy_save_123", "Legacy deck", "Older saved flashcards remain available", createdAt, createdAt);
  for (let index = 0; index < 4; index += 1) database.sqlite.prepare("INSERT INTO flashcards (id, study_set_id, question, answer, position, created_at) VALUES (?, 'legacy_set_123', ?, ?, ?, ?)").run(`legacy_card_${index}`, `Question ${index}`, `Answer ${index}`, index, createdAt);
  const migration = await readFile(new URL("../drizzle/0003_equal_captain_marvel.sql", import.meta.url), "utf8");
  for (const statement of migration.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) database.sqlite.exec(statement);
  const states = database.sqlite.prepare("SELECT status, interval_days, next_review_at, total_reviews FROM flashcard_review_states ORDER BY flashcard_id").all();
  assert.equal(states.length, 4);
  assert.ok(states.every((state) => state.status === "new" && state.interval_days === 0 && state.next_review_at === null && state.total_reviews === 0));
  assert.equal((await getReviewSession(database, userA.userId, "legacy_set_123", 0, createdAt)).cards.length, 4);
});

test("daily and deck review sessions enforce limits, ownership, deterministic saves, and cascades", async () => {
  const { database, request } = await createHarness();
  const flashcards = Array.from({ length: 70 }, (_, index) => ({ question: `Review question ${index}?`, answer: `Review answer ${index}` }));
  const created = await request("/api/study-sets", { identity: userA, method: "POST", body: { ...pdfFlashcardPayload(), clientSaveKey: "review_large_deck_123", flashcards } });
  const { studySetId } = await created.json();
  assert.equal(database.count("flashcard_review_states"), 70);

  const initial = await (await request(`/api/reviews?studySetId=${studySetId}`, { identity: userA })).json();
  assert.equal(initial.cards.length, 20);
  assert.equal(initial.summary.newCount, 70);
  assert.equal(initial.summary.newAvailableCount, 20);
  assert.ok(initial.cards.every((card) => card.studySetId === studySetId && card.reviewState.status === "new"));
  assert.equal((await request(`/api/reviews?studySetId=${studySetId}`, { identity: userB })).status, 404);

  const first = initial.cards[0];
  const reviewBody = { flashcardId: first.id, clientReviewKey: "review_event_owner_123", rating: "good" };
  const saved = await request("/api/reviews", { identity: userA, method: "POST", body: reviewBody });
  assert.equal(saved.status, 200);
  const savedResult = await saved.json();
  assert.equal(savedResult.newIntervalDays, 1);
  assert.equal(savedResult.duplicate, false);
  const state = database.sqlite.prepare("SELECT status, interval_days, repetitions, total_reviews, correct_reviews, next_review_at FROM flashcard_review_states WHERE flashcard_id = ?").get(first.id);
  assert.deepEqual({ status: state.status, interval: state.interval_days, repetitions: state.repetitions, total: state.total_reviews, correct: state.correct_reviews }, { status: "learning", interval: 1, repetitions: 1, total: 1, correct: 1 });
  assert.ok(state.next_review_at > Date.now());
  assert.equal(database.count("flashcard_review_events"), 1);

  const duplicate = await request("/api/reviews", { identity: userA, method: "POST", body: reviewBody });
  assert.equal((await duplicate.json()).duplicate, true);
  assert.equal(database.count("flashcard_review_events"), 1);
  assert.equal((await request("/api/reviews", { identity: userB, method: "POST", body: { ...reviewBody, clientReviewKey: "foreign_review_123" } })).status, 404);
  assert.throws(() => parseFlashcardReviewInput({ flashcardId: first.id, clientReviewKey: "invalid_rating_123", rating: "perfect" }), /rating is invalid/i);

  const after = await (await request(`/api/reviews?studySetId=${studySetId}`, { identity: userA })).json();
  assert.equal(after.cards.some((card) => card.id === first.id), false);
  assert.equal(after.summary.newCount, 69);

  const overdueIds = database.sqlite.prepare("SELECT flashcard_id FROM flashcard_review_states WHERE status = 'new' ORDER BY created_at, flashcard_id LIMIT 60").all().map((row) => row.flashcard_id);
  for (let index = 0; index < overdueIds.length; index += 1) database.sqlite.prepare("UPDATE flashcard_review_states SET status = ?, next_review_at = ? WHERE flashcard_id = ?").run(index % 2 ? "review" : "learning", Date.now() - (index + 1) * 86_400_000, overdueIds[index]);
  const dueSession = await (await request(`/api/reviews?studySetId=${studySetId}`, { identity: userA })).json();
  assert.equal(dueSession.cards.length, 50);
  assert.equal(dueSession.summary.dueCount, 60);
  assert.equal(dueSession.summary.remainingDueCount, 10);
  assert.equal(dueSession.cards[0].reviewState.status, "learning");

  const removed = await request(`/api/study-sets/${studySetId}`, { identity: userA, method: "DELETE" });
  assert.equal(removed.status, 204);
  assert.deepEqual({ cards: database.count("flashcards"), states: database.count("flashcard_review_states"), events: database.count("flashcard_review_events") }, { cards: 0, states: 0, events: 0 });
});

test("dashboard limits and sorts recent sets and quiz retakes without N+1 detail payloads", async () => {
  const { database, request } = await createHarness();
  const savedSets = [];
  for (let index = 0; index < 7; index += 1) {
    const response = await request("/api/study-sets", {
      identity: userA,
      method: "POST",
      body: quizPayload({ clientSaveKey: `dashboard_set_key_${index}`, title: `Study Set ${index}`, sourceText: `PRIVATE_SOURCE_${index}` }),
    });
    const { studySetId } = await response.json();
    database.sqlite.prepare("UPDATE study_sets SET updated_at = ? WHERE id = ?").run(1_700_000_000_000 + index, studySetId);
    savedSets.push(studySetId);
  }

  const attemptIds = [];
  for (let index = 0; index < 6; index += 1) {
    const response = await request("/api/quiz-attempts", {
      identity: userA,
      method: "POST",
      body: { studySetId: savedSets[index], clientAttemptKey: `dashboard_attempt_${index}`, answers: index % 2 ? [0, 1, 2, 3] : [1, 0, 1, 0] },
    });
    const attempt = await response.json();
    database.sqlite.prepare("UPDATE quiz_attempts SET completed_at = ? WHERE id = ?").run(1_800_000_000_000 + index, attempt.attemptId);
    attemptIds.push(attempt.attemptId);
  }

  const dashboard = await (await request("/api/dashboard", { identity: userA })).json();
  assert.equal(dashboard.studySets.length, 6);
  assert.deepEqual(dashboard.studySets.map((set) => set.id), savedSets.slice(1).reverse());
  assert.equal(dashboard.recentAttempts.length, 5);
  assert.deepEqual(dashboard.recentAttempts.map((attempt) => attempt.id), attemptIds.slice(1).reverse());
  assert.equal(dashboard.progress.totalStudySets, 7);
  assert.equal(dashboard.progress.totalAttempts, 6);
  assert.equal(JSON.stringify(dashboard).includes("PRIVATE_SOURCE_"), false);

  const newestHistory = await request(`/api/quiz-attempts/${attemptIds.at(-1)}`, { identity: userA });
  assert.equal(newestHistory.status, 200);
  assert.deepEqual((await newestHistory.json()).answers, [0, 1, 2, 3]);
});

test("rename validation and cascading deletion remain owner-safe and durable", async () => {
  const { database, request } = await createHarness();
  const created = await request("/api/study-sets", { identity: userA, method: "POST", body: quizPayload({ clientSaveKey: "management_set_key_123" }) });
  const { studySetId } = await created.json();
  const attempt = await request("/api/quiz-attempts", { identity: userA, method: "POST", body: { studySetId, clientAttemptKey: "management_attempt_123", answers: [0, 1, 2, 3] } });
  assert.equal(attempt.status, 201);
  assert.deepEqual({ sets: database.count("study_sets"), questions: database.count("quiz_questions"), attempts: database.count("quiz_attempts"), answers: database.count("quiz_answers") }, { sets: 1, questions: 4, attempts: 1, answers: 4 });

  for (const title of ["", "   ", "x".repeat(101)]) {
    const response = await request(`/api/study-sets/${studySetId}`, { identity: userA, method: "PATCH", body: { title } });
    assert.equal(response.status, 400);
  }
  const maxTitle = "M".repeat(100);
  const maxRename = await request(`/api/study-sets/${studySetId}`, { identity: userA, method: "PATCH", body: { title: `  ${maxTitle}  ` } });
  assert.equal(maxRename.status, 200);
  assert.equal((await maxRename.json()).title, maxTitle);
  assert.equal((await (await request(`/api/study-sets/${studySetId}`, { identity: userA })).json()).studySet.title, maxTitle);

  assert.equal((await request(`/api/study-sets/${studySetId}`, { identity: userB, method: "PATCH", body: { title: "Foreign rename" } })).status, 404);
  assert.equal((await request(`/api/study-sets/${studySetId}`, { identity: userB, method: "DELETE" })).status, 404);

  const deleted = await request(`/api/study-sets/${studySetId}`, { identity: userA, method: "DELETE" });
  assert.equal(deleted.status, 204);
  assert.deepEqual({ sets: database.count("study_sets"), questions: database.count("quiz_questions"), attempts: database.count("quiz_attempts"), answers: database.count("quiz_answers") }, { sets: 0, questions: 0, attempts: 0, answers: 0 });
  assert.equal((await request(`/api/study-sets/${studySetId}`, { identity: userA, method: "PATCH", body: { title: "Stale tab rename" } })).status, 404);
  assert.deepEqual((await (await request("/api/dashboard", { identity: userA })).json()).recentAttempts, []);
});

test("study-set search, source filters, and all sort options compose predictably", () => {
  const sets = [
    { id: "biology_notes", title: "Cell Biology", sourceType: "manual", sourceFileName: null, flashcardCount: 4, quizQuestionCount: 0, latestScore: null, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-23T00:00:00.000Z", lastStudiedAt: "2026-08-23T00:00:00.000Z" },
    { id: "physics_pdf", title: "Forces Review", sourceType: "pdf", sourceFileName: "Physics Chapter 4.pdf", flashcardCount: 4, quizQuestionCount: 0, latestScore: null, createdAt: "2026-08-22T00:00:00.000Z", updatedAt: "2026-08-22T00:00:00.000Z", lastStudiedAt: "2026-08-22T00:00:00.000Z" },
    { id: "algebra_notes", title: "algebra basics", sourceType: "manual", sourceFileName: null, flashcardCount: 0, quizQuestionCount: 4, latestScore: 75, createdAt: "2026-08-21T00:00:00.000Z", updatedAt: "2026-08-21T00:00:00.000Z", lastStudiedAt: "2026-08-21T00:00:00.000Z" },
  ];

  assert.deepEqual(filterAndSortStudySets(sets, "  BIOLOGY ", "all", "updated").map((set) => set.id), ["biology_notes"]);
  assert.deepEqual(filterAndSortStudySets(sets, "chapter 4", "pdf", "updated").map((set) => set.id), ["physics_pdf"]);
  assert.deepEqual(filterAndSortStudySets(sets, "biology", "pdf", "updated"), []);
  assert.deepEqual(filterAndSortStudySets(sets, "", "manual", "updated").map((set) => set.id), ["biology_notes", "algebra_notes"]);
  assert.deepEqual(filterAndSortStudySets(sets, "", "all", "newest").map((set) => set.id), ["physics_pdf", "algebra_notes", "biology_notes"]);
  assert.deepEqual(filterAndSortStudySets(sets, "", "all", "oldest").map((set) => set.id), ["biology_notes", "algebra_notes", "physics_pdf"]);
  assert.deepEqual(filterAndSortStudySets(sets, "", "all", "name-asc").map((set) => set.id), ["algebra_notes", "biology_notes", "physics_pdf"]);
  assert.deepEqual(filterAndSortStudySets(sets, "", "all", "name-desc").map((set) => set.id), ["physics_pdf", "biology_notes", "algebra_notes"]);
});
