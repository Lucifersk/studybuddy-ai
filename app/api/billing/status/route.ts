import { getChatGPTUser } from "../../../chatgpt-auth.ts";
import { getBillingAccount, BillingPersistenceError, syncStripeCheckoutForUser } from "../../../services/billingPersistence.ts";
import { BillingProviderError } from "../../../services/billingProvider.ts";
import type { D1DatabaseLike } from "../../../services/studyPersistence.ts";
import { getTrustedBillingConfig } from "../../../utils/pricingConfig.ts";
import { getD1Database } from "../../../../db/d1.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getChatGPTUser();
    if (!user) return Response.json({ error: "authentication_required", message: "Sign in to verify your subscription." }, { status: 401 });
    const db = getD1Database() as unknown as D1DatabaseLike;
    const sessionId = new URL(request.url).searchParams.get("session_id");
    let verification: { activated: boolean; status: string } | null = null;
    if (sessionId) {
      const config = getTrustedBillingConfig();
      if (!config) return Response.json({ error: "billing_not_configured", message: "Subscription verification is temporarily unavailable." }, { status: 503 });
      verification = await syncStripeCheckoutForUser(db, user.userId, sessionId, config);
    }
    return Response.json({ account: await getBillingAccount(db, user.userId), verification });
  } catch (error) {
    if (error instanceof BillingPersistenceError || error instanceof BillingProviderError) return Response.json({ error: error.code, message: error.message }, { status: error.status });
    return Response.json({ error: "billing_status_unavailable", message: "We couldn't verify your subscription yet." }, { status: 503 });
  }
}
