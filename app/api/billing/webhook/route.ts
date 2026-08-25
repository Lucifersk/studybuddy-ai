import { BillingProviderError, verifyStripeWebhook } from "../../../services/billingProvider.ts";
import { BillingPersistenceError, processStripeWebhookEvent } from "../../../services/billingPersistence.ts";
import type { D1DatabaseLike } from "../../../services/studyPersistence.ts";
import { getTrustedBillingConfig } from "../../../utils/pricingConfig.ts";
import { getD1Database } from "../../../../db/d1.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const config = getTrustedBillingConfig();
    if (!config) return Response.json({ error: "billing_not_configured" }, { status: 503 });
    const rawBody = await request.text();
    const event = await verifyStripeWebhook(rawBody, request.headers.get("stripe-signature"), config.webhookSecret);
    const result = await processStripeWebhookEvent(getD1Database() as unknown as D1DatabaseLike, event, config);
    return Response.json({ received: true, duplicate: result.duplicate });
  } catch (error) {
    if (error instanceof BillingProviderError || error instanceof BillingPersistenceError) return Response.json({ error: error.code }, { status: error.status });
    return Response.json({ error: "webhook_processing_failed" }, { status: 500 });
  }
}
