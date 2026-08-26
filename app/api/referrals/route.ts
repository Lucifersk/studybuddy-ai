import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute.ts";
import { attachReferralFromRequest, getReferralSummary, qualifyReferralAfterFirstValue, recordReferralAnalytics } from "../../services/referralPersistence.ts";
import { REFERRAL_COOKIE } from "../../utils/referralConfig.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

function responseWithClearedAttribution(request: Request, body: unknown, clear: boolean, status = 200) {
  const response = Response.json(body, { status });
  if (clear) response.headers.append("Set-Cookie", `${REFERRAL_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`);
  return response;
}

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const now = Date.now();
    const attribution = await attachReferralFromRequest(db, user, request, now);
    await qualifyReferralAfterFirstValue(db, user.userId, now);
    return responseWithClearedAttribution(request, { referral: await getReferralSummary(db, user, now) }, attribution.clearCookie);
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load your invite details.");
  }
}

export async function POST(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const body = await readJsonBody(request) as { eventName?: unknown };
    if (body.eventName !== "referral_link_copied" && body.eventName !== "referral_link_shared") return Response.json({ error: "Referral event is invalid." }, { status: 400 });
    const day = new Date().toISOString().slice(0, 10);
    await recordReferralAnalytics(db, { actorKey: `user:${user.userId}`, userId: user.userId, eventName: body.eventName, dedupeKey: `${body.eventName}:${user.userId}:${day}` });
    return Response.json({ recorded: true }, { status: 202 });
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't record that invite action.");
  }
}

