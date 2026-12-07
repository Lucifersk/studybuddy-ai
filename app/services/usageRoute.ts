import type { D1DatabaseLike } from "./studyPersistence";
import {
  UsagePersistenceError,
  actorForGuest,
  actorForUser,
  resolveAuthenticatedPlan,
  type UsageActor,
} from "./usagePersistence.ts";
import { attachReferralFromRequest } from "./referralPersistence.ts";
import { REFERRAL_COOKIE } from "../utils/referralConfig.ts";

const GUEST_COOKIE = "buddy_guest_id";
const GUEST_ID_PATTERN = /^[a-f0-9-]{36}$/i;

export type UsageRequestContext = {
  db: D1DatabaseLike;
  actor: UsageActor;
  newGuestId: string | null;
  secureCookie: boolean;
  clearReferralCookie: boolean;
};

export function readCookieHeader(raw: string, name: string) {
  for (const part of raw.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return null;
}

export function readBuddyGuestId(raw: string) {
  const value = readCookieHeader(raw, GUEST_COOKIE);
  return value && GUEST_ID_PATTERN.test(value) ? value : null;
}

function requestClientIp(request: Request) {
  // These values are supplied by the platform edge and overwritten on ingress.
  // Never use a client-provided forwarding header when a trusted platform value exists.
  const isVercel = process.env.VERCEL === "1" || Boolean(request.headers.get("x-vercel-id"));
  const candidate = isVercel
    ? request.headers.get("x-vercel-forwarded-for")?.split(",", 1)[0]?.trim()
    : request.headers.get("cf-connecting-ip")?.trim();
  return candidate && candidate.length <= 64 && /^[0-9a-fA-F:.]+$/.test(candidate) ? candidate : null;
}

async function guestQuotaKey(request: Request) {
  const ip = requestClientIp(request);
  if (!ip) return null;
  const secret = process.env.GUEST_QUOTA_HASH_SECRET?.trim();
  const encoder = new TextEncoder();
  const payload = encoder.encode(ip);
  if (secret) {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, payload));
    return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  // Local/dev fallback only. Production launch checks require the keyed hash secret.
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", payload));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function usageRequestContext(request: Request): Promise<UsageRequestContext> {
  const [{ getD1Database }, { getChatGPTUser }] = await Promise.all([
    import("../../db/d1.ts"),
    import("../chatgpt-auth.ts"),
  ]);
  const db = getD1Database() as unknown as D1DatabaseLike;
  const secureCookie = new URL(request.url).protocol === "https:";
  const user = await getChatGPTUser();
  if (user) {
    const attribution = await attachReferralFromRequest(db, user, request);
    return { db, actor: actorForUser(user.userId, await resolveAuthenticatedPlan(db, user.userId)), newGuestId: null, secureCookie, clearReferralCookie: attribution.clearCookie };
  }

  const cookieId = readBuddyGuestId(request.headers.get("cookie") || "");
  const guestId = cookieId && GUEST_ID_PATTERN.test(cookieId) ? cookieId : crypto.randomUUID();
  const quotaKey = await guestQuotaKey(request);
  return { db, actor: actorForGuest(guestId, quotaKey ?? undefined), newGuestId: guestId === cookieId ? null : guestId, secureCookie, clearReferralCookie: false };
}

export function usageResponse(context: UsageRequestContext, body: unknown, status = 200) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (context.newGuestId) {
    headers.append("Set-Cookie", `${GUEST_COOKIE}=${encodeURIComponent(context.newGuestId)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${context.secureCookie ? "; Secure" : ""}`);
  }
  if (context.clearReferralCookie) headers.append("Set-Cookie", `${REFERRAL_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${context.secureCookie ? "; Secure" : ""}`);
  return new Response(JSON.stringify(body), { status, headers });
}

export function usageErrorResponse(context: UsageRequestContext | null, error: unknown, fallback = "Usage tracking is temporarily unavailable.") {
  if (error instanceof UsagePersistenceError) {
    const payload = { error: error.code, message: error.message, code: error.code, usage: error.usage };
    return context ? usageResponse(context, payload, error.status) : Response.json(payload, { status: error.status });
  }
  const payload = { error: "usage_unavailable", message: fallback, code: "usage_unavailable" };
  return context ? usageResponse(context, payload, 503) : Response.json(payload, { status: 503 });
}
