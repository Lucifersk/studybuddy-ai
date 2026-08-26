import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { BillingPersistenceError, createCheckoutForUser, getBillingAccount, parseCheckoutInput, processStripeWebhookEvent, safeBillingReturnPath, syncStripeCheckoutForUser } from "../app/services/billingPersistence.ts";
import { createStripeCheckoutSession, verifyStripeWebhook } from "../app/services/billingProvider.ts";
import { getPublicPricing, getTrustedBillingConfig } from "../app/utils/pricingConfig.ts";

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
  for (const name of names) { const migration = await readFile(new URL(name, directory), "utf8"); for (const statement of migration.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) db.sqlite.exec(statement); }
  return db;
}

const ENV = {
  BILLING_PROVIDER: "stripe",
  BUDDY_BILLING_CURRENCY: "INR",
  BUDDY_PRO_MONTHLY_AMOUNT_MINOR: "49900",
  BUDDY_PRO_YEARLY_AMOUNT_MINOR: "499900",
  STRIPE_MONTHLY_PRICE_ID: "price_monthlyTrusted123",
  STRIPE_YEARLY_PRICE_ID: "price_yearlyTrusted123",
  STRIPE_SECRET_KEY: "sk_test_trusted123",
  STRIPE_WEBHOOK_SECRET: "whsec_trusted123",
};
const CONFIG = getTrustedBillingConfig(ENV);
const USER = { userId: "billing-user-1", email: "learner@example.com", displayName: "Learner", fullName: "Learner" };
const NOW = Date.UTC(2026, 7, 26, 10);

test("pricing is centralized, exact, and annual savings are mathematical", () => {
  const pricing = getPublicPricing(ENV);
  assert.equal(pricing.configured, true);
  assert.equal(pricing.monthly.formatted, "₹499");
  assert.equal(pricing.yearly.formatted, "₹4,999");
  assert.equal(pricing.yearlySavingsPercent, 17);
  assert.equal(getPublicPricing({}).configured, false);
});

test("checkout input accepts only interval and safe context, never client prices", () => {
  assert.deepEqual(parseCheckoutInput({ billingInterval: "yearly", clientRequestId: "checkout-safe-1", source: "tutor_limit", returnTo: "/lecture/one?tab=tutor" }), { billingInterval: "yearly", clientRequestId: "checkout-safe-1", source: "tutor_limit", returnTo: "/lecture/one?tab=tutor" });
  assert.throws(() => parseCheckoutInput({ billingInterval: "monthly", clientRequestId: "checkout-safe-2", priceId: "price_cheaper" }), /safe return context/);
  assert.throws(() => parseCheckoutInput({ billingInterval: "weekly", clientRequestId: "checkout-safe-3" }), /monthly or yearly/);
  assert.equal(safeBillingReturnPath("https://evil.example/steal"), "/dashboard");
  assert.equal(safeBillingReturnPath("/api/billing/webhook"), "/dashboard");
});

test("checkout creation is authenticated-account scoped and idempotent", async () => {
  const db = await database(); let calls = 0;
  const input = parseCheckoutInput({ billingInterval: "monthly", clientRequestId: "checkout-idempotent-1", source: "pricing_page", returnTo: "/dashboard" });
  const createProviderSession = async () => { calls += 1; return { id: "cs_test_idempotent1", url: "https://checkout.stripe.com/test/session" }; };
  const first = await createCheckoutForUser({ db, user: USER, input, config: CONFIG, origin: "https://buddy.example", createProviderSession });
  const retry = await createCheckoutForUser({ db, user: USER, input, config: CONFIG, origin: "https://buddy.example", createProviderSession });
  assert.equal(first.url, retry.url); assert.equal(retry.duplicate, true); assert.equal(calls, 1);
  db.sqlite.prepare("INSERT INTO subscriptions (user_id,plan,status,created_at,updated_at) VALUES (?,'pro','active',?,?)").run("existing-pro", NOW, NOW);
  await assert.rejects(createCheckoutForUser({ db, user: { ...USER, userId: "existing-pro" }, input: parseCheckoutInput({ billingInterval: "monthly", clientRequestId: "checkout-existing-pro", source: "pricing_page" }), config: CONFIG, origin: "https://buddy.example", createProviderSession }), (error) => error instanceof BillingPersistenceError && error.code === "already_pro");
});

test("checkout creation has a server-side rate limit separate from AI quotas", async () => {
  const db = await database(); let calls = 0;
  const createProviderSession = async () => ({ id: `cs_test_rate${++calls}`, url: `https://checkout.stripe.com/test/rate-${calls}` });
  for (let index = 0; index < 6; index += 1) {
    await createCheckoutForUser({ db, user: USER, input: parseCheckoutInput({ billingInterval: "monthly", clientRequestId: `checkout-rate-${index}`, source: "pricing_page" }), config: CONFIG, origin: "https://buddy.example", createProviderSession });
  }
  await assert.rejects(createCheckoutForUser({ db, user: USER, input: parseCheckoutInput({ billingInterval: "monthly", clientRequestId: "checkout-rate-blocked", source: "pricing_page" }), config: CONFIG, origin: "https://buddy.example", createProviderSession }), (error) => error instanceof BillingPersistenceError && error.code === "checkout_rate_limited" && error.status === 429);
  assert.equal(calls, 6);
});

test("Stripe Checkout uses only the server-owned recurring price and verifies display parity", async () => {
  const requests = [];
  const fetcher = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (String(url).includes("/prices/")) return Response.json({ id: CONFIG.monthly.priceId, active: true, currency: "inr", unit_amount: 49900, type: "recurring", recurring: { interval: "month" } });
    return Response.json({ id: "cs_test_trustedprice", url: "https://checkout.stripe.com/trusted" });
  };
  await createStripeCheckoutSession({ config: CONFIG, interval: "monthly", user: USER, customerId: null, successUrl: "https://buddy.example/billing/success", cancelUrl: "https://buddy.example/pricing", source: "pricing_page", idempotencyKey: "checkout:test", fetcher });
  const form = requests[1].init.body;
  assert.equal(form.get("line_items[0][price]"), CONFIG.monthly.priceId);
  assert.equal(form.has("amount"), false);
  assert.equal(form.get("client_reference_id"), USER.userId);
});

test("webhook signatures require the raw signed body and reject replay-age or tampering", async () => {
  const raw = JSON.stringify({ id: "evt_signature123", type: "customer.subscription.updated", data: { object: {} } });
  const timestamp = 2_000_000_000; const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(CONFIG.webhookSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${raw}`));
  const signature = [...new Uint8Array(signed)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  assert.equal((await verifyStripeWebhook(raw, `t=${timestamp},v1=${signature}`, CONFIG.webhookSecret, timestamp)).id, "evt_signature123");
  await assert.rejects(verifyStripeWebhook(`${raw} `, `t=${timestamp},v1=${signature}`, CONFIG.webhookSecret, timestamp), /Invalid Stripe webhook signature/);
  await assert.rejects(verifyStripeWebhook(raw, `t=${timestamp},v1=${signature}`, CONFIG.webhookSecret, timestamp + 301), /expired/);
});

function subscription(id, status, end, priceId = CONFIG.monthly.priceId) {
  return { id, customer: `cus_${id}`, status, cancel_at_period_end: status === "canceled", current_period_start: Math.floor(NOW / 1000), current_period_end: Math.floor(end / 1000), metadata: { user_id: USER.userId, product: "buddy_ai_pro" }, items: { data: [{ price: { id: priceId } }] } };
}

test("valid Stripe events activate Pro, duplicate delivery is harmless, and expiry returns Free without data deletion", async () => {
  const db = await database();
  db.sqlite.prepare("INSERT INTO study_sets (id,user_id,client_save_key,title,source_type,source_text,source_file_name,source_page_count,source_word_count,extraction_method,pdf_study_mode,selected_page_start,selected_page_end,studied_word_count,generation_settings_json,created_at,updated_at) VALUES ('owned-set',?,'save-key','Keep me','manual','private notes',NULL,NULL,2,NULL,NULL,NULL,NULL,2,NULL,?,?)").run(USER.userId, NOW, NOW);
  const activeEvent = { id: "evt_active123", type: "customer.subscription.updated", data: { object: subscription("sub_active123", "active", NOW + 86_400_000) } };
  assert.equal((await processStripeWebhookEvent(db, activeEvent, CONFIG, fetch, NOW)).plan, "pro");
  assert.equal((await getBillingAccount(db, USER.userId, NOW)).plan, "pro");
  assert.equal((await processStripeWebhookEvent(db, activeEvent, CONFIG, fetch, NOW + 1)).duplicate, true);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM billing_webhook_events").get().count, 1);
  await processStripeWebhookEvent(db, { id: "evt_expired123", type: "customer.subscription.deleted", data: { object: subscription("sub_active123", "canceled", NOW - 1) } }, CONFIG, fetch, NOW);
  assert.equal((await getBillingAccount(db, USER.userId, NOW)).plan, "free");
  assert.equal(db.sqlite.prepare("SELECT title FROM study_sets WHERE id='owned-set'").get().title, "Keep me");
});

test("older Stripe events cannot restore Pro or reassign an existing subscription", async () => {
  const db = await database();
  const active = subscription("sub_ordered123", "active", NOW + 86_400_000);
  await processStripeWebhookEvent(db, { id: "evt_order_active", type: "customer.subscription.updated", created: 1_800_000_000, data: { object: active } }, CONFIG, fetch, NOW);
  const canceled = subscription("sub_ordered123", "canceled", NOW - 1);
  const latest = await processStripeWebhookEvent(db, { id: "evt_order_deleted", type: "customer.subscription.deleted", created: 1_800_000_200, data: { object: canceled } }, CONFIG, fetch, NOW + 1);
  assert.equal(latest.plan, "free");

  const spoofedOlder = { ...active, metadata: { ...active.metadata, user_id: "different-user" } };
  const stale = await processStripeWebhookEvent(db, { id: "evt_order_stale", type: "customer.subscription.updated", created: 1_800_000_100, data: { object: spoofedOlder } }, CONFIG, fetch, NOW + 2);
  assert.equal(stale.stale, true);
  assert.equal((await getBillingAccount(db, USER.userId, NOW + 2)).plan, "free");
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM subscriptions WHERE user_id='different-user'").get().count, 0);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM product_events WHERE event_name='subscription_activated'").get().count, 1);
});

test("scheduled cancellation keeps Pro until period end and unknown prices never grant access", async () => {
  const db = await database();
  await processStripeWebhookEvent(db, { id: "evt_cancel123", type: "customer.subscription.updated", data: { object: subscription("sub_cancel123", "canceled", NOW + 86_400_000) } }, CONFIG, fetch, NOW);
  const account = await getBillingAccount(db, USER.userId, NOW);
  assert.equal(account.plan, "pro"); assert.equal(account.cancelAtPeriodEnd, true);
  await assert.rejects(processStripeWebhookEvent(db, { id: "evt_unknown123", type: "customer.subscription.updated", data: { object: subscription("sub_unknown123", "active", NOW + 86_400_000, "price_notBuddy") } }, CONFIG, fetch, NOW), (error) => error instanceof BillingPersistenceError && error.code === "unknown_subscription_price");
});

test("a fake success URL or another user's checkout session cannot activate Pro", async () => {
  const db = await database(); let providerCalls = 0;
  await assert.rejects(syncStripeCheckoutForUser(db, USER.userId, "cs_test_fake123", CONFIG, async () => { providerCalls += 1; return Response.json({}); }, NOW), (error) => error instanceof BillingPersistenceError && error.code === "checkout_not_found");
  assert.equal(providerCalls, 0); assert.equal((await getBillingAccount(db, USER.userId, NOW)).plan, "free");
});
