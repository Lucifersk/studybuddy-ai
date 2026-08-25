import type { ChatGPTUser } from "../chatgpt-auth.ts";
import type { BillingInterval, TrustedBillingConfig } from "../utils/pricingConfig.ts";
import { trustedPriceForInterval } from "../utils/pricingConfig.ts";

export class BillingProviderError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status = 503) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export type StripeSubscription = {
  id: string;
  customer: string | { id?: string };
  status: string;
  cancel_at_period_end?: boolean;
  current_period_start?: number;
  current_period_end?: number;
  metadata?: Record<string, string>;
  items?: { data?: Array<{ current_period_start?: number; current_period_end?: number; price?: { id?: string } }> };
};

type StripeCheckoutSession = {
  id: string;
  url?: string | null;
  status?: string;
  payment_status?: string;
  client_reference_id?: string | null;
  customer?: string | { id?: string } | null;
  subscription?: string | StripeSubscription | null;
  metadata?: Record<string, string>;
};

type Fetcher = typeof fetch;

function providerId(value: string | { id?: string } | null | undefined) {
  return typeof value === "string" ? value : value?.id || null;
}

async function stripeRequest<T>(config: TrustedBillingConfig, path: string, init: RequestInit = {}, fetcher: Fetcher = fetch): Promise<T> {
  const response = await fetcher(`https://api.stripe.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.secretKey}`,
      ...(init.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({})) as { error?: { message?: string; type?: string } } & T;
  if (!response.ok) {
    throw new BillingProviderError(body.error?.message || "The billing provider is temporarily unavailable.", "billing_provider_error", 502);
  }
  return body;
}

function form(values: Record<string, string>) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) body.set(key, value);
  return body;
}

export async function verifyConfiguredStripePrice(config: TrustedBillingConfig, interval: BillingInterval, fetcher: Fetcher = fetch) {
  const expected = trustedPriceForInterval(config, interval);
  const price = await stripeRequest<{ id: string; active: boolean; currency: string; unit_amount: number | null; type: string; recurring?: { interval?: string } }>(config, `/prices/${encodeURIComponent(expected.priceId)}`, {}, fetcher);
  const expectedStripeInterval = interval === "monthly" ? "month" : "year";
  if (!price.active || price.type !== "recurring" || price.unit_amount !== expected.amountMinor || price.currency?.toUpperCase() !== expected.currency || price.recurring?.interval !== expectedStripeInterval) {
    throw new BillingProviderError("Buddy AI Pro pricing is being updated. Checkout is temporarily unavailable.", "billing_price_mismatch", 503);
  }
  return price;
}

export async function createStripeCheckoutSession(args: {
  config: TrustedBillingConfig;
  interval: BillingInterval;
  user: ChatGPTUser;
  customerId: string | null;
  successUrl: string;
  cancelUrl: string;
  source: string;
  idempotencyKey: string;
  fetcher?: Fetcher;
}) {
  const fetcher = args.fetcher || fetch;
  const price = trustedPriceForInterval(args.config, args.interval);
  await verifyConfiguredStripePrice(args.config, args.interval, fetcher);
  const values: Record<string, string> = {
    mode: "subscription",
    success_url: args.successUrl,
    cancel_url: args.cancelUrl,
    client_reference_id: args.user.userId,
    "line_items[0][price]": price.priceId,
    "line_items[0][quantity]": "1",
    "metadata[user_id]": args.user.userId,
    "metadata[product]": "buddy_ai_pro",
    "metadata[source]": args.source,
    "subscription_data[metadata][user_id]": args.user.userId,
    "subscription_data[metadata][product]": "buddy_ai_pro",
  };
  if (args.customerId) values.customer = args.customerId;
  else values.customer_email = args.user.email;
  const session = await stripeRequest<StripeCheckoutSession>(args.config, "/checkout/sessions", {
    method: "POST",
    headers: { "Idempotency-Key": args.idempotencyKey },
    body: form(values),
  }, fetcher);
  if (!session.id || !session.url) throw new BillingProviderError("Secure checkout could not be opened.", "checkout_unavailable", 503);
  return { id: session.id, url: session.url };
}

export async function createStripePortalSession(config: TrustedBillingConfig, customerId: string, returnUrl: string, fetcher: Fetcher = fetch) {
  const session = await stripeRequest<{ id: string; url?: string }>(config, "/billing_portal/sessions", {
    method: "POST",
    body: form({ customer: customerId, return_url: returnUrl }),
  }, fetcher);
  if (!session.url) throw new BillingProviderError("Subscription management could not be opened.", "billing_portal_unavailable", 503);
  return session;
}

export async function retrieveStripeCheckoutSession(config: TrustedBillingConfig, sessionId: string, fetcher: Fetcher = fetch) {
  const query = new URLSearchParams({ "expand[]": "subscription" });
  return stripeRequest<StripeCheckoutSession>(config, `/checkout/sessions/${encodeURIComponent(sessionId)}?${query}`, {}, fetcher);
}

export async function retrieveStripeSubscription(config: TrustedBillingConfig, subscriptionId: string, fetcher: Fetcher = fetch) {
  return stripeRequest<StripeSubscription>(config, `/subscriptions/${encodeURIComponent(subscriptionId)}`, {}, fetcher);
}

export function stripeSubscriptionIds(subscription: StripeSubscription) {
  return { customerId: providerId(subscription.customer), subscriptionId: subscription.id };
}

export function stripeSubscriptionPeriod(subscription: StripeSubscription) {
  const item = subscription.items?.data?.[0];
  return {
    start: subscription.current_period_start ?? item?.current_period_start ?? null,
    end: subscription.current_period_end ?? item?.current_period_end ?? null,
    priceId: item?.price?.id || null,
  };
}

function bytes(value: string) { return new TextEncoder().encode(value); }
function hex(value: ArrayBuffer) { return [...new Uint8Array(value)].map((byte) => byte.toString(16).padStart(2, "0")).join(""); }
function safeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export async function verifyStripeWebhook(rawBody: string, signatureHeader: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!signatureHeader) throw new BillingProviderError("Missing Stripe webhook signature.", "invalid_webhook_signature", 400);
  const values = signatureHeader.split(",").map((part) => part.trim().split("=", 2));
  const timestamp = Number(values.find(([key]) => key === "t")?.[1]);
  const signatures = values.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!Number.isFinite(timestamp) || !signatures.length || Math.abs(nowSeconds - timestamp) > 300) {
    throw new BillingProviderError("Invalid or expired Stripe webhook signature.", "invalid_webhook_signature", 400);
  }
  const key = await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, bytes(`${timestamp}.${rawBody}`)));
  if (!signatures.some((signature) => safeEqual(signature, expected))) {
    throw new BillingProviderError("Invalid Stripe webhook signature.", "invalid_webhook_signature", 400);
  }
  try {
    return JSON.parse(rawBody) as { id: string; type: string; data?: { object?: unknown } };
  } catch {
    throw new BillingProviderError("Stripe webhook payload is invalid.", "invalid_webhook_payload", 400);
  }
}

export type { StripeCheckoutSession };
