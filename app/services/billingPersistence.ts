import type { ChatGPTUser } from "../chatgpt-auth.ts";
import type { BillingInterval, TrustedBillingConfig } from "../utils/pricingConfig.ts";
import { BillingProviderError, retrieveStripeCheckoutSession, retrieveStripeSubscription, stripeSubscriptionIds, stripeSubscriptionPeriod, type StripeCheckoutSession, type StripeSubscription } from "./billingProvider.ts";
import type { D1DatabaseLike } from "./studyPersistence.ts";

export type UpgradeSource = "pricing_page" | "account_page" | "generation_limit" | "tutor_limit" | "transcription_limit" | "lecture_limit" | "pdf_limit" | "adaptive_limit" | "dashboard";
export type BillingStatus = "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "expired";

type CheckoutRow = {
  id: string;
  status: "creating" | "open" | "completed" | "expired";
  provider_session_id: string | null;
  checkout_url: string | null;
  billing_interval: BillingInterval;
  source: UpgradeSource;
  return_path: string;
};

type SubscriptionRow = {
  user_id: string;
  plan: "free" | "pro";
  status: BillingStatus;
  provider: string | null;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  price_id: string | null;
  billing_interval: BillingInterval | null;
  cancel_at_period_end: number;
  current_period_start: number | null;
  current_period_end: number | null;
  provider_state_updated_at: number;
};

const REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;
const PROVIDER_ID = /^[A-Za-z0-9_:-]{1,255}$/;
export const CHECKOUT_RATE_LIMIT = { requests: 6, windowMs: 10 * 60_000 } as const;
const UPGRADE_SOURCES = new Set<UpgradeSource>(["pricing_page", "account_page", "generation_limit", "tutor_limit", "transcription_limit", "lecture_limit", "pdf_limit", "adaptive_limit", "dashboard"]);

async function safeBillingAnalytics(db: D1DatabaseLike, userId: string, eventName: "subscription_activated" | "subscription_canceled" | "subscription_expired", plan: "free" | "pro", dedupeKey: string, now: number) {
  try {
    const [{ trackServerEvent }, { actorForUser }] = await Promise.all([import("./productAnalyticsPersistence.ts"), import("./usagePersistence.ts")]);
    await trackServerEvent(db, actorForUser(userId, plan), eventName, { success: true, eventContext: "checkout_return" }, { dedupeKey, occurredAt: now });
  } catch { /* Subscription state never depends on analytics. */ }
}

export class BillingPersistenceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function changes(result: unknown) {
  return Number((result as { meta?: { changes?: number } })?.meta?.changes ?? 0);
}

export function safeBillingReturnPath(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/dashboard";
  try {
    const url = new URL(value, "https://app.local");
    if (url.origin !== "https://app.local" || url.pathname.startsWith("/api/") || ["/signin-with-chatgpt", "/signout-with-chatgpt", "/callback"].includes(url.pathname)) return "/dashboard";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return "/dashboard"; }
}

export function parseCheckoutInput(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BillingPersistenceError("Checkout request is invalid.", "invalid_checkout_request");
  const input = raw as Record<string, unknown>;
  const allowed = new Set(["billingInterval", "clientRequestId", "source", "returnTo"]);
  if (Object.keys(input).some((key) => !allowed.has(key))) throw new BillingPersistenceError("Checkout accepts billing interval and safe return context only.", "invalid_checkout_request");
  if (input.billingInterval !== "monthly" && input.billingInterval !== "yearly") throw new BillingPersistenceError("Choose monthly or yearly billing.", "invalid_billing_interval");
  if (typeof input.clientRequestId !== "string" || !REQUEST_ID.test(input.clientRequestId)) throw new BillingPersistenceError("Checkout request ID is invalid.", "invalid_checkout_request");
  const source = typeof input.source === "string" && UPGRADE_SOURCES.has(input.source as UpgradeSource) ? input.source as UpgradeSource : "pricing_page";
  return { billingInterval: input.billingInterval as BillingInterval, clientRequestId: input.clientRequestId, source, returnTo: safeBillingReturnPath(input.returnTo) };
}

async function subscriptionRow(db: D1DatabaseLike, userId: string) {
  return db.prepare(`SELECT user_id,plan,status,provider,provider_customer_id,provider_subscription_id,price_id,billing_interval,cancel_at_period_end,current_period_start,current_period_end,provider_state_updated_at FROM subscriptions WHERE user_id=?`).bind(userId).first<SubscriptionRow>();
}

export async function getBillingAccount(db: D1DatabaseLike, userId: string, now = Date.now()) {
  const row = await subscriptionRow(db, userId);
  const proAccess = Boolean(row?.plan === "pro" && (row.status === "active" || row.status === "trialing" || (row.status === "canceled" && row.current_period_end !== null && row.current_period_end > now)));
  return {
    plan: proAccess ? "pro" as const : "free" as const,
    status: row?.status || "active",
    billingInterval: row?.billing_interval || null,
    cancelAtPeriodEnd: Boolean(row?.cancel_at_period_end),
    currentPeriodEnd: row?.current_period_end ? new Date(row.current_period_end).toISOString() : null,
    canManage: Boolean(row?.provider === "stripe" && row.provider_customer_id),
  };
}

export async function reserveCheckoutRequest(db: D1DatabaseLike, userId: string, input: ReturnType<typeof parseCheckoutInput>, now = Date.now()) {
  const existing = await db.prepare(`SELECT id,status,provider_session_id,checkout_url,billing_interval,source,return_path FROM billing_checkout_requests WHERE user_id=? AND client_request_id=?`).bind(userId, input.clientRequestId).first<CheckoutRow>();
  if (existing?.status === "open" && existing.checkout_url) return { ...existing, duplicate: true };
  if (existing?.status === "creating") throw new BillingPersistenceError("Secure checkout is already being prepared.", "checkout_in_progress", 409);
  await enforceCheckoutRateLimit(db, userId, now);
  const id = existing?.id || crypto.randomUUID();
  const result = existing
    ? await db.prepare(`UPDATE billing_checkout_requests SET billing_interval=?,source=?,return_path=?,status='creating',provider_session_id=NULL,checkout_url=NULL,updated_at=? WHERE id=? AND status='expired'`).bind(input.billingInterval, input.source, input.returnTo, now, id).run()
    : await db.prepare(`INSERT OR IGNORE INTO billing_checkout_requests (id,user_id,client_request_id,provider,provider_session_id,billing_interval,source,return_path,status,checkout_url,created_at,updated_at) VALUES (?,?,?,'stripe',NULL,?,?,?,'creating',NULL,?,?)`).bind(id, userId, input.clientRequestId, input.billingInterval, input.source, input.returnTo, now, now).run();
  if (changes(result) !== 1) {
    const concurrent = await db.prepare(`SELECT id,status,provider_session_id,checkout_url,billing_interval,source,return_path FROM billing_checkout_requests WHERE user_id=? AND client_request_id=?`).bind(userId, input.clientRequestId).first<CheckoutRow>();
    if (concurrent?.status === "open" && concurrent.checkout_url) return { ...concurrent, duplicate: true };
    throw new BillingPersistenceError("Secure checkout is already being prepared.", "checkout_in_progress", 409);
  }
  return { id, status: "creating" as const, provider_session_id: null, checkout_url: null, billing_interval: input.billingInterval, source: input.source, return_path: input.returnTo, duplicate: false };
}

async function enforceCheckoutRateLimit(db: D1DatabaseLike, userId: string, now: number) {
  const windowStart = Math.floor(now / CHECKOUT_RATE_LIMIT.windowMs) * CHECKOUT_RATE_LIMIT.windowMs;
  const guardId = `checkout-rate:${crypto.randomUUID()}`;
  await db.batch([
    db.prepare(`INSERT INTO billing_checkout_rate_windows (id,user_id,window_start,request_count,updated_at) VALUES (?,?,?,1,?)
      ON CONFLICT(user_id,window_start) DO UPDATE SET request_count=request_count+1,updated_at=excluded.updated_at
      WHERE request_count < ?`).bind(crypto.randomUUID(), userId, windowStart, now, CHECKOUT_RATE_LIMIT.requests),
    db.prepare("INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed) VALUES (?,CASE WHEN changes()=1 THEN 1 ELSE NULL END,NULL)").bind(guardId),
  ]);
  const allowed = await db.prepare("SELECT rate_allowed FROM usage_atomic_guards WHERE id=?").bind(guardId).first<number>("rate_allowed");
  await db.prepare("DELETE FROM usage_atomic_guards WHERE id=?").bind(guardId).run();
  if (allowed !== 1) throw new BillingPersistenceError("Too many checkout attempts. Please wait a few minutes and try again.", "checkout_rate_limited", 429);
}

export async function finishCheckoutRequest(db: D1DatabaseLike, userId: string, clientRequestId: string, providerSessionId: string, checkoutUrl: string, now = Date.now()) {
  await db.prepare(`UPDATE billing_checkout_requests SET provider_session_id=?,checkout_url=?,status='open',updated_at=? WHERE user_id=? AND client_request_id=? AND status='creating'`).bind(providerSessionId, checkoutUrl, now, userId, clientRequestId).run();
  return { providerSessionId, checkoutUrl };
}

export async function failCheckoutRequest(db: D1DatabaseLike, userId: string, clientRequestId: string, now = Date.now()) {
  await db.prepare(`UPDATE billing_checkout_requests SET status='expired',updated_at=? WHERE user_id=? AND client_request_id=? AND status='creating'`).bind(now, userId, clientRequestId).run();
}

export async function stripeCustomerForUser(db: D1DatabaseLike, userId: string) {
  return (await subscriptionRow(db, userId))?.provider_customer_id || null;
}

function billingStatus(status: string): BillingStatus {
  if (status === "active" || status === "trialing" || status === "past_due" || status === "canceled" || status === "incomplete") return status;
  return "expired";
}

function intervalForPrice(config: TrustedBillingConfig, priceId: string | null): BillingInterval | null {
  if (priceId === config.monthly.priceId) return "monthly";
  if (priceId === config.yearly.priceId) return "yearly";
  return null;
}

async function resolveWebhookUser(db: D1DatabaseLike, subscription: StripeSubscription, suppliedUserId: string | null) {
  const ids = stripeSubscriptionIds(subscription);
  const row = ids.subscriptionId
    ? await db.prepare("SELECT user_id FROM subscriptions WHERE provider='stripe' AND provider_subscription_id=?").bind(ids.subscriptionId).first<{ user_id: string }>()
    : null;
  if (row?.user_id) return row.user_id;
  if (ids.customerId) {
    const customer = await db.prepare("SELECT user_id FROM subscriptions WHERE provider='stripe' AND provider_customer_id=?").bind(ids.customerId).first<{ user_id: string }>();
    if (customer?.user_id) return customer.user_id;
  }
  if (suppliedUserId && PROVIDER_ID.test(suppliedUserId)) return suppliedUserId;
  return null;
}

function subscriptionStatement(db: D1DatabaseLike, userId: string, subscription: StripeSubscription, config: TrustedBillingConfig, now: number, providerStateUpdatedAt = now) {
  const ids = stripeSubscriptionIds(subscription);
  const period = stripeSubscriptionPeriod(subscription);
  const interval = intervalForPrice(config, period.priceId);
  if (!ids.customerId || !ids.subscriptionId || !interval) return null;
  const status = billingStatus(subscription.status);
  const end = period.end ? period.end * 1000 : null;
  const plan: "free" | "pro" = status === "active" || status === "trialing" || (status === "canceled" && end !== null && end > now) ? "pro" : "free";
  return {
    plan,
    status,
    interval,
    statement: db.prepare(`
      INSERT INTO subscriptions (user_id,plan,status,provider,provider_customer_id,provider_subscription_id,price_id,billing_interval,cancel_at_period_end,current_period_start,current_period_end,provider_state_updated_at,created_at,updated_at)
      VALUES (?,?,?,'stripe',?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,status=excluded.status,provider='stripe',provider_customer_id=excluded.provider_customer_id,provider_subscription_id=excluded.provider_subscription_id,price_id=excluded.price_id,billing_interval=excluded.billing_interval,cancel_at_period_end=excluded.cancel_at_period_end,current_period_start=excluded.current_period_start,current_period_end=excluded.current_period_end,provider_state_updated_at=excluded.provider_state_updated_at,updated_at=excluded.updated_at
      WHERE excluded.provider_state_updated_at >= subscriptions.provider_state_updated_at
    `).bind(userId, plan, status, ids.customerId, ids.subscriptionId, period.priceId, interval, subscription.cancel_at_period_end ? 1 : 0, period.start ? period.start * 1000 : null, end, providerStateUpdatedAt, now, now),
  };
}

async function persistTrustedSubscription(db: D1DatabaseLike, userId: string, subscription: StripeSubscription, config: TrustedBillingConfig, now: number, extraStatements = [] as ReturnType<D1DatabaseLike["prepare"]>[]) {
  const mapped = subscriptionStatement(db, userId, subscription, config, now);
  if (!mapped) throw new BillingPersistenceError("The subscription does not match a configured Buddy AI Pro price.", "unknown_subscription_price", 409);
  const eventName = mapped.plan === "pro" ? "subscription_activated" : mapped.status === "canceled" || mapped.status === "expired" ? "subscription_canceled" : null;
  const analyticsEventName = mapped.status === "expired" ? "subscription_expired" : eventName;
  const statements = [mapped.statement, ...extraStatements];
  if (eventName) statements.push(db.prepare(`INSERT OR IGNORE INTO product_events (id,actor_key,user_id,guest_id,event_name,source_type,study_mode,plan,event_context,created_at) VALUES (?, ?, ?, NULL, ?, NULL, NULL, ?, 'checkout_return', ?)`).bind(crypto.randomUUID(), `user:${userId}`, userId, eventName, mapped.plan, now));
  await db.batch(statements);
  if (analyticsEventName) await safeBillingAnalytics(db, userId, analyticsEventName, mapped.plan, `billing:${userId}:${analyticsEventName}:${mapped.status}`, now);
  return mapped;
}

export async function syncStripeCheckoutForUser(db: D1DatabaseLike, userId: string, sessionId: string, config: TrustedBillingConfig, fetcher: typeof fetch = fetch, now = Date.now()) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw new BillingPersistenceError("Checkout session is invalid.", "invalid_checkout_session");
  const stored = await db.prepare("SELECT id FROM billing_checkout_requests WHERE user_id=? AND provider='stripe' AND provider_session_id=?").bind(userId, sessionId).first<{ id: string }>();
  if (!stored) throw new BillingPersistenceError("Checkout session was not created for this account.", "checkout_not_found", 404);
  const checkout = await retrieveStripeCheckoutSession(config, sessionId, fetcher);
  if (checkout.client_reference_id !== userId || checkout.status !== "complete") return { activated: false, status: checkout.status || "open" };
  let subscription = typeof checkout.subscription === "object" && checkout.subscription ? checkout.subscription : null;
  if (!subscription && typeof checkout.subscription === "string") subscription = await retrieveStripeSubscription(config, checkout.subscription, fetcher);
  if (!subscription) return { activated: false, status: "confirming" };
  const mapped = await persistTrustedSubscription(db, userId, subscription, config, now, [db.prepare("UPDATE billing_checkout_requests SET status='completed',updated_at=? WHERE id=?").bind(now, stored.id)]);
  return { activated: mapped.plan === "pro", status: mapped.status };
}

export async function processStripeWebhookEvent(db: D1DatabaseLike, event: { id: string; type: string; created?: number; data?: { object?: unknown } }, config: TrustedBillingConfig, fetcher: typeof fetch = fetch, now = Date.now()) {
  if (!/^evt_[A-Za-z0-9_]+$/.test(event.id) || typeof event.type !== "string") throw new BillingPersistenceError("Stripe event is invalid.", "invalid_webhook_event");
  const already = await db.prepare("SELECT status FROM billing_webhook_events WHERE provider='stripe' AND provider_event_id=?").bind(event.id).first<{ status: string }>();
  if (already) return { duplicate: true, status: already.status };
  let subscription: StripeSubscription | null = null;
  let userId: string | null = null;
  let checkoutSessionId: string | null = null;
  const object = event.data?.object as Record<string, unknown> | undefined;
  if (event.type === "checkout.session.completed" && object) {
    const checkout = object as unknown as StripeCheckoutSession;
    checkoutSessionId = checkout.id;
    userId = typeof checkout.client_reference_id === "string" ? checkout.client_reference_id : typeof checkout.metadata?.user_id === "string" ? checkout.metadata.user_id : null;
    if (typeof checkout.subscription === "string") subscription = await retrieveStripeSubscription(config, checkout.subscription, fetcher);
    else if (checkout.subscription && typeof checkout.subscription === "object") subscription = checkout.subscription;
  } else if (["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type) && object) {
    subscription = object as unknown as StripeSubscription;
    userId = typeof subscription.metadata?.user_id === "string" ? subscription.metadata.user_id : null;
  }
  if (subscription) userId = await resolveWebhookUser(db, subscription, userId);
  const providerEventCreatedAt = Number.isSafeInteger(event.created) && Number(event.created) > 0 ? Number(event.created) * 1000 : now;
  const eventRow = db.prepare("INSERT INTO billing_webhook_events (id,provider,provider_event_id,event_type,user_id,status,provider_event_created_at,created_at) VALUES (?,'stripe',?,?,?,?,?,?)").bind(`stripe:${event.id}`, event.id, event.type, userId, subscription && userId ? "processed" : "ignored", providerEventCreatedAt, now);
  if (!subscription || !userId) {
    try { await eventRow.run(); } catch { return { duplicate: true, status: "ignored" }; }
    return { duplicate: false, status: "ignored" };
  }
  const mapped = subscriptionStatement(db, userId, subscription, config, now, providerEventCreatedAt);
  if (!mapped) throw new BillingPersistenceError("Stripe subscription price is not configured for Buddy AI Pro.", "unknown_subscription_price", 409);
  const guardId = `billing-event:${event.id}`;
  const statements = [
    eventRow,
    db.prepare("INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed) VALUES (?,NULL,CASE WHEN changes()=1 THEN 1 ELSE 0 END)").bind(guardId),
    mapped.statement,
  ];
  if (checkoutSessionId) statements.push(db.prepare("UPDATE billing_checkout_requests SET status='completed',updated_at=? WHERE provider='stripe' AND provider_session_id=? AND user_id=?").bind(now, checkoutSessionId, userId));
  const eventName = mapped.plan === "pro" ? "subscription_activated" : mapped.status === "canceled" || mapped.status === "expired" ? "subscription_canceled" : null;
  const analyticsEventName = mapped.status === "expired" ? "subscription_expired" : eventName;
  if (eventName) statements.push(db.prepare(`INSERT OR IGNORE INTO product_events (id,actor_key,user_id,guest_id,event_name,source_type,study_mode,plan,event_context,created_at)
    SELECT ?,?,?,NULL,?,NULL,NULL,?,'checkout_return',?
    WHERE EXISTS (SELECT 1 FROM subscriptions WHERE user_id=? AND provider_subscription_id=? AND provider_state_updated_at=? AND status=?)`)
    .bind(crypto.randomUUID(), `user:${userId}`, userId, eventName, mapped.plan, now, userId, stripeSubscriptionIds(subscription).subscriptionId, providerEventCreatedAt, mapped.status));
  statements.push(db.prepare("DELETE FROM usage_atomic_guards WHERE id=?").bind(guardId));
  try { await db.batch(statements); }
  catch (error) {
    if (await db.prepare("SELECT 1 found FROM billing_webhook_events WHERE provider='stripe' AND provider_event_id=?").bind(event.id).first("found")) return { duplicate: true, status: "processed" };
    throw error;
  }
  const stored = await subscriptionRow(db, userId);
  const applied = stored?.provider_state_updated_at === providerEventCreatedAt && stored.provider_subscription_id === stripeSubscriptionIds(subscription).subscriptionId && stored.status === mapped.status;
  if (applied && analyticsEventName) await safeBillingAnalytics(db, userId, analyticsEventName, mapped.plan, `billing-webhook:${event.id}:${analyticsEventName}`, now);
  return { duplicate: false, status: "processed", plan: applied ? mapped.plan : stored?.plan || "free", stale: !applied };
}

export async function createCheckoutForUser(args: {
  db: D1DatabaseLike;
  user: ChatGPTUser;
  input: ReturnType<typeof parseCheckoutInput>;
  config: TrustedBillingConfig;
  origin: string;
  createProviderSession: (customerId: string | null, successUrl: string, cancelUrl: string, idempotencyKey: string) => Promise<{ id: string; url: string }>;
}) {
  const account = await getBillingAccount(args.db, args.user.userId);
  if (account.plan === "pro") throw new BillingPersistenceError("Buddy AI Pro is already active. Manage the existing subscription instead.", "already_pro", 409);
  const reservation = await reserveCheckoutRequest(args.db, args.user.userId, args.input);
  if (reservation.duplicate && reservation.checkout_url) return { url: reservation.checkout_url, duplicate: true };
  const success = new URL("/billing/success", args.origin);
  success.searchParams.set("session_id", "{CHECKOUT_SESSION_ID}");
  success.searchParams.set("returnTo", args.input.returnTo);
  const cancel = new URL("/pricing", args.origin);
  cancel.searchParams.set("checkout", "cancelled");
  cancel.searchParams.set("billing", args.input.billingInterval);
  cancel.searchParams.set("source", args.input.source);
  cancel.searchParams.set("returnTo", args.input.returnTo);
  try {
    const customerId = await stripeCustomerForUser(args.db, args.user.userId);
    const created = await args.createProviderSession(customerId, success.toString(), cancel.toString(), `checkout:${args.user.userId}:${args.input.clientRequestId}`);
    await finishCheckoutRequest(args.db, args.user.userId, args.input.clientRequestId, created.id, created.url);
    return { url: created.url, duplicate: false };
  } catch (error) {
    await failCheckoutRequest(args.db, args.user.userId, args.input.clientRequestId);
    if (error instanceof BillingProviderError || error instanceof BillingPersistenceError) throw error;
    throw new BillingPersistenceError("Secure checkout could not be opened. Please try again.", "checkout_unavailable", 503);
  }
}
