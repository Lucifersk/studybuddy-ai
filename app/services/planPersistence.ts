import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { UsageActor } from "./usagePersistence.ts";
import { getUsageSummary, UsagePersistenceError, utcUsageDate } from "./usagePersistence.ts";
import { getLectureChatUsageSummary } from "./lectureChatUsagePersistence.ts";
import { getTranscriptionUsageSummary } from "./transcriptionUsagePersistence.ts";
import type { LectureChatUsageSummary, TranscriptionUsageSummary, UsageSummary } from "./usageTypes.ts";
import { PLAN_FEATURES, PLAN_LIMITS, planLabel, type PlanFeatures, type PlanLimits, type PlanType } from "../utils/planConfig.ts";

type SubscriptionRow = { status: "active" | "trialing" | "past_due" | "canceled"; current_period_end: number | null };
type AdaptiveRow = { used: number };
type AdaptiveRequestRow = {
  id: string;
  usage_date: string;
  status: "reserved" | "succeeded" | "failed";
  resource_id: string | null;
};

const ADAPTIVE_REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;

export type AdaptiveUsageSummary = {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
  limitReached: boolean;
};

export type PlanOverview = {
  plan: { type: PlanType; label: string; status: string; accessUntil: string | null };
  limits: PlanLimits;
  features: PlanFeatures;
  usage: { ai: UsageSummary; tutor: LectureChatUsageSummary; transcription: TranscriptionUsageSummary; adaptive: AdaptiveUsageSummary };
};

function nextUtcDay(now: number) {
  const date = new Date(now);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)).toISOString();
}

export async function getPlanOverview(db: D1DatabaseLike, actor: UsageActor, now = Date.now()): Promise<PlanOverview> {
  const [ai, tutor, transcription, adaptive, subscription] = await Promise.all([
    getUsageSummary(db, actor, now),
    getLectureChatUsageSummary(db, actor, now),
    getTranscriptionUsageSummary(db, actor, now),
    db.prepare("SELECT adaptive_session_used_count used FROM usage_daily_counters WHERE actor_key=? AND usage_date=?").bind(actor.actorKey, utcUsageDate(now)).first<AdaptiveRow>(),
    actor.userId
      ? db.prepare("SELECT status,current_period_end FROM subscriptions WHERE user_id=?").bind(actor.userId).first<SubscriptionRow>()
      : Promise.resolve(null),
  ]);
  const adaptiveLimit = PLAN_LIMITS[actor.plan].adaptiveSessionsPerDay;
  const adaptiveUsed = Number(adaptive?.used ?? 0);
  return {
    plan: {
      type: actor.plan,
      label: planLabel(actor.plan),
      status: actor.plan === "guest" ? "session" : actor.plan === "free" ? "active" : subscription?.status || "active",
      accessUntil: actor.plan === "pro" && subscription?.current_period_end ? new Date(subscription.current_period_end).toISOString() : null,
    },
    limits: PLAN_LIMITS[actor.plan],
    features: PLAN_FEATURES[actor.plan],
    usage: {
      ai,
      tutor,
      transcription,
      adaptive: { used: adaptiveUsed, limit: adaptiveLimit, remaining: Math.max(adaptiveLimit - adaptiveUsed, 0), resetAt: nextUtcDay(now), limitReached: adaptiveUsed >= adaptiveLimit },
    },
  };
}

async function adaptiveRequestByClientId(db: D1DatabaseLike, actorKey: string, clientRequestId: string) {
  return db.prepare(`
    SELECT id,usage_date,status,resource_id
    FROM adaptive_usage_requests
    WHERE actor_key=? AND client_request_id=?
  `).bind(actorKey, clientRequestId).first<AdaptiveRequestRow>();
}

export async function reserveAdaptiveSessionAllowance(
  db: D1DatabaseLike,
  actor: UsageActor,
  clientRequestId: string,
  now = Date.now(),
  resourceId: string | null = null,
) {
  if (!ADAPTIVE_REQUEST_ID.test(clientRequestId)) {
    throw new UsagePersistenceError("Adaptive Practice request ID is invalid.", "adaptive_request_invalid", 400);
  }
  const existing = await adaptiveRequestByClientId(db, actor.actorKey, clientRequestId);
  if (existing?.status === "reserved" || existing?.status === "succeeded") {
    return { ...existing, duplicate: true };
  }
  const usageDate = utcUsageDate(now);
  const limit = PLAN_LIMITS[actor.plan].adaptiveSessionsPerDay;
  const requestId = existing?.id || crypto.randomUUID();
  const operationGuardId = `adaptive-operation:${requestId}:${now}`;
  const quotaGuardId = `adaptive-quota:${requestId}:${now}`;
  try {
    const requestStatement = existing
      ? db.prepare(`
        UPDATE adaptive_usage_requests
        SET usage_date=?,plan=?,status='reserved',resource_id=?,updated_at=?
        WHERE id=? AND status='failed'
      `).bind(usageDate, actor.plan, resourceId, now, existing.id)
      : db.prepare(`
        INSERT INTO adaptive_usage_requests
          (id,actor_key,client_request_id,usage_date,plan,status,resource_id,created_at,updated_at)
        VALUES (?,?,?,?,?,'reserved',?,?,?)
      `).bind(requestId, actor.actorKey, clientRequestId, usageDate, actor.plan, resourceId, now, now);
    await db.batch([
      requestStatement,
      db.prepare(`
        INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed)
        VALUES (?,NULL,CASE WHEN changes()=1 THEN 1 ELSE 0 END)
      `).bind(operationGuardId),
      db.prepare(`
        INSERT INTO usage_daily_counters (id,actor_key,usage_date,plan,used_count,reserved_count,adaptive_session_used_count,created_at,updated_at)
        VALUES (?,?,?,?,0,0,1,?,?)
        ON CONFLICT(actor_key,usage_date) DO UPDATE SET plan=excluded.plan,
          adaptive_session_used_count=adaptive_session_used_count+1,updated_at=excluded.updated_at
        WHERE adaptive_session_used_count < ?
      `).bind(`${actor.actorKey}:${usageDate}`, actor.actorKey, usageDate, actor.plan, now, now, limit),
      db.prepare("INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed) VALUES (?,NULL,CASE WHEN changes()=1 THEN 1 ELSE 0 END)").bind(quotaGuardId),
      db.prepare("DELETE FROM usage_atomic_guards WHERE id IN (?,?)").bind(operationGuardId, quotaGuardId),
    ]);
  } catch (error) {
    const current = await adaptiveRequestByClientId(db, actor.actorKey, clientRequestId);
    if (current?.status === "reserved" || current?.status === "succeeded") return { ...current, duplicate: true };
    const overview = await getPlanOverview(db, actor, now);
    if (overview.usage.adaptive.limitReached || /usage_atomic_guards_quota_allowed/i.test(error instanceof Error ? error.message : String(error))) {
      throw new UsagePersistenceError(`You've used today's ${limit} Adaptive Practice sessions. Your saved study material is still available.`, "adaptive_usage_limit_reached", 429, overview.usage.ai);
    }
    throw new UsagePersistenceError("Adaptive Practice usage is temporarily unavailable. Please try again.", "usage_unavailable", 503, overview.usage.ai);
  }
  const reserved = await adaptiveRequestByClientId(db, actor.actorKey, clientRequestId);
  if (!reserved || reserved.status !== "reserved") throw new UsagePersistenceError("Adaptive Practice could not be reserved.", "usage_unavailable", 503);
  return { ...reserved, duplicate: false };
}

export async function completeAdaptiveSessionAllowance(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, resourceId: string, now = Date.now()) {
  await db.prepare(`
    UPDATE adaptive_usage_requests
    SET status='succeeded',resource_id=?,updated_at=?
    WHERE actor_key=? AND client_request_id=? AND status='reserved'
  `).bind(resourceId, now, actor.actorKey, clientRequestId).run();
  const current = await adaptiveRequestByClientId(db, actor.actorKey, clientRequestId);
  if (!current || current.status !== "succeeded" || current.resource_id !== resourceId) {
    throw new UsagePersistenceError("Adaptive Practice request could not be completed.", "adaptive_request_conflict", 409);
  }
  return current;
}

export async function releaseAdaptiveSessionAllowance(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, now = Date.now()) {
  const current = await adaptiveRequestByClientId(db, actor.actorKey, clientRequestId);
  if (!current || current.status !== "reserved") return;
  const guardId = `adaptive-release:${current.id}:${now}`;
  try {
    await db.batch([
      db.prepare(`
        UPDATE adaptive_usage_requests
        SET status='failed',updated_at=?
        WHERE actor_key=? AND client_request_id=? AND status='reserved'
      `).bind(now, actor.actorKey, clientRequestId),
      db.prepare(`
        INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed)
        VALUES (?,NULL,CASE WHEN changes()=1 THEN 1 ELSE 0 END)
      `).bind(guardId),
      db.prepare(`
        UPDATE usage_daily_counters
        SET adaptive_session_used_count=MAX(adaptive_session_used_count-1,0),updated_at=?
        WHERE actor_key=? AND usage_date=?
      `).bind(now, actor.actorKey, current.usage_date),
      db.prepare("DELETE FROM usage_atomic_guards WHERE id=?").bind(guardId),
    ]);
  } catch (error) {
    const latest = await adaptiveRequestByClientId(db, actor.actorKey, clientRequestId);
    if (latest?.status === "failed" || latest?.status === "succeeded") return;
    throw error;
  }
}
