import { getChatGPTUser } from "../../../chatgpt-auth.ts";
import { getD1Database } from "../../../../db/d1.ts";
import { attachReferralFromRequest, enforceReferralRateLimit, parseReferralCookie, publicReferralProfile, readCookie, recordReferralAnalytics, validReferralCode } from "../../../services/referralPersistence.ts";
import type { D1DatabaseLike } from "../../../services/studyPersistence.ts";
import { REFERRAL_CONFIG, REFERRAL_COOKIE, REFERRAL_SESSION_COOKIE } from "../../../utils/referralConfig.ts";

export const runtime = "edge";

export async function POST(request: Request) {
  const db = getD1Database() as unknown as D1DatabaseLike;
  const body = await request.json().catch(() => null) as { code?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.toUpperCase() : "";
  if (!validReferralCode(code)) return Response.json({ valid: false }, { status: 404 });
  const profile = await publicReferralProfile(db, code);
  if (!profile) return Response.json({ valid: false }, { status: 404 });
  const now = Date.now();
  const sessionCookie = readCookie(request, REFERRAL_SESSION_COOKIE);
  const sessionId = sessionCookie && /^[a-f0-9-]{36}$/i.test(sessionCookie) ? sessionCookie : crypto.randomUUID();
  await enforceReferralRateLimit(db, `session:${sessionId}`, "visit", REFERRAL_CONFIG.visitsPerHour, now);
  await recordReferralAnalytics(db, { actorKey: `session:${sessionId}`, eventName: "referral_page_viewed", dedupeKey: `view:${sessionId}:${code}` }, now);
  const secure = new URL(request.url).protocol === "https:";
  const response = Response.json({ valid: true });
  if (!sessionCookie) response.headers.append("Set-Cookie", `${REFERRAL_SESSION_COOKIE}=${sessionId}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
  const user = await getChatGPTUser();
  if (user) {
    const headers = new Headers(request.headers);
    headers.set("cookie", `${request.headers.get("cookie") || ""}; ${REFERRAL_COOKIE}=${code}.${now}`);
    await attachReferralFromRequest(db, user, new Request(request.url, { headers }), now);
    response.headers.append("Set-Cookie", `${REFERRAL_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
  } else if (!parseReferralCookie(request, now)) {
    response.headers.append("Set-Cookie", `${REFERRAL_COOKIE}=${code}.${now}; Path=/; Max-Age=${REFERRAL_CONFIG.attributionDays * 86400}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
  }
  return response;
}
