import { getChatGPTUser } from "../../../chatgpt-auth.ts";
import { BillingProviderError, createStripePortalSession } from "../../../services/billingProvider.ts";
import { BillingPersistenceError, stripeCustomerForUser } from "../../../services/billingPersistence.ts";
import type { D1DatabaseLike } from "../../../services/studyPersistence.ts";
import { getTrustedBillingConfig } from "../../../utils/pricingConfig.ts";
import { getD1Database } from "../../../../db/d1.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await getChatGPTUser();
    if (!user) return Response.json({ error: "authentication_required", message: "Sign in to manage your subscription." }, { status: 401 });
    const config = getTrustedBillingConfig();
    if (!config) return Response.json({ error: "billing_not_configured", message: "Subscription management is temporarily unavailable." }, { status: 503 });
    const customerId = await stripeCustomerForUser(getD1Database() as unknown as D1DatabaseLike, user.userId);
    if (!customerId) throw new BillingPersistenceError("No managed Buddy AI Pro subscription is linked to this account.", "billing_account_not_found", 404);
    const origin = new URL(process.env.BUDDY_APP_URL || request.url).origin;
    const portal = await createStripePortalSession(config, customerId, `${origin}/pricing?portal=returned`);
    return Response.json({ url: portal.url });
  } catch (error) {
    if (error instanceof BillingPersistenceError || error instanceof BillingProviderError) return Response.json({ error: error.code, message: error.message }, { status: error.status });
    return Response.json({ error: "billing_portal_unavailable", message: "We couldn't open subscription management right now." }, { status: 503 });
  }
}
