import { getChatGPTUser } from "../../../chatgpt-auth.ts";
import { createStripeCheckoutSession, BillingProviderError } from "../../../services/billingProvider.ts";
import { BillingPersistenceError, createCheckoutForUser, parseCheckoutInput } from "../../../services/billingPersistence.ts";
import type { D1DatabaseLike } from "../../../services/studyPersistence.ts";
import { getTrustedBillingConfig } from "../../../utils/pricingConfig.ts";
import { getD1Database } from "../../../../db/d1.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

function appOrigin(request: Request) {
  const configured = process.env.BUDDY_APP_URL;
  const url = new URL(configured || request.url);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) || url.username || url.password) throw new BillingPersistenceError("Billing return URL is not configured safely.", "billing_configuration_error", 503);
  return url.origin;
}

function errorResponse(error: unknown) {
  if (error instanceof BillingPersistenceError || error instanceof BillingProviderError) return Response.json({ error: error.code, message: error.message }, { status: error.status });
  return Response.json({ error: "checkout_unavailable", message: "We couldn't open checkout right now. Please try again." }, { status: 503 });
}

export async function POST(request: Request) {
  try {
    const user = await getChatGPTUser();
    if (!user) return Response.json({ error: "authentication_required", message: "Sign in before upgrading to Buddy AI Pro." }, { status: 401 });
    const config = getTrustedBillingConfig();
    if (!config) return Response.json({ error: "billing_not_configured", message: "Buddy AI Pro checkout is temporarily unavailable. Free study tools remain fully available." }, { status: 503 });
    const input = parseCheckoutInput(await request.json());
    const db = getD1Database() as unknown as D1DatabaseLike;
    const result = await createCheckoutForUser({
      db,
      user,
      input,
      config,
      origin: appOrigin(request),
      createProviderSession: (customerId, successUrl, cancelUrl, idempotencyKey) => createStripeCheckoutSession({ config, interval: input.billingInterval, user, customerId, successUrl, cancelUrl, source: input.source, idempotencyKey }),
    });
    return Response.json(result);
  } catch (error) { return errorResponse(error); }
}
