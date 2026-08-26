import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { PRODUCT_ANALYTICS_EVENTS } from "../app/services/productAnalyticsTypes.ts";
import { parseAnalyticsEventInput, sanitizeAnalyticsProperties } from "../app/services/productAnalyticsSchema.ts";
import { ingestClientEvent, linkGuestToUser, trackServerEvent } from "../app/services/productAnalyticsPersistence.ts";
import { actorForGuest, actorForUser } from "../app/services/usagePersistence.ts";

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(column) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return column && row ? row[column] ?? null : row; }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  async run() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
}
class LocalD1 {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys=ON"); }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); }
}
async function database() {
  const db = new LocalD1(); const directory = new URL("../drizzle/", import.meta.url);
  for (const name of (await readdir(directory)).filter((value) => /^\d{4}_.+\.sql$/.test(value)).sort()) {
    const migration = await readFile(new URL(name, directory), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(statement);
  }
  return db;
}

test("canonical taxonomy is unique lowercase snake_case", () => {
  assert.equal(new Set(PRODUCT_ANALYTICS_EVENTS).size, PRODUCT_ANALYTICS_EVENTS.length);
  for (const name of PRODUCT_ANALYTICS_EVENTS) assert.match(name, /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
  for (const required of ["first_value_reached", "meaningful_study_return", "subscription_activated", "referral_qualified", "reminder_opened"]) assert.ok(PRODUCT_ANALYTICS_EVENTS.includes(required));
});

test("runtime parser rejects trusted outcomes and unsafe event envelopes", () => {
  const now = Date.now();
  assert.deepEqual(parseAnalyticsEventInput({ eventName: "page_viewed", properties: { pageName: "dashboard" }, eventId: "event_123456", occurredAt: now }, now).properties, { pageName: "dashboard" });
  assert.throws(() => parseAnalyticsEventInput({ eventName: "generation_completed", properties: {}, eventId: "event_123456", occurredAt: now }, now), /invalid/);
  assert.throws(() => parseAnalyticsEventInput({ eventName: "page_viewed", properties: {}, eventId: "event_123456", occurredAt: now, transcript: "private" }, now), /safe event metadata/);
});

test("property allowlist removes private content, URLs, filenames, and unknown strings", () => {
  const safe = sanitizeAnalyticsProperties("generation_started", { sourceType: "pdf", generationType: "quiz", plan: "free", notes: "secret notes", transcript: "secret transcript", filename: "private.pdf", url: "https://private.test/a", question: "private question", errorCategory: "timeout", variant: "safe_variant", experimentId: "exp_1" });
  assert.deepEqual(safe, { sourceType: "pdf", generationType: "quiz", plan: "free", errorCategory: "timeout" });
  assert.doesNotMatch(JSON.stringify(safe), /secret|private|\.pdf|https:/);
});

test("trusted server plan wins, first value is deduplicated, and retention return is derived", async () => {
  const db = await database(); const actor = actorForUser("analytics-user", "pro"); const first = Date.UTC(2026, 7, 1, 10);
  await trackServerEvent(db, actor, "generation_completed", { plan: "free", sourceType: "manual_notes", generationType: "flashcards", success: true }, { dedupeKey: "generation:a:completed", occurredAt: first });
  await trackServerEvent(db, actor, "generation_completed", { sourceType: "manual_notes", generationType: "flashcards", success: true }, { dedupeKey: "generation:a:completed", occurredAt: first + 1 });
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM analytics_events WHERE event_name='first_value_reached'").get().count, 1);
  assert.equal(db.sqlite.prepare("SELECT plan FROM analytics_events WHERE event_name='generation_completed'").get().plan, "pro");
  const json = db.sqlite.prepare("SELECT properties_json FROM analytics_events WHERE event_name='generation_completed'").get().properties_json;
  assert.equal(JSON.parse(json).plan, "pro");
  await trackServerEvent(db, actor, "quiz_completed", { studyType: "quiz", questionCountBucket: "6_10", scoreBucket: "75_89" }, { dedupeKey: "quiz:b:completed", occurredAt: first + 86_400_000 });
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM analytics_events WHERE event_name='meaningful_study_return'").get().count, 1);
});

test("guest events merge to an authenticated identity without rewriting history", async () => {
  const db = await database(); const guestId = "123e4567-e89b-12d3-a456-426614174000"; const guest = actorForGuest(guestId); const now = Date.now();
  await ingestClientEvent(db, guest, { eventName: "landing_viewed", properties: {}, eventId: "guest_event_123", occurredAt: now });
  const user = actorForUser("merged-user", "free");
  assert.deepEqual(await linkGuestToUser(db, user, guestId, now + 1), { linked: true });
  assert.deepEqual(await linkGuestToUser(db, user, guestId, now + 2), { linked: false });
  assert.equal(db.sqlite.prepare("SELECT user_id FROM analytics_identity_links WHERE guest_id=?").get(guestId).user_id, "merged-user");
  assert.equal(db.sqlite.prepare("SELECT guest_id FROM analytics_events WHERE event_name='landing_viewed'").get().guest_id, guestId);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM analytics_events WHERE event_name='signup_completed'").get().count, 1);
});

test("analytics provider failures never block the product operation", async () => {
  const broken = { prepare() { throw new Error("analytics store unavailable"); }, async batch() { throw new Error("analytics store unavailable"); } };
  assert.deepEqual(await trackServerEvent(broken, actorForGuest("safe-failure"), "generation_completed", {}, { dedupeKey: "safe-failure" }), { recorded: false });
});

test("documentation defines north star, exact-day retention, privacy, and environment isolation", async () => {
  const [docs, migration, route] = await Promise.all([readFile(new URL("../docs/product-analytics.md", import.meta.url), "utf8"), readFile(new URL("../drizzle/0021_outstanding_cerebro.sql", import.meta.url), "utf8"), readFile(new URL("../app/api/analytics/events/route.ts", import.meta.url), "utf8")]);
  for (const phrase of ["Weekly Active Students Completing Meaningful Study", "D1, D7, and D30", "Do Not Track", "guest-to-account", "Product conversion", "BUDDY_ANALYTICS_ENV"]) assert.match(docs, new RegExp(phrase, "i"));
  assert.match(migration, /analytics_events_dedupe_unique/); assert.match(migration, /analytics_identity_links/); assert.match(migration, /PRAGMA optimize/);
  assert.match(route, /parseAnalyticsEventInput/); assert.match(route, /linkGuestToUser/);
});
