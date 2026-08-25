import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { PLAN_FEATURES, PLAN_LIMITS, TECHNICAL_LIMITS } from "../app/utils/planConfig.ts";
import { actorForGuest, actorForUser, failGenerationRequest, reserveGenerationRequest, UsagePersistenceError } from "../app/services/usagePersistence.ts";
import { claimTranscriptionSegment, completeTranscriptionRequest, getTranscriptionUsageSummary, recordTranscriptionSegment, reserveTranscriptionRequest } from "../app/services/transcriptionUsagePersistence.ts";
import { completeAdaptiveSessionAllowance, getPlanOverview, releaseAdaptiveSessionAllowance, reserveAdaptiveSessionAllowance } from "../app/services/planPersistence.ts";
import { parseProductEventInput } from "../app/services/onboardingPersistence.ts";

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
  const db = new Database();
  const directory = new URL("../drizzle/", import.meta.url);
  const names = (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  for (const name of names) {
    const migration = await readFile(new URL(name, directory), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) db.sqlite.exec(statement);
  }
  return db;
}
function transcription(id, seconds) { return { transcriptionRequestId: id, segmentCount: 1, segmentIndex: 0, durationSeconds: seconds, totalDurationSeconds: seconds, audioBytes: 1_000, mimeType: "audio/webm" }; }
async function finishTranscription(db, actor, id, seconds, now) {
  const metadata = transcription(id, seconds);
  const request = await reserveTranscriptionRequest(db, actor, metadata, now);
  await claimTranscriptionSegment(db, actor, metadata, now + 1);
  await recordTranscriptionSegment(db, request.id, metadata, "openai", "test", now + 2);
  return completeTranscriptionRequest(db, actor, id, now + 3);
}

test("Free preserves the complete study loop while Pro differentiates through honest capacity", () => {
  assert.equal(PLAN_FEATURES.free.flashcards, true);
  assert.equal(PLAN_FEATURES.free.quizzes, true);
  assert.equal(PLAN_FEATURES.free.saveContent, true);
  assert.equal(PLAN_FEATURES.free.spacedRepetition, true);
  assert.equal(PLAN_FEATURES.free.export, true);
  assert.equal(PLAN_FEATURES.free.mistakeNotebook, true);
  assert.equal(PLAN_FEATURES.guest.saveContent, false);
  assert.equal(PLAN_FEATURES.pro.analytics, "advanced");
  for (const key of ["aiGenerationsPerDay", "lectureChatMessagesPerDay", "transcriptionMinutesPerMonth", "maxLectureMinutes", "maxPdfPages", "maxOcrPagesPerPdf", "adaptiveSessionsPerDay"]) {
    assert.ok(PLAN_LIMITS.pro[key] > PLAN_LIMITS.free[key]);
    assert.ok(Number.isFinite(PLAN_LIMITS.pro[key]));
  }
  assert.equal(PLAN_LIMITS.pro.maxPdfPages, TECHNICAL_LIMITS.maxPdfPages);
});

test("a 20-minute lecture consumes 20 monthly minutes once and plan length is server-enforced", async () => {
  const db = await database();
  const actor = actorForUser("phase4b-transcription", "free");
  const now = Date.UTC(2026, 7, 5, 10);
  await finishTranscription(db, actor, "phase4b_transcription_20m", 1_200, now);
  await completeTranscriptionRequest(db, actor, "phase4b_transcription_20m", now + 4);
  const usage = await getTranscriptionUsageSummary(db, actor, now + 5);
  assert.equal(usage.monthlyUsedSeconds, 1_200);
  assert.equal(usage.monthlyRemainingSeconds, 6_000);
  await assert.rejects(reserveTranscriptionRequest(db, actor, transcription("phase4b_too_long_free", 1_801), now + 61_000), (error) => error instanceof UsagePersistenceError && error.code === "lecture_duration_limit_reached");
  await assert.rejects(reserveTranscriptionRequest(db, actorForGuest("phase4b-guest"), transcription("phase4b_too_long_guest", 901), now), (error) => error instanceof UsagePersistenceError && error.code === "lecture_duration_limit_reached");
});

test("monthly transcription allowance is distinct from daily action count", async () => {
  const db = await database();
  const actor = actorForUser("phase4b-monthly", "free");
  const base = Date.UTC(2026, 7, 1, 9);
  for (let day = 0; day < 4; day += 1) await finishTranscription(db, actor, `phase4b_month_${day}`, 1_800, base + day * 86_400_000);
  const usage = await getTranscriptionUsageSummary(db, actor, base + 4 * 86_400_000);
  assert.equal(usage.used, 0);
  assert.equal(usage.monthlyUsedSeconds, PLAN_LIMITS.free.transcriptionMinutesPerMonth * 60);
  await assert.rejects(reserveTranscriptionRequest(db, actor, transcription("phase4b_month_block", 60), base + 4 * 86_400_000), (error) => error instanceof UsagePersistenceError && error.code === "transcription_monthly_limit_reached");
});

test("PDF plan pages and Adaptive sessions are enforced atomically on the server", async () => {
  const db = await database();
  const guest = actorForGuest("phase4b-pdf-guest");
  await assert.rejects(reserveGenerationRequest(db, guest, { generationRequestId: "phase4b_pdf_guest", generationType: "flashcards", sourceType: "pdf", chunkCount: 1, chunkIndex: 0, pageCount: 31 }), (error) => error instanceof UsagePersistenceError && error.code === "pdf_plan_limit_reached");
  const guestAdaptiveNow = Date.UTC(2026, 7, 8, 7);
  await reserveAdaptiveSessionAllowance(db, guest, "guest-adaptive-1", guestAdaptiveNow);
  await assert.rejects(reserveAdaptiveSessionAllowance(db, guest, "guest-adaptive-2", guestAdaptiveNow), (error) => error instanceof UsagePersistenceError && error.code === "adaptive_usage_limit_reached");
  const free = actorForUser("phase4b-adaptive", "free");
  const allowed = await reserveGenerationRequest(db, free, { generationRequestId: "phase4b_pdf_free", generationType: "quiz", sourceType: "ocr", chunkCount: 1, chunkIndex: 0, pageCount: 100 });
  assert.equal(allowed.status, "reserved");
  await failGenerationRequest(db, free, "phase4b_pdf_free");
  await assert.rejects(reserveGenerationRequest(db, free, { generationRequestId: "phase4b_pdf_free_block", generationType: "quiz", sourceType: "pdf", chunkCount: 1, chunkIndex: 0, pageCount: 101 }), (error) => error instanceof UsagePersistenceError && error.code === "pdf_plan_limit_reached");
  const now = Date.UTC(2026, 7, 8, 8);
  const adaptiveIds = Array.from({ length: PLAN_LIMITS.free.adaptiveSessionsPerDay }, (_, index) => `free-adaptive-${index}`);
  await Promise.all(adaptiveIds.map((id) => reserveAdaptiveSessionAllowance(db, free, id, now)));
  await assert.rejects(reserveAdaptiveSessionAllowance(db, free, "free-adaptive-blocked", now), (error) => error instanceof UsagePersistenceError && error.code === "adaptive_usage_limit_reached");
  await releaseAdaptiveSessionAllowance(db, free, adaptiveIds[0], now);
  await reserveAdaptiveSessionAllowance(db, free, adaptiveIds[0], now);
  assert.equal((await getPlanOverview(db, free, now)).usage.adaptive.remaining, 0);
});

test("Adaptive allowance retries are idempotent for the same actor and request ID", async () => {
  const db = await database();
  const actor = actorForUser("phase4b-adaptive-idempotent", "free");
  const now = Date.UTC(2026, 7, 8, 9);
  const first = await reserveAdaptiveSessionAllowance(db, actor, "adaptive-idempotency-1", now, "adaptive-session-1");
  assert.equal(first.duplicate, false);
  await completeAdaptiveSessionAllowance(db, actor, "adaptive-idempotency-1", "adaptive-session-1", now + 1);
  const retry = await reserveAdaptiveSessionAllowance(db, actor, "adaptive-idempotency-1", now + 2, "ignored-session");
  assert.equal(retry.duplicate, true);
  assert.equal(retry.status, "succeeded");
  assert.equal(retry.resource_id, "adaptive-session-1");
  assert.equal((await getPlanOverview(db, actor, now + 3)).usage.adaptive.used, 1);
});

test("plan metrics accept only enumerated safe metadata and first-time UX remains value-first", async () => {
  assert.deepEqual(parseProductEventInput({ eventName: "upgrade_cta_clicked", plan: "free", eventContext: "tutor_limit" }), { eventName: "upgrade_cta_clicked", sourceType: null, studyMode: null, plan: "free", eventContext: "tutor_limit" });
  assert.throws(() => parseProductEventInput({ eventName: "limit_reached", eventContext: "generation_limit", question: "private text" }), /safe metadata only/);
  const [firstTime, plans] = await Promise.all([readFile(new URL("../app/components/FirstTimeDashboard.tsx", import.meta.url), "utf8"), readFile(new URL("../app/components/PlansApp.tsx", import.meta.url), "utf8")]);
  assert.doesNotMatch(firstTime, /Upgrade to Pro|Compare plans/i);
  assert.match(plans, /Free keeps the complete learn → test → review loop/);
  assert.doesNotMatch(plans, /Unlimited AI|Unlimited PDF/i);
});
