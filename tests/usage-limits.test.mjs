import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { PLAN_LIMITS } from "../app/utils/planConfig.ts";
import {
  UsagePersistenceError,
  actorForGuest,
  actorForUser,
  claimGenerationChunk,
  completeGenerationRequest,
  failGenerationRequest,
  getUsageSummary,
  recordGenerationChunk,
  reserveGenerationRequest,
  resolveAuthenticatedPlan,
  utcUsageDate,
} from "../app/services/usagePersistence.ts";

class LocalD1Statement {
  constructor(database, sql, values = []) {
    this.database = database;
    this.sql = sql;
    this.values = values;
  }
  bind(...values) { return new LocalD1Statement(this.database, this.sql, values); }
  async first(columnName) {
    const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null;
    return columnName && row ? row[columnName] ?? null : row;
  }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  runSync() {
    const result = this.database.sqlite.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes) } };
  }
  async run() { return this.runSync(); }
}

class LocalD1Database {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys = ON");
  }
  prepare(sql) { return new LocalD1Statement(this, sql); }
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
}

const MIGRATIONS = [
  "0000_strong_pride.sql",
  "0001_lonely_molly_hayes.sql",
  "0002_perpetual_ghost_rider.sql",
  "0003_equal_captain_marvel.sql",
  "0004_amused_the_leader.sql",
  "0005_brave_morph.sql",
  "0006_safe_titania.sql",
  "0007_concerned_dexter_bennett.sql",
  "0008_tricky_gateway.sql",
  "0009_pale_darwin.sql",
  "0010_bizarre_trish_tilby.sql",
  "0011_faithful_diamondback.sql",
  "0012_vengeful_romulus.sql",
  "0013_tranquil_gargoyle.sql",
  "0014_flimsy_calypso.sql",
  "0015_heavy_lucky_pierre.sql",
  "0016_curly_jigsaw.sql",
  "0017_familiar_saracen.sql",
  "0018_silky_swarm.sql",
  "0019_shallow_taskmaster.sql",
  "0020_stale_prima.sql",
];

async function createDatabase() {
  const db = new LocalD1Database();
  for (const name of MIGRATIONS) {
    const migration = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) db.sqlite.exec(statement);
  }
  return db;
}

function metadata(id, overrides = {}) {
  return {
    generationRequestId: id,
    generationType: "flashcards",
    sourceType: "manual",
    chunkCount: 1,
    chunkIndex: 0,
    pageCount: null,
    ...overrides,
  };
}

async function successfulAiGeneration(db, actor, id, now, overrides = {}) {
  const details = metadata(id, overrides);
  const request = await reserveGenerationRequest(db, actor, details, now);
  await claimGenerationChunk(db, actor, details, now + 1);
  await recordGenerationChunk(db, request.id, details.chunkIndex, "ai", "test-model", now + 2);
  return completeGenerationRequest(db, actor, id, now + 3);
}

test("central plan limits and UTC calendar reset are stable", () => {
  assert.deepEqual(PLAN_LIMITS, {
    guest: { aiGenerationsPerDay: 3, transcriptionsPerDay: 1, transcriptionMinutesPerMonth: 15, maxLectureMinutes: 15, lectureChatMessagesPerDay: 5, maxPdfBytes: 5 * 1024 * 1024, maxPdfPages: 30, maxOcrPagesPerPdf: 10, adaptiveSessionsPerDay: 1 },
    free: { aiGenerationsPerDay: 10, transcriptionsPerDay: 3, transcriptionMinutesPerMonth: 120, maxLectureMinutes: 30, lectureChatMessagesPerDay: 20, maxPdfBytes: 15 * 1024 * 1024, maxPdfPages: 100, maxOcrPagesPerPdf: 30, adaptiveSessionsPerDay: 3 },
    pro: { aiGenerationsPerDay: 100, transcriptionsPerDay: 20, transcriptionMinutesPerMonth: 1_000, maxLectureMinutes: 90, lectureChatMessagesPerDay: 200, maxPdfBytes: 25 * 1024 * 1024, maxPdfPages: 200, maxOcrPagesPerPdf: 60, adaptiveSessionsPerDay: 20 },
  });
  assert.equal(utcUsageDate(Date.UTC(2026, 7, 23, 23, 59, 59)), "2026-08-23");
  assert.equal(utcUsageDate(Date.UTC(2026, 7, 24, 0, 0, 0)), "2026-08-24");
});

test("guest, free, and pro daily AI limits are enforced server-side", async () => {
  for (const [plan, limit] of [["guest", 3], ["free", 10], ["pro", 100]]) {
    const db = await createDatabase();
    const actor = plan === "guest" ? actorForGuest(`guest-${plan}-quota`) : actorForUser(`user-${plan}-quota`, plan);
    const base = Date.UTC(2026, 7, 23, 8);
    for (let index = 0; index < limit; index += 1) {
      await successfulAiGeneration(db, actor, `request_${plan}_${String(index).padStart(3, "0")}`, base + index * 61_000);
    }
    const summary = await getUsageSummary(db, actor, base + limit * 61_000);
    assert.equal(summary.used, limit);
    assert.equal(summary.remaining, 0);
    await assert.rejects(
      reserveGenerationRequest(db, actor, metadata(`request_${plan}_blocked`), base + limit * 61_000),
      (error) => error instanceof UsagePersistenceError && error.code === "usage_limit_reached" && error.status === 429,
    );
  }
});

test("failed requests release quota and retrying the same id consumes only once", async () => {
  const db = await createDatabase();
  const actor = actorForGuest("guest-retry-usage");
  const now = Date.UTC(2026, 7, 23, 9);
  const details = metadata("request_retry_same_id");
  const first = await reserveGenerationRequest(db, actor, details, now);
  await claimGenerationChunk(db, actor, details, now + 1);
  await failGenerationRequest(db, actor, details.generationRequestId, now + 2);
  assert.deepEqual(await getUsageSummary(db, actor, now + 3), {
    plan: "guest", planLabel: "Guest", used: 0, limit: 3, remaining: 3, reserved: 0,
    resetAt: "2026-08-24T00:00:00.000Z", nearLimit: false, limitReached: false,
    baseRemaining: 3, bonusCreditsAvailable: 0, bonusCreditsReserved: 0,
  });

  const retried = await reserveGenerationRequest(db, actor, details, now + 61_000);
  assert.equal(retried.id, first.id);
  await claimGenerationChunk(db, actor, details, now + 61_001);
  await recordGenerationChunk(db, first.id, 0, "ai", "test-model", now + 61_002);
  await completeGenerationRequest(db, actor, details.generationRequestId, now + 61_003);
  const duplicate = await completeGenerationRequest(db, actor, details.generationRequestId, now + 61_004);
  assert.equal(duplicate.duplicate, true);
  assert.equal((await getUsageSummary(db, actor, now + 61_005)).used, 1);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM usage_events").get().count, 1);
});

test("a large PDF uses multiple internal chunks but one user quota unit", async () => {
  const db = await createDatabase();
  const actor = actorForUser("large-pdf-user", "free");
  const now = Date.UTC(2026, 7, 23, 10);
  const base = metadata("request_large_pdf_chunks", { generationType: "quiz", sourceType: "ocr", chunkCount: 8, pageCount: 72 });
  const request = await reserveGenerationRequest(db, actor, { ...base, chunkIndex: 0 }, now);
  for (let index = 0; index < 8; index += 1) {
    const chunk = { ...base, chunkIndex: index };
    await reserveGenerationRequest(db, actor, chunk, now + index * 10);
    await claimGenerationChunk(db, actor, chunk, now + index * 10 + 1);
    await recordGenerationChunk(db, request.id, index, "ai", "test-model", now + index * 10 + 2);
  }
  await completeGenerationRequest(db, actor, base.generationRequestId, now + 100);
  const summary = await getUsageSummary(db, actor, now + 101);
  assert.equal(summary.used, 1);
  assert.equal(summary.remaining, 9);
  const event = db.sqlite.prepare("SELECT chunk_count, internal_ai_requests, page_count, source_type FROM usage_events").get();
  assert.deepEqual({ ...event }, { chunk_count: 8, internal_ai_requests: 8, page_count: 72, source_type: "ocr" });
});

test("multi-stage lecture chapter detection consumes one user generation", async () => {
  const db = await createDatabase();
  const actor = actorForUser("lecture-chapter-user", "free");
  const now = Date.UTC(2026, 7, 23, 10, 30);
  const base = metadata("request_lecture_chapters", { generationType: "lecture-chapters", sourceType: "lecture", chunkCount: 7 });
  const request = await reserveGenerationRequest(db, actor, { ...base, chunkIndex: 0 }, now);
  for (let index = 0; index < base.chunkCount; index += 1) {
    const chunk = { ...base, chunkIndex: index };
    await claimGenerationChunk(db, actor, chunk, now + index * 10 + 1);
    await recordGenerationChunk(db, request.id, index, "ai", "test-chapter-model", now + index * 10 + 2);
  }
  await completeGenerationRequest(db, actor, base.generationRequestId, now + 100);
  assert.equal((await getUsageSummary(db, actor, now + 101)).used, 1);
  assert.deepEqual({ ...db.sqlite.prepare("SELECT generation_type, chunk_count, internal_ai_requests FROM usage_events").get() }, { generation_type: "lecture-chapters", chunk_count: 7, internal_ai_requests: 7 });
});

test("fallback success is logged but does not consume AI quota", async () => {
  const db = await createDatabase();
  const actor = actorForGuest("guest-local-fallback");
  const now = Date.UTC(2026, 7, 23, 11);
  const details = metadata("request_smart_fallback");
  const request = await reserveGenerationRequest(db, actor, details, now);
  await claimGenerationChunk(db, actor, details, now + 1);
  await recordGenerationChunk(db, request.id, 0, "smart-fallback", null, now + 2);
  await completeGenerationRequest(db, actor, details.generationRequestId, now + 3);
  assert.equal((await getUsageSummary(db, actor, now + 4)).used, 0);
  assert.deepEqual({ ...db.sqlite.prepare("SELECT generation_source, counts_toward_quota FROM usage_events").get() }, { generation_source: "smart-fallback", counts_toward_quota: 0 });
});

test("chunk claims prevent duplicate concurrent work", async () => {
  const db = await createDatabase();
  const actor = actorForUser("concurrency-user", "free");
  const now = Date.UTC(2026, 7, 23, 12);
  const details = metadata("request_concurrency_lock");
  await reserveGenerationRequest(db, actor, details, now);
  await claimGenerationChunk(db, actor, details, now + 1);
  await assert.rejects(
    claimGenerationChunk(db, actor, details, now + 2),
    (error) => error instanceof UsagePersistenceError && error.code === "generation_in_progress" && error.status === 409,
  );
  const row = db.sqlite.prepare("SELECT status, active_chunk_index FROM generation_requests").get();
  assert.deepEqual({ ...row }, { status: "reserved", active_chunk_index: 0 });
});

test("atomic reservations never exceed the final remaining quota slot", async () => {
  const db = await createDatabase();
  const actor = actorForGuest("guest-final-slot-race");
  const now = Date.UTC(2026, 7, 23, 12, 30);
  await successfulAiGeneration(db, actor, "request_race_used_1", now - 122_000);
  await successfulAiGeneration(db, actor, "request_race_used_2", now - 61_000);
  const attempts = await Promise.allSettled([
    reserveGenerationRequest(db, actor, metadata("request_race_candidate_a"), now),
    reserveGenerationRequest(db, actor, metadata("request_race_candidate_b"), now),
  ]);
  assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(attempts.filter((result) => result.status === "rejected" && result.reason instanceof UsagePersistenceError && result.reason.code === "usage_limit_reached").length, 1);
  const summary = await getUsageSummary(db, actor, now + 1);
  assert.deepEqual({ used: summary.used, reserved: summary.reserved, remaining: summary.remaining }, { used: 2, reserved: 1, remaining: 0 });
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM generation_requests WHERE status = 'reserved'").get().count, 1);
});

test("burst rate limit blocks the sixth new generation in one minute", async () => {
  const db = await createDatabase();
  const actor = actorForUser("rate-limit-user", "pro");
  const now = Date.UTC(2026, 7, 23, 13);
  for (let index = 0; index < 5; index += 1) {
    const details = metadata(`request_rate_${index}`);
    await reserveGenerationRequest(db, actor, details, now + index);
    await failGenerationRequest(db, actor, details.generationRequestId, now + index + 1);
  }
  await assert.rejects(
    reserveGenerationRequest(db, actor, metadata("request_rate_blocked"), now + 10),
    (error) => error instanceof UsagePersistenceError && error.code === "generation_rate_limited" && error.status === 429,
  );
  assert.equal((await getUsageSummary(db, actor, now + 11)).reserved, 0);
});

test("subscription records are the plan source of truth", async () => {
  const db = await createDatabase();
  const now = Date.UTC(2026, 7, 23, 14);
  assert.equal(await resolveAuthenticatedPlan(db, "no-subscription", now), "free");
  const insert = db.sqlite.prepare(`INSERT INTO subscriptions (user_id, plan, status, current_period_end, created_at, updated_at) VALUES (?, 'pro', ?, ?, ?, ?)`);
  insert.run("active-pro", "active", null, now, now);
  insert.run("trial-pro", "trialing", null, now, now);
  insert.run("cancel-future", "canceled", now + 60_000, now, now);
  insert.run("cancel-past", "canceled", now - 1, now, now);
  insert.run("past-due", "past_due", now + 60_000, now, now);
  assert.equal(await resolveAuthenticatedPlan(db, "active-pro", now), "pro");
  assert.equal(await resolveAuthenticatedPlan(db, "trial-pro", now), "pro");
  assert.equal(await resolveAuthenticatedPlan(db, "cancel-future", now), "pro");
  assert.equal(await resolveAuthenticatedPlan(db, "cancel-past", now), "free");
  assert.equal(await resolveAuthenticatedPlan(db, "past-due", now), "free");
});

test("usage logs store safe metadata only and indexed lookups are used", async () => {
  const db = await createDatabase();
  const columns = db.sqlite.prepare("PRAGMA table_info(usage_events)").all().map((row) => row.name);
  assert.equal(columns.some((name) => /notes|prompt|content|question|answer|source_text/i.test(name)), false);
  const queryPlan = db.sqlite.prepare("EXPLAIN QUERY PLAN SELECT * FROM generation_requests WHERE actor_key = ? AND status = ? AND updated_at < ?").all("user:x", "reserved", Date.now());
  assert.match(queryPlan.map((row) => row.detail).join(" "), /generation_requests_actor_status_updated_idx/);
});
