import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { attachReferralFromRequest, ensureReferralProfile, getReferralSummary, parseReferralCookie, qualifyReferralAfterFirstValue } from "../app/services/referralPersistence.ts";
import { UsagePersistenceError, actorForUser, claimGenerationChunk, completeGenerationRequest, failGenerationRequest, getUsageSummary, recordGenerationChunk, reserveGenerationRequest } from "../app/services/usagePersistence.ts";

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(columnName) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return columnName && row ? row[columnName] ?? null : row; }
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
  for (const name of (await readdir(directory)).filter((value) => /^\d{4}_.+\.sql$/.test(value)).sort()) {
    const migration = await readFile(new URL(name, directory), "utf8");
    for (const sql of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(sql);
  }
  return db;
}
const user = (id) => ({ userId: id, email: `${id}@example.com`, displayName: id, fullName: null });
const requestWithReferral = (code, now) => new Request("https://buddy.example/api/referrals", { headers: { cookie: `buddy_referral=${code}.${now}` } });
const metadata = (id) => ({ generationRequestId: id, generationType: "flashcards", sourceType: "manual", chunkCount: 1, chunkIndex: 0, pageCount: null });

test("referral codes are stable, opaque and unique", async () => {
  const db = await database(); const now = Date.UTC(2026, 7, 26);
  const first = await ensureReferralProfile(db, user("inviter-a"), now);
  const duplicate = await ensureReferralProfile(db, user("inviter-a"), now + 1);
  const second = await ensureReferralProfile(db, user("inviter-b"), now + 2);
  assert.equal(first.referral_code, duplicate.referral_code);
  assert.match(first.referral_code, /^[A-HJ-NP-Z2-9]{10}$/);
  assert.notEqual(first.referral_code, second.referral_code);
});

test("first-touch attribution expires after 30 days and rejects self, same identity, existing accounts and replacement", async () => {
  const db = await database(); const now = Date.UTC(2026, 7, 26);
  const inviter = user("inviter"); const profile = await ensureReferralProfile(db, inviter, now);
  assert.equal(parseReferralCookie(requestWithReferral(profile.referral_code, now - 31 * 86_400_000), now), null);
  assert.equal((await attachReferralFromRequest(db, inviter, requestWithReferral(profile.referral_code, now), now)).attached, false);
  assert.equal((await attachReferralFromRequest(db, { ...user("same-email"), email: inviter.email }, requestWithReferral(profile.referral_code, now), now)).attached, false);
  db.sqlite.prepare("INSERT INTO study_sets (id,user_id,client_save_key,title,source_type,source_text,source_word_count,studied_word_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run("set-existing","existing","key-existing","Existing","manual","notes",1,1,now,now);
  assert.equal((await attachReferralFromRequest(db, user("existing"), requestWithReferral(profile.referral_code, now), now)).attached, false);
  const newcomer = user("newcomer"); assert.equal((await attachReferralFromRequest(db, newcomer, requestWithReferral(profile.referral_code, now), now)).attached, true);
  const other = await ensureReferralProfile(db, user("other-inviter"), now);
  assert.equal((await attachReferralFromRequest(db, newcomer, requestWithReferral(other.referral_code, now + 1), now + 1)).attached, false);
  assert.equal(db.sqlite.prepare("SELECT referrer_user_id FROM referrals WHERE referred_user_id='newcomer'").get().referrer_user_id, inviter.userId);
});

test("qualification and rewards are atomic, idempotent, private and capped per UTC month", async () => {
  const db = await database(); const now = Date.UTC(2026, 7, 26); const inviter = user("cap-inviter");
  const profile = await ensureReferralProfile(db, inviter, now);
  for (let index = 0; index < 11; index += 1) {
    const referred = user(`referred-${index}`);
    assert.equal((await attachReferralFromRequest(db, referred, requestWithReferral(profile.referral_code, now + index), now + index)).attached, true);
    const [first, second] = await Promise.all([qualifyReferralAfterFirstValue(db, referred.userId, now + 100 + index), qualifyReferralAfterFirstValue(db, referred.userId, now + 100 + index)]);
    assert.equal(first.qualified || second.qualified, true);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM usage_credit_ledger WHERE user_id=? AND reward_role='referred'").get(referred.userId).count, 1);
  }
  const summary = await getReferralSummary(db, inviter, now + 500);
  assert.equal(summary.friendsJoined, 11); assert.equal(summary.qualifiedFriends, 11); assert.equal(summary.rewardsEarned, 50); assert.equal(summary.monthlyRewards, 10); assert.equal(summary.bonusCreditsAvailable, 50);
  assert.equal(Object.hasOwn(summary.recent[0], "email"), false);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM usage_credit_ledger WHERE user_id='cap-inviter'").get().count, 10);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM in_app_notifications WHERE user_id='cap-inviter'").get().count, 10);
});

test("daily allowance is consumed before referral bonus and bonus fallback is reservation-safe", async () => {
  const db = await database(); const now = Date.UTC(2026, 7, 26, 12); const referred = user("bonus-user"); const inviter = user("bonus-inviter");
  const profile = await ensureReferralProfile(db, inviter, now); await attachReferralFromRequest(db, referred, requestWithReferral(profile.referral_code, now), now); await qualifyReferralAfterFirstValue(db, referred.userId, now + 1);
  const actor = actorForUser(referred.userId, "free"); const usageDate = new Date(now).toISOString().slice(0, 10);
  const baseDetails = metadata("referral_base_first"); const baseReservation = await reserveGenerationRequest(db, actor, baseDetails, now + 1); assert.equal(baseReservation.bonus_credit_reserved, 0); await failGenerationRequest(db, actor, baseDetails.generationRequestId, now + 2);
  db.sqlite.prepare("UPDATE usage_daily_counters SET used_count=10,reserved_count=0 WHERE actor_key=? AND usage_date=?").run(actor.actorKey, usageDate);
  await assert.rejects(reserveGenerationRequest(db, actor, metadata("adaptive_no_bonus"), now + 2, { allowBonusCredits: false }), (error) => error instanceof UsagePersistenceError && error.code === "usage_limit_reached");
  const details = metadata("referral_bonus_request"); const reserved = await reserveGenerationRequest(db, actor, details, now + 2);
  assert.equal(reserved.bonus_credit_reserved, 1); assert.equal((await getUsageSummary(db, actor, now + 3)).bonusCreditsAvailable, 4);
  await claimGenerationChunk(db, actor, details, now + 4); await recordGenerationChunk(db, reserved.id, 0, "ai", "test", now + 5); await completeGenerationRequest(db, actor, details.generationRequestId, now + 6);
  const summary = await getUsageSummary(db, actor, now + 7); assert.equal(summary.used, 10); assert.equal(summary.bonusCreditsAvailable, 4); assert.equal(summary.remaining, 4);
  assert.equal(db.sqlite.prepare("SELECT remaining_amount,reserved_amount FROM usage_credit_ledger WHERE user_id='bonus-user'").get().remaining_amount, 4);
});

test("referral pages, routes and schema keep authority server-side", async () => {
  const [route, visit, schema, invite, migration] = await Promise.all([
    readFile(new URL("../app/api/referrals/route.ts", import.meta.url), "utf8"), readFile(new URL("../app/api/referrals/visit/route.ts", import.meta.url), "utf8"), readFile(new URL("../db/schema.ts", import.meta.url), "utf8"), readFile(new URL("../app/components/InviteApp.tsx", import.meta.url), "utf8"), readFile(new URL("../drizzle/0020_stale_prima.sql", import.meta.url), "utf8"),
  ]);
  assert.match(route, /authenticatedPersistenceContext/); assert.match(visit, /HttpOnly/); assert.match(schema, /usageCreditLedger/); assert.match(schema, /referralMonthlyRewards/); assert.match(invite, /navigator\.share/); assert.match(invite, /privacy/i); assert.match(migration, /usage_credit_ledger_non_negative/); assert.match(migration, /PRAGMA optimize/);
});
