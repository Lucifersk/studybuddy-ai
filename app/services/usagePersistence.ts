import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { GenerationUsageMetadata, UsageSourceType, UsageSummary } from "./usageTypes.ts";
import {
  GENERATION_RATE_LIMIT,
  GENERATION_RESERVATION_TIMEOUT_MS,
  PLAN_LIMITS,
  TECHNICAL_LIMITS,
  planLabel,
  type PlanType,
} from "../utils/planConfig.ts";
import { trackServerEvent } from "./productAnalyticsPersistence.ts";
import type { AnalyticsGenerationType, AnalyticsSourceType } from "./productAnalyticsTypes.ts";

export type UsageActor = {
  actorKey: string;
  userId: string | null;
  guestId: string | null;
  plan: PlanType;
};

type GenerationRequestRow = {
  id: string;
  actor_key: string;
  client_request_id: string;
  generation_type: "flashcards" | "quiz" | "lecture-notes" | "lecture-chapters" | "study-tutor";
  source_type: UsageSourceType;
  plan: PlanType;
  usage_date: string;
  status: "reserved" | "succeeded" | "failed";
  chunk_count: number;
  completed_chunks: number;
  active_chunk_index: number;
  internal_ai_requests: number;
  generation_source: "pending" | "ai" | "smart-fallback" | "mixed";
  counts_toward_quota: number;
  bonus_credit_ledger_id: string | null;
  bonus_credit_reserved: number;
};

type CounterRow = { used_count: number; reserved_count: number };
type SubscriptionRow = { plan: "free" | "pro"; status: "active" | "trialing" | "past_due" | "canceled"; current_period_end: number | null };

function analyticsSource(source: UsageSourceType): AnalyticsSourceType {
  return source === "manual" ? "manual_notes" : source === "ocr" ? "ocr_pdf" : source;
}

function analyticsGeneration(type: GenerationRequestRow["generation_type"]): AnalyticsGenerationType {
  if (type === "study-tutor") return "study_tutor";
  return type === "lecture-notes" ? "lecture_notes" : type === "lecture-chapters" ? "lecture_chapters" : type;
}

export class UsagePersistenceError extends Error {
  readonly code: string;
  readonly status: number;
  readonly usage?: UsageSummary;

  constructor(message: string, code: string, status: number, usage?: UsageSummary) {
    super(message);
    this.name = "UsagePersistenceError";
    this.code = code;
    this.status = status;
    this.usage = usage;
  }
}

export function utcUsageDate(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function nextUtcReset(now: number) {
  const current = new Date(now);
  return new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate() + 1)).toISOString();
}

export function actorForGuest(guestId: string, quotaKey?: string): UsageActor {
  // A stable, server-derived quota key prevents resetting the browser cookie
  // from resetting anonymous AI allowances. Keep guestId separately for
  // session attribution and linking anonymous work after sign-in.
  return { actorKey: quotaKey ? `guest-ip:${quotaKey}` : `guest:${guestId}`, guestId, userId: null, plan: "guest" };
}

export function actorForUser(userId: string, plan: PlanType): UsageActor {
  return { actorKey: `user:${userId}`, userId, guestId: null, plan };
}

export async function resolveAuthenticatedPlan(db: D1DatabaseLike, userId: string, now = Date.now()): Promise<PlanType> {
  const subscription = await db.prepare(`
    SELECT plan, status, current_period_end
    FROM subscriptions
    WHERE user_id = ?
  `).bind(userId).first<SubscriptionRow>();
  if (!subscription || subscription.plan !== "pro") return "free";
  if (subscription.status === "active" || subscription.status === "trialing") return "pro";
  if (subscription.status === "canceled" && subscription.current_period_end !== null && subscription.current_period_end > now) return "pro";
  return "free";
}

export async function getUsageSummary(db: D1DatabaseLike, actor: UsageActor, now = Date.now()): Promise<UsageSummary> {
  const usageDate = utcUsageDate(now);
  const row = await db.prepare(`
    SELECT used_count, reserved_count
    FROM usage_daily_counters
    WHERE actor_key = ? AND usage_date = ?
  `).bind(actor.actorKey, usageDate).first<CounterRow>();
  const bonus = actor.userId ? await db.prepare(`
    SELECT COALESCE(SUM(remaining_amount-reserved_amount),0) available,
      COALESCE(SUM(reserved_amount),0) reserved
    FROM usage_credit_ledger WHERE user_id=?
  `).bind(actor.userId).first<{ available: number; reserved: number }>() : null;
  const limit = PLAN_LIMITS[actor.plan].aiGenerationsPerDay;
  const used = Number(row?.used_count ?? 0);
  const reserved = Number(row?.reserved_count ?? 0);
  const baseRemaining = Math.max(limit - used - reserved, 0);
  const bonusCreditsAvailable = Number(bonus?.available ?? 0);
  const bonusCreditsReserved = Number(bonus?.reserved ?? 0);
  const remaining = baseRemaining + bonusCreditsAvailable;
  return {
    plan: actor.plan,
    planLabel: planLabel(actor.plan),
    used,
    limit,
    remaining,
    reserved,
    resetAt: nextUtcReset(now),
    nearLimit: remaining > 0 && remaining <= Math.max(1, Math.ceil(limit * 0.2)),
    limitReached: remaining === 0,
    baseRemaining,
    bonusCreditsAvailable,
    bonusCreditsReserved,
  };
}

function requestIdPattern(value: string) {
  return /^[a-zA-Z0-9_-]{8,128}$/.test(value);
}

export function validateGenerationUsageMetadata(value: GenerationUsageMetadata): GenerationUsageMetadata {
  if (!value || !requestIdPattern(value.generationRequestId)) {
    throw new UsagePersistenceError("Generation request ID is invalid.", "invalid_generation_request", 400);
  }
  if (value.generationType !== "flashcards" && value.generationType !== "quiz" && value.generationType !== "lecture-notes" && value.generationType !== "lecture-chapters" && value.generationType !== "study-tutor") {
    throw new UsagePersistenceError("Generation type is invalid.", "invalid_generation_request", 400);
  }
  if (value.sourceType !== "manual" && value.sourceType !== "pdf" && value.sourceType !== "ocr" && value.sourceType !== "lecture") {
    throw new UsagePersistenceError("Generation source is invalid.", "invalid_generation_request", 400);
  }
  if (!Number.isInteger(value.chunkCount) || value.chunkCount < 1 || value.chunkCount > 100 || !Number.isInteger(value.chunkIndex) || value.chunkIndex < 0 || value.chunkIndex >= value.chunkCount) {
    throw new UsagePersistenceError("Generation section information is invalid.", "invalid_generation_request", 400);
  }
  if (value.pageCount !== null && (!Number.isInteger(value.pageCount) || value.pageCount < 1 || value.pageCount > TECHNICAL_LIMITS.maxPdfPages)) {
    throw new UsagePersistenceError("PDF page count is invalid.", "invalid_generation_request", 400);
  }
  return value;
}

function metadataMatches(row: GenerationRequestRow, metadata: GenerationUsageMetadata) {
  return row.generation_type === metadata.generationType
    && row.source_type === metadata.sourceType
    && row.chunk_count === metadata.chunkCount;
}

async function requestByClientId(db: D1DatabaseLike, actorKey: string, clientRequestId: string) {
  return db.prepare(`
    SELECT id, actor_key, client_request_id, generation_type, source_type, plan, usage_date,
      status, chunk_count, completed_chunks, active_chunk_index, internal_ai_requests,
      generation_source, counts_toward_quota, bonus_credit_ledger_id, bonus_credit_reserved
    FROM generation_requests
    WHERE actor_key = ? AND client_request_id = ?
  `).bind(actorKey, clientRequestId).first<GenerationRequestRow>();
}

async function usageErrorFromDatabase(db: D1DatabaseLike, actor: UsageActor, now: number, error: unknown): Promise<UsagePersistenceError> {
  const message = error instanceof Error ? error.message : String(error);
  const usage = await getUsageSummary(db, actor, now);
  if (/usage_limit_reached/i.test(message) || usage.limitReached) {
    return new UsagePersistenceError(
      `You've used today's ${usage.limit} AI generations. Your limit resets at 00:00 UTC.`,
      "usage_limit_reached",
      429,
      usage,
    );
  }
  if (/generation_rate_limit_reached|usage_atomic_guards_rate_allowed/i.test(message)) {
    return new UsagePersistenceError("You're generating too quickly. Wait a minute and try again.", "generation_rate_limited", 429, usage);
  }
  return new UsagePersistenceError("Usage tracking is temporarily unavailable. Please try again.", "usage_unavailable", 503, usage);
}

export async function reserveGenerationRequest(db: D1DatabaseLike, actor: UsageActor, rawMetadata: GenerationUsageMetadata, now = Date.now(), options: { allowBonusCredits?: boolean } = {}) {
  const metadata = validateGenerationUsageMetadata(rawMetadata);
  const allowBonusCredits = options.allowBonusCredits !== false;
  if ((metadata.sourceType === "pdf" || metadata.sourceType === "ocr") && metadata.pageCount !== null && metadata.pageCount > PLAN_LIMITS[actor.plan].maxPdfPages) {
    throw new UsagePersistenceError(`Your ${planLabel(actor.plan)} plan supports PDFs up to ${PLAN_LIMITS[actor.plan].maxPdfPages} pages. Choose a smaller PDF or compare plans.`, "pdf_plan_limit_reached", 429, await getUsageSummary(db, actor, now));
  }
  const staleBefore = now - GENERATION_RESERVATION_TIMEOUT_MS;
  const stale = await db.prepare(`
    SELECT client_request_id
    FROM generation_requests
    WHERE actor_key = ? AND status = 'reserved' AND updated_at < ?
  `).bind(actor.actorKey, staleBefore).all<{ client_request_id: string }>();
  for (const request of stale.results) await failGenerationRequest(db, actor, request.client_request_id, now);

  const existing = await requestByClientId(db, actor.actorKey, metadata.generationRequestId);
  if (existing) {
    if (!metadataMatches(existing, metadata)) {
      throw new UsagePersistenceError("This generation ID was already used for a different request.", "generation_request_conflict", 409);
    }
    if (existing.status === "succeeded") {
      throw new UsagePersistenceError("This generation was already completed.", "generation_already_completed", 409, await getUsageSummary(db, actor, now));
    }
    if (existing.status === "reserved") return existing;
  }

  const usageDate = utcUsageDate(now);
  const dailyLimit = PLAN_LIMITS[actor.plan].aiGenerationsPerDay;
  const rateWindowStart = Math.floor(now / GENERATION_RATE_LIMIT.windowMs) * GENERATION_RATE_LIMIT.windowMs;
  const requestId = existing?.id || crypto.randomUUID();
  const operationGuardId = `operation:${requestId}:${now}`;
  const rateGuardId = `rate:${requestId}:${now}`;
  const quotaGuardId = `quota:${requestId}:${now}`;
  const reserveWithBonus = async () => {
    if (!actor.userId) throw new UsagePersistenceError(`You've used today's ${dailyLimit} AI generations. Your limit resets at 00:00 UTC.`, "usage_limit_reached", 429, await getUsageSummary(db, actor, now));
    const ledger = await db.prepare(`SELECT id FROM usage_credit_ledger WHERE user_id=? AND remaining_amount-reserved_amount>0 ORDER BY created_at,id LIMIT 1`).bind(actor.userId).first<{ id: string }>();
    if (!ledger) throw new UsagePersistenceError(`You've used today's ${dailyLimit} AI generations and have no bonus credits left. Your daily limit resets at 00:00 UTC.`, "usage_limit_reached", 429, await getUsageSummary(db, actor, now));
    const bonusOperationGuardId = `bonus-operation:${requestId}:${now}`;
    const bonusRateGuardId = `bonus-rate:${requestId}:${now}`;
    const bonusQuotaGuardId = `bonus-quota:${requestId}:${now}`;
    const requestStatement = existing
      ? db.prepare(`UPDATE generation_requests SET plan=?,daily_limit=?,rate_limit=?,rate_window_start=?,usage_date=?,status='reserved',active_chunk_index=-1,bonus_credit_ledger_id=?,bonus_credit_reserved=1,updated_at=? WHERE id=? AND status='failed'`)
        .bind(actor.plan, dailyLimit, GENERATION_RATE_LIMIT.requests, rateWindowStart, usageDate, ledger.id, now, existing.id)
      : db.prepare(`INSERT INTO generation_requests (id,actor_key,client_request_id,user_id,guest_id,generation_type,source_type,plan,daily_limit,rate_limit,rate_window_start,usage_date,status,chunk_count,completed_chunks,active_chunk_index,internal_ai_requests,generation_source,counts_toward_quota,bonus_credit_ledger_id,bonus_credit_reserved,page_count,model,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'reserved',?,0,-1,0,'pending',0,?,1,?,NULL,?,?)`)
        .bind(requestId, actor.actorKey, metadata.generationRequestId, actor.userId, actor.guestId, metadata.generationType, metadata.sourceType, actor.plan, dailyLimit, GENERATION_RATE_LIMIT.requests, rateWindowStart, usageDate, metadata.chunkCount, ledger.id, metadata.pageCount, now, now);
    try {
      await db.batch([
        requestStatement,
        db.prepare(`INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed) VALUES (?,NULL,CASE WHEN changes()=1 THEN 1 ELSE 0 END)`).bind(bonusOperationGuardId),
        db.prepare(`INSERT INTO generation_rate_windows (id,actor_key,window_start,request_count,updated_at) VALUES (?,?,?,1,?) ON CONFLICT(actor_key,window_start) DO UPDATE SET request_count=request_count+1,updated_at=excluded.updated_at WHERE request_count<?`).bind(`${actor.actorKey}:${rateWindowStart}`, actor.actorKey, rateWindowStart, now, GENERATION_RATE_LIMIT.requests),
        db.prepare(`INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed) VALUES (?,CASE WHEN changes()=1 THEN 1 ELSE 0 END,NULL)`).bind(bonusRateGuardId),
        db.prepare(`UPDATE usage_credit_ledger SET reserved_amount=reserved_amount+1,updated_at=? WHERE id=? AND user_id=? AND remaining_amount-reserved_amount>0`).bind(now, ledger.id, actor.userId),
        db.prepare(`INSERT INTO usage_atomic_guards (id,rate_allowed,quota_allowed) VALUES (?,NULL,CASE WHEN changes()=1 THEN 1 ELSE 0 END)`).bind(bonusQuotaGuardId),
        db.prepare(`DELETE FROM usage_atomic_guards WHERE id IN (?,?,?)`).bind(bonusOperationGuardId, bonusRateGuardId, bonusQuotaGuardId),
      ]);
    } catch (error) {
      throw await usageErrorFromDatabase(db, actor, now, error);
    }
  };
  const beforeReservation = await getUsageSummary(db, actor, now);
  if (beforeReservation.baseRemaining === 0 && actor.userId && allowBonusCredits) await reserveWithBonus();
  else if (beforeReservation.baseRemaining === 0 && !allowBonusCredits) throw new UsagePersistenceError(`You've used today's ${dailyLimit} AI generations. Referral credits are reserved for standard study-material generation.`, "usage_limit_reached", 429, beforeReservation);
  else {
  try {
    const requestStatement = existing
      ? db.prepare(`
        UPDATE generation_requests
        SET plan = ?, daily_limit = ?, rate_limit = ?, rate_window_start = ?, usage_date = ?,
          status = 'reserved', active_chunk_index = -1, bonus_credit_ledger_id=NULL,
          bonus_credit_reserved=0, updated_at = ?
        WHERE id = ? AND status = 'failed'
      `).bind(actor.plan, dailyLimit, GENERATION_RATE_LIMIT.requests, rateWindowStart, usageDate, now, existing.id)
      : db.prepare(`
        INSERT INTO generation_requests (
          id, actor_key, client_request_id, user_id, guest_id, generation_type, source_type,
          plan, daily_limit, rate_limit, rate_window_start, usage_date, status, chunk_count,
          completed_chunks, active_chunk_index, internal_ai_requests, generation_source,
          counts_toward_quota, page_count, model, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, 0, -1, 0, 'pending', 0, ?, NULL, ?, ?)
      `).bind(
        requestId, actor.actorKey, metadata.generationRequestId, actor.userId, actor.guestId,
        metadata.generationType, metadata.sourceType, actor.plan, dailyLimit, GENERATION_RATE_LIMIT.requests,
        rateWindowStart, usageDate, metadata.chunkCount, metadata.pageCount, now, now,
      );
    await db.batch([
      requestStatement,
      db.prepare(`
        INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed)
        VALUES (?, NULL, CASE WHEN changes() = 1 THEN 1 ELSE 0 END)
      `).bind(operationGuardId),
      db.prepare(`
        INSERT INTO generation_rate_windows (id, actor_key, window_start, request_count, updated_at)
        VALUES (?, ?, ?, 1, ?)
        ON CONFLICT (actor_key, window_start) DO UPDATE SET
          request_count = request_count + 1, updated_at = excluded.updated_at
        WHERE request_count < ?
      `).bind(`${actor.actorKey}:${rateWindowStart}`, actor.actorKey, rateWindowStart, now, GENERATION_RATE_LIMIT.requests),
      db.prepare(`
        INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed)
        VALUES (?, CASE WHEN changes() = 1 THEN 1 ELSE 0 END, NULL)
      `).bind(rateGuardId),
      db.prepare(`
        INSERT INTO usage_daily_counters (id, actor_key, usage_date, plan, used_count, reserved_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, 1, ?, ?)
        ON CONFLICT (actor_key, usage_date) DO UPDATE SET
          plan = excluded.plan, reserved_count = reserved_count + 1, updated_at = excluded.updated_at
        WHERE used_count + reserved_count < ?
      `).bind(`${actor.actorKey}:${usageDate}`, actor.actorKey, usageDate, actor.plan, now, now, dailyLimit),
      db.prepare(`
        INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed)
        VALUES (?, NULL, CASE WHEN changes() = 1 THEN 1 ELSE 0 END)
      `).bind(quotaGuardId),
      db.prepare(`DELETE FROM usage_atomic_guards WHERE id IN (?, ?, ?)`)
        .bind(operationGuardId, rateGuardId, quotaGuardId),
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (actor.userId && allowBonusCredits && /usage_atomic_guards_quota_allowed|usage_limit_reached/i.test(message)) {
      await reserveWithBonus();
    } else if (/usage_atomic_guards_quota_allowed|usage_limit_reached/i.test(message)) {
      throw new UsagePersistenceError(`You've used today's ${dailyLimit} AI generations. Referral credits are reserved for standard study-material generation.`, "usage_limit_reached", 429, await getUsageSummary(db, actor, now));
    } else {
    throw await usageErrorFromDatabase(db, actor, now, error);
    }
  }
  }

  const reserved = await requestByClientId(db, actor.actorKey, metadata.generationRequestId);
  if (!reserved || reserved.status !== "reserved") throw new UsagePersistenceError("Generation could not be reserved.", "usage_unavailable", 503);
  await trackServerEvent(db, actor, "generation_started", { sourceType: analyticsSource(reserved.source_type), generationType: analyticsGeneration(reserved.generation_type) }, { dedupeKey: `generation:${reserved.id}:started`, occurredAt: now });
  return reserved;
}

export async function claimGenerationChunk(db: D1DatabaseLike, actor: UsageActor, metadata: GenerationUsageMetadata, now = Date.now()) {
  const row = await db.prepare(`
    UPDATE generation_requests
    SET active_chunk_index = ?, updated_at = ?
    WHERE actor_key = ? AND client_request_id = ? AND status = 'reserved'
      AND active_chunk_index = -1 AND completed_chunks = ? AND chunk_count = ?
    RETURNING id, actor_key, client_request_id, generation_type, source_type, plan, usage_date,
      status, chunk_count, completed_chunks, active_chunk_index, internal_ai_requests,
      generation_source, counts_toward_quota, bonus_credit_ledger_id, bonus_credit_reserved
  `).bind(metadata.chunkIndex, now, actor.actorKey, metadata.generationRequestId, metadata.chunkIndex, metadata.chunkCount).first<GenerationRequestRow>();
  if (row) return row;

  const current = await requestByClientId(db, actor.actorKey, metadata.generationRequestId);
  if (current?.active_chunk_index !== -1) {
    throw new UsagePersistenceError("This generation is already processing.", "generation_in_progress", 409);
  }
  await failGenerationRequest(db, actor, metadata.generationRequestId, now);
  throw new UsagePersistenceError("Generation sections are out of sync. Please start this generation again.", "generation_step_mismatch", 409);
}

export async function recordGenerationChunk(
  db: D1DatabaseLike,
  requestId: string,
  chunkIndex: number,
  generationSource: "ai" | "smart-fallback",
  model: string | null,
  now = Date.now(),
) {
  await db.batch([
    db.prepare(`
      INSERT INTO generation_request_chunks (id, request_id, chunk_index, generation_source, created_at)
      SELECT ?, id, ?, ?, ?
      FROM generation_requests
      WHERE id = ? AND status = 'reserved' AND active_chunk_index = ?
    `).bind(crypto.randomUUID(), chunkIndex, generationSource, now, requestId, chunkIndex),
    db.prepare(`
      UPDATE generation_requests
      SET completed_chunks = completed_chunks + 1, active_chunk_index = -1,
        internal_ai_requests = internal_ai_requests + ?,
        generation_source = CASE
          WHEN generation_source = 'pending' THEN ?
          WHEN generation_source = ? THEN generation_source
          ELSE 'mixed'
        END,
        model = COALESCE(?, model), updated_at = ?
      WHERE id = ? AND status = 'reserved' AND active_chunk_index = ?
    `).bind(generationSource === "ai" ? 1 : 0, generationSource, generationSource, model, now, requestId, chunkIndex),
  ]);
  const saved = await db.prepare(`
    SELECT completed_chunks, status, active_chunk_index
    FROM generation_requests WHERE id = ?
  `).bind(requestId).first<{ completed_chunks: number; status: string; active_chunk_index: number }>();
  if (!saved || saved.status !== "reserved" || saved.active_chunk_index !== -1 || saved.completed_chunks < chunkIndex + 1) {
    throw new UsagePersistenceError("Generation result could not be recorded.", "generation_record_conflict", 409);
  }
}

export async function failGenerationRequest(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, now = Date.now()) {
  const current = await requestByClientId(db, actor.actorKey, clientRequestId);
  if (!current || current.status !== "reserved") return;
  await db.batch([
    db.prepare(`
      UPDATE generation_requests
      SET status = 'failed', active_chunk_index = -1, updated_at = ?
      WHERE actor_key = ? AND client_request_id = ? AND status = 'reserved'
    `).bind(now, actor.actorKey, clientRequestId),
    ...(current.bonus_credit_reserved && current.bonus_credit_ledger_id ? [db.prepare(`
      UPDATE usage_credit_ledger SET reserved_amount=MAX(reserved_amount-1,0),updated_at=?
      WHERE id=? AND user_id=? AND changes()=1
    `).bind(now, current.bonus_credit_ledger_id, actor.userId)] : [db.prepare(`
      UPDATE usage_daily_counters
      SET reserved_count = MAX(reserved_count - 1, 0), updated_at = ?
      WHERE actor_key=? AND usage_date=? AND changes()=1
    `).bind(now, actor.actorKey, current.usage_date)]),
  ]);
  await trackServerEvent(db, actor, "generation_failed", { sourceType: analyticsSource(current.source_type), generationType: analyticsGeneration(current.generation_type), success: false, errorCategory: "unknown" }, { dedupeKey: `generation:${current.id}:failed`, occurredAt: now });
}

export async function completeGenerationRequest(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, now = Date.now()) {
  if (!requestIdPattern(clientRequestId)) throw new UsagePersistenceError("Generation request ID is invalid.", "invalid_generation_request", 400);
  const current = await requestByClientId(db, actor.actorKey, clientRequestId);
  if (!current) throw new UsagePersistenceError("Generation request was not found.", "generation_not_found", 404);
  if (current.status === "succeeded") return { usage: await getUsageSummary(db, actor, now), duplicate: true };
  if (current.status !== "reserved" || current.active_chunk_index !== -1 || current.completed_chunks !== current.chunk_count) {
    throw new UsagePersistenceError("Generation is not ready to complete.", "generation_not_ready", 409);
  }
  const countsTowardQuota = current.internal_ai_requests > 0;
  const quotaStatement = current.bonus_credit_reserved && current.bonus_credit_ledger_id
    ? db.prepare(`UPDATE usage_credit_ledger SET reserved_amount=MAX(reserved_amount-1,0),remaining_amount=MAX(remaining_amount-CASE WHEN ?=1 THEN 1 ELSE 0 END,0),updated_at=? WHERE id=? AND user_id=? AND changes()=1`)
      .bind(countsTowardQuota ? 1 : 0, now, current.bonus_credit_ledger_id, actor.userId)
    : db.prepare(`
      UPDATE usage_daily_counters
      SET reserved_count = MAX(reserved_count - 1, 0),
        used_count = used_count + CASE WHEN ? = 1 THEN 1 ELSE 0 END,
        plan = ?, updated_at = ?
      WHERE actor_key = ? AND usage_date = ? AND changes()=1
    `).bind(countsTowardQuota ? 1 : 0, current.plan, now, actor.actorKey, current.usage_date);
  await db.batch([
    db.prepare(`
      UPDATE generation_requests
      SET status = 'succeeded', counts_toward_quota = ?, updated_at = ?
      WHERE id = ? AND status = 'reserved' AND active_chunk_index = -1 AND completed_chunks = chunk_count
    `).bind(countsTowardQuota ? 1 : 0, now, current.id),
    quotaStatement,
    db.prepare(`
      INSERT INTO usage_events (
        id, actor_key, user_id, guest_id, request_id, generation_type, source_type,
        plan, generation_source, successful, counts_toward_quota, chunk_count,
        internal_ai_requests, page_count, model, created_at
      )
      SELECT 'usage:' || id, actor_key, user_id, guest_id, id, generation_type, source_type,
        plan, generation_source, 1, counts_toward_quota, chunk_count,
        internal_ai_requests, page_count, model, ?
      FROM generation_requests WHERE id = ? AND status = 'succeeded'
      ON CONFLICT (request_id) DO NOTHING
    `).bind(now, current.id),
  ]);
  await trackServerEvent(db, actor, "generation_completed", { sourceType: analyticsSource(current.source_type), generationType: analyticsGeneration(current.generation_type), success: true }, { dedupeKey: `generation:${current.id}:completed`, occurredAt: now });
  return { usage: await getUsageSummary(db, actor, now), duplicate: false };
}
