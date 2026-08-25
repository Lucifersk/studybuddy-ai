import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { UsageActor } from "./usagePersistence.ts";
import { getUsageSummary, UsagePersistenceError, utcUsageDate } from "./usagePersistence.ts";
import { getLectureChatUsageSummary } from "./lectureChatUsagePersistence.ts";
import { getTranscriptionUsageSummary } from "./transcriptionUsagePersistence.ts";
import type { LectureChatUsageSummary, TranscriptionUsageSummary, UsageSummary } from "./usageTypes.ts";
import { PLAN_FEATURES, PLAN_LIMITS, planLabel, type PlanFeatures, type PlanLimits, type PlanType } from "../utils/planConfig.ts";

type SubscriptionRow = { status: "active" | "trialing" | "past_due" | "canceled"; current_period_end: number | null };
type AdaptiveRow = { used: number };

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

export async function reserveAdaptiveSessionAllowance(db: D1DatabaseLike, actor: UsageActor, now = Date.now()) {
  const usageDate = utcUsageDate(now);
  const limit = PLAN_LIMITS[actor.plan].adaptiveSessionsPerDay;
  const guardId = `adaptive-limit:${crypto.randomUUID()}`;
  try {
    await db.batch([
      db.prepare(`
        INSERT INTO usage_daily_counters (id,actor_key,usage_date,plan,used_count,reserved_count,adaptive_session_used_count,created_at,updated_at)
        VALUES (?,?,?,?,0,0,1,?,?)
        ON CONFLICT(actor_key,usage_date) DO UPDATE SET plan=excluded.plan,
          adaptive_session_used_count=adaptive_session_used_count+1,updated_at=excluded.updated_at
        WHERE adaptive_session_used_count < ?
      `).bind(`${actor.actorKey}:${usageDate}`, actor.actorKey, usageDate, actor.plan, now, now, limit),
      db.prepare("INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed) VALUES (?,NULL,CASE WHEN changes()=1 THEN 1 ELSE 0 END)").bind(guardId),
      db.prepare("DELETE FROM usage_atomic_guards WHERE id=?").bind(guardId),
    ]);
  } catch {
    const overview = await getPlanOverview(db, actor, now);
    throw new UsagePersistenceError(`You've used today's ${limit} Adaptive Practice sessions. Your saved study material is still available.`, "adaptive_usage_limit_reached", 429, overview.usage.ai);
  }
}

export async function releaseAdaptiveSessionAllowance(db: D1DatabaseLike, actor: UsageActor, now = Date.now()) {
  await db.prepare("UPDATE usage_daily_counters SET adaptive_session_used_count=MAX(adaptive_session_used_count-1,0),updated_at=? WHERE actor_key=? AND usage_date=?")
    .bind(now, actor.actorKey, utcUsageDate(now)).run();
}
