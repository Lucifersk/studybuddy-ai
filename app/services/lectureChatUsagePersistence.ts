import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { LectureChatUsageSummary } from "./usageTypes.ts";
import type { UsageActor } from "./usagePersistence.ts";
import { UsagePersistenceError, utcUsageDate } from "./usagePersistence.ts";
import { LECTURE_CHAT_RATE_LIMIT, LECTURE_CHAT_RESERVATION_TIMEOUT_MS, PLAN_LIMITS, planLabel } from "../utils/planConfig.ts";
import { trackServerEvent } from "./productAnalyticsPersistence.ts";

type ChatRequestRow = {
  id: string;
  actor_key: string;
  client_request_id: string;
  conversation_id: string | null;
  response_message_id: string | null;
  plan: UsageActor["plan"];
  usage_date: string;
  status: "reserved" | "succeeded" | "failed";
  provider: string | null;
  model: string | null;
};

function nextUtcReset(now: number) {
  const current = new Date(now);
  return new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate() + 1)).toISOString();
}

function validRequestId(value: string) { return /^[a-zA-Z0-9_-]{8,128}$/.test(value); }

export async function getLectureChatUsageSummary(db: D1DatabaseLike, actor: UsageActor, now = Date.now()): Promise<LectureChatUsageSummary> {
  const row = await db.prepare("SELECT lecture_chat_used_count, lecture_chat_reserved_count FROM usage_daily_counters WHERE actor_key = ? AND usage_date = ?")
    .bind(actor.actorKey, utcUsageDate(now)).first<{ lecture_chat_used_count: number; lecture_chat_reserved_count: number }>();
  const limit = PLAN_LIMITS[actor.plan].lectureChatMessagesPerDay;
  const used = Number(row?.lecture_chat_used_count || 0);
  const reserved = Number(row?.lecture_chat_reserved_count || 0);
  const remaining = Math.max(limit - used - reserved, 0);
  return { plan: actor.plan, planLabel: planLabel(actor.plan), used, reserved, limit, remaining, resetAt: nextUtcReset(now), nearLimit: remaining > 0 && remaining <= Math.max(1, Math.ceil(limit * .2)), limitReached: remaining === 0 };
}

async function requestRow(db: D1DatabaseLike, actorKey: string, clientRequestId: string) {
  return db.prepare(`SELECT id, actor_key, client_request_id, conversation_id, response_message_id, plan, usage_date, status, provider, model
    FROM lecture_chat_requests WHERE actor_key = ? AND client_request_id = ? LIMIT 1`)
    .bind(actorKey, clientRequestId).first<ChatRequestRow>();
}

export async function failLectureChatRequest(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, now = Date.now()) {
  await db.batch([
    db.prepare("UPDATE lecture_chat_requests SET status = 'failed', updated_at = ? WHERE actor_key = ? AND client_request_id = ? AND status = 'reserved'")
      .bind(now, actor.actorKey, clientRequestId),
    db.prepare(`UPDATE usage_daily_counters SET lecture_chat_reserved_count = MAX(lecture_chat_reserved_count - 1, 0), updated_at = ?
      WHERE changes() = 1 AND (actor_key, usage_date) = (SELECT actor_key, usage_date FROM lecture_chat_requests WHERE actor_key = ? AND client_request_id = ?)`)
      .bind(now, actor.actorKey, clientRequestId),
  ]);
}

export async function reserveLectureChatRequest(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, conversationId: string, now = Date.now()) {
  if (!validRequestId(clientRequestId)) throw new UsagePersistenceError("Chat request ID is invalid.", "invalid_lecture_chat_request", 400);
  const stale = await db.prepare("SELECT client_request_id FROM lecture_chat_requests WHERE actor_key = ? AND status = 'reserved' AND updated_at < ?")
    .bind(actor.actorKey, now - LECTURE_CHAT_RESERVATION_TIMEOUT_MS).all<{ client_request_id: string }>();
  for (const item of stale.results) await failLectureChatRequest(db, actor, item.client_request_id, now);
  const existing = await requestRow(db, actor.actorKey, clientRequestId);
  if (existing?.conversation_id && existing.conversation_id !== conversationId) throw new UsagePersistenceError("This chat request belongs to another conversation.", "lecture_chat_request_conflict", 409);
  if (existing?.status === "succeeded") return { request: existing, duplicate: true };
  if (existing?.status === "reserved") throw new UsagePersistenceError("Buddy is already answering this message.", "lecture_chat_in_progress", 409);

  const usageDate = utcUsageDate(now);
  const limit = PLAN_LIMITS[actor.plan].lectureChatMessagesPerDay;
  const windowStart = Math.floor(now / LECTURE_CHAT_RATE_LIMIT.windowMs) * LECTURE_CHAT_RATE_LIMIT.windowMs;
  const requestId = existing?.id || crypto.randomUUID();
  const rateGuardId = `chat-rate:${requestId}:${now}`;
  const quotaGuardId = `chat-quota:${requestId}:${now}`;
  try {
    const requestStatement = existing
      ? db.prepare("UPDATE lecture_chat_requests SET conversation_id = ?, plan = ?, daily_limit = ?, usage_date = ?, status = 'reserved', response_message_id = NULL, provider = NULL, model = NULL, updated_at = ? WHERE id = ? AND status = 'failed'")
        .bind(conversationId, actor.plan, limit, usageDate, now, existing.id)
      : db.prepare(`INSERT INTO lecture_chat_requests (id, actor_key, client_request_id, conversation_id, response_message_id, user_id, guest_id, plan, daily_limit, usage_date, status, provider, model, created_at, updated_at)
        VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'reserved', NULL, NULL, ?, ?)`)
        .bind(requestId, actor.actorKey, clientRequestId, conversationId, actor.userId, actor.guestId, actor.plan, limit, usageDate, now, now);
    await db.batch([
      requestStatement,
      db.prepare(`INSERT INTO lecture_chat_rate_windows (id, actor_key, window_start, request_count, updated_at) VALUES (?, ?, ?, 1, ?)
        ON CONFLICT (actor_key, window_start) DO UPDATE SET request_count = request_count + 1, updated_at = excluded.updated_at WHERE request_count < ?`)
        .bind(`${actor.actorKey}:${windowStart}`, actor.actorKey, windowStart, now, LECTURE_CHAT_RATE_LIMIT.requests),
      db.prepare("INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed) VALUES (?, CASE WHEN changes() = 1 THEN 1 ELSE 0 END, NULL)").bind(rateGuardId),
      db.prepare(`INSERT INTO usage_daily_counters (id, actor_key, usage_date, plan, used_count, reserved_count, transcription_used_count, transcription_reserved_count, lecture_chat_used_count, lecture_chat_reserved_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 1, ?, ?)
        ON CONFLICT (actor_key, usage_date) DO UPDATE SET plan = excluded.plan, lecture_chat_reserved_count = lecture_chat_reserved_count + 1, updated_at = excluded.updated_at
        WHERE lecture_chat_used_count + lecture_chat_reserved_count < ?`)
        .bind(`${actor.actorKey}:${usageDate}`, actor.actorKey, usageDate, actor.plan, now, now, limit),
      db.prepare("INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed) VALUES (?, NULL, CASE WHEN changes() = 1 THEN 1 ELSE 0 END)").bind(quotaGuardId),
      db.prepare("DELETE FROM usage_atomic_guards WHERE id IN (?, ?)").bind(rateGuardId, quotaGuardId),
    ]);
  } catch (error) {
    const usage = await getLectureChatUsageSummary(db, actor, now);
    const message = error instanceof Error ? error.message : String(error);
    if (usage.limitReached) throw new UsagePersistenceError(`You've used today's ${usage.limit} Ask Buddy replies. Your limit resets at 00:00 UTC.`, "lecture_chat_limit_reached", 429, usage);
    if (/lecture_chat_rate|usage_atomic_guards_rate_allowed/i.test(message)) throw new UsagePersistenceError("You're asking too quickly. Wait a moment and try again.", "lecture_chat_rate_limited", 429, usage);
    throw new UsagePersistenceError("Ask Buddy usage tracking is temporarily unavailable.", "lecture_chat_usage_unavailable", 503, usage);
  }
  const saved = await requestRow(db, actor.actorKey, clientRequestId);
  if (!saved || saved.status !== "reserved") throw new UsagePersistenceError("Chat reply could not be reserved.", "lecture_chat_usage_unavailable", 503);
  return { request: saved, duplicate: false };
}

export async function completeLectureChatRequest(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, responseMessageId: string, provider: string, model: string | null, countsTowardQuota: boolean, now = Date.now()) {
  const current = await requestRow(db, actor.actorKey, clientRequestId);
  if (!current) throw new UsagePersistenceError("Chat request was not found.", "lecture_chat_request_not_found", 404);
  if (current.status === "succeeded") return { usage: await getLectureChatUsageSummary(db, actor, now), duplicate: true, responseMessageId: current.response_message_id };
  if (current.status !== "reserved") throw new UsagePersistenceError("Chat request is not ready to complete.", "lecture_chat_request_not_ready", 409);
  await db.batch([
    db.prepare("UPDATE lecture_chat_requests SET status = 'succeeded', response_message_id = ?, provider = ?, model = ?, updated_at = ? WHERE id = ? AND status = 'reserved'")
      .bind(responseMessageId, provider.slice(0, 40), model?.slice(0, 120) || null, now, current.id),
    db.prepare(`UPDATE usage_daily_counters SET lecture_chat_reserved_count = MAX(lecture_chat_reserved_count - 1, 0), lecture_chat_used_count = lecture_chat_used_count + ?, plan = ?, updated_at = ?
      WHERE changes() = 1 AND actor_key = ? AND usage_date = ?`).bind(countsTowardQuota ? 1 : 0, current.plan, now, actor.actorKey, current.usage_date),
    db.prepare(`INSERT INTO lecture_chat_usage_events (id, actor_key, user_id, guest_id, request_id, plan, provider, model, counts_toward_quota, created_at)
      SELECT 'chat-usage:' || id, actor_key, user_id, guest_id, id, plan, ?, ?, ?, ? FROM lecture_chat_requests WHERE id = ? AND status = 'succeeded'
      ON CONFLICT (request_id) DO NOTHING`).bind(provider.slice(0, 40), model?.slice(0, 120) || null, countsTowardQuota ? 1 : 0, now, current.id),
  ]);
  await trackServerEvent(db, actor, "ask_buddy_response_completed", { scopeType: "lecture", feature: "ask_buddy", success: true }, { dedupeKey: `ask-buddy:${current.id}:completed`, occurredAt: now });
  return { usage: await getLectureChatUsageSummary(db, actor, now), duplicate: false, responseMessageId };
}
