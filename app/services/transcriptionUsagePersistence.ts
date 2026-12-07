import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { TranscriptionUsageMetadata, TranscriptionUsageSummary } from "./usageTypes.ts";
import { MAX_LECTURE_SECONDS, MAX_TRANSCRIPTION_SEGMENT_BYTES } from "../utils/lectureRecording.ts";
import {
  PLAN_LIMITS,
  TRANSCRIPTION_RATE_LIMIT,
  TRANSCRIPTION_RESERVATION_TIMEOUT_MS,
  planLabel,
} from "../utils/planConfig.ts";
import { UsagePersistenceError, type UsageActor, utcUsageDate } from "./usagePersistence.ts";
import { trackServerEvent } from "./productAnalyticsPersistence.ts";
import { durationBucket } from "./productAnalyticsSchema.ts";

type RequestRow = {
  id: string;
  actor_key: string;
  client_request_id: string;
  plan: UsageActor["plan"];
  usage_date: string;
  status: "reserved" | "succeeded" | "failed";
  segment_count: number;
  completed_segments: number;
  active_segment_index: number;
  total_duration_seconds: number;
  total_audio_bytes: number;
  provider: string | null;
  model: string | null;
};

type CounterRow = { transcription_used_count: number; transcription_reserved_count: number };
type MonthlyCounterRow = { transcription_used_seconds: number; transcription_reserved_seconds: number };
const REQUEST_ID = /^[a-zA-Z0-9_-]{8,128}$/;
const SUPPORTED_AUDIO = new Set(["audio/webm", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg", "audio/ogg;codecs=opus"]);

function nextUtcReset(now: number) {
  const date = new Date(now);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)).toISOString();
}

export function utcUsageMonth(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 7);
}

function nextUtcMonthReset(now: number) {
  const date = new Date(now);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString();
}

export async function getTranscriptionUsageSummary(db: D1DatabaseLike, actor: UsageActor, now = Date.now()): Promise<TranscriptionUsageSummary> {
  const usageDate = utcUsageDate(now);
  const [row, monthly] = await Promise.all([db.prepare(`
    SELECT transcription_used_count, transcription_reserved_count
    FROM usage_daily_counters WHERE actor_key = ? AND usage_date = ?
  `).bind(actor.actorKey, usageDate).first<CounterRow>(), db.prepare(`
    SELECT transcription_used_seconds, transcription_reserved_seconds
    FROM usage_monthly_counters WHERE actor_key = ? AND usage_month = ?
  `).bind(actor.actorKey, utcUsageMonth(now)).first<MonthlyCounterRow>()]);
  const limit = PLAN_LIMITS[actor.plan].transcriptionsPerDay;
  const used = Number(row?.transcription_used_count ?? 0);
  const reserved = Number(row?.transcription_reserved_count ?? 0);
  const remaining = Math.max(limit - used - reserved, 0);
  const monthlyUsedSeconds = Number(monthly?.transcription_used_seconds ?? 0);
  const monthlyReservedSeconds = Number(monthly?.transcription_reserved_seconds ?? 0);
  const monthlyLimitSeconds = PLAN_LIMITS[actor.plan].transcriptionMinutesPerMonth * 60;
  const monthlyRemainingSeconds = Math.max(monthlyLimitSeconds - monthlyUsedSeconds - monthlyReservedSeconds, 0);
  return {
    plan: actor.plan,
    planLabel: planLabel(actor.plan),
    used,
    limit,
    remaining,
    reserved,
    resetAt: nextUtcReset(now),
    nearLimit: (remaining > 0 && remaining <= Math.max(1, Math.ceil(limit * 0.2))) || (monthlyRemainingSeconds > 0 && monthlyRemainingSeconds <= Math.ceil(monthlyLimitSeconds * 0.2)),
    limitReached: remaining === 0 || monthlyRemainingSeconds === 0,
    monthlyUsedSeconds,
    monthlyReservedSeconds,
    monthlyLimitSeconds,
    monthlyRemainingSeconds,
    monthlyResetAt: nextUtcMonthReset(now),
    maxDurationSeconds: PLAN_LIMITS[actor.plan].maxLectureMinutes * 60,
  };
}

export function validateTranscriptionMetadata(value: TranscriptionUsageMetadata): TranscriptionUsageMetadata {
  if (!value || !REQUEST_ID.test(value.transcriptionRequestId)) {
    throw new UsagePersistenceError("Transcription request ID is invalid.", "invalid_transcription_request", 400);
  }
  if (!Number.isInteger(value.segmentCount) || value.segmentCount < 1 || value.segmentCount > 180
    || !Number.isInteger(value.segmentIndex) || value.segmentIndex < 0 || value.segmentIndex >= value.segmentCount) {
    throw new UsagePersistenceError("Audio segment information is invalid.", "invalid_transcription_request", 400);
  }
  if (!Number.isInteger(value.durationSeconds) || value.durationSeconds < 1 || value.durationSeconds > MAX_LECTURE_SECONDS
    || !Number.isInteger(value.totalDurationSeconds) || value.totalDurationSeconds < value.durationSeconds || value.totalDurationSeconds > MAX_LECTURE_SECONDS) {
    throw new UsagePersistenceError("Lecture duration is invalid.", "invalid_transcription_request", 400);
  }
  if (!Number.isInteger(value.audioBytes) || value.audioBytes < 1 || value.audioBytes > MAX_TRANSCRIPTION_SEGMENT_BYTES) {
    throw new UsagePersistenceError("This audio segment is too large to transcribe safely.", "transcription_audio_too_large", 413);
  }
  if (!SUPPORTED_AUDIO.has(value.mimeType.toLowerCase())) {
    throw new UsagePersistenceError("This browser audio format is not supported.", "transcription_audio_unsupported", 415);
  }
  return value;
}

async function requestByClientId(db: D1DatabaseLike, actorKey: string, clientRequestId: string) {
  return db.prepare(`
    SELECT id, actor_key, client_request_id, plan, usage_date, status, segment_count,
      completed_segments, active_segment_index, total_duration_seconds, total_audio_bytes, provider, model
    FROM transcription_requests WHERE actor_key = ? AND client_request_id = ?
  `).bind(actorKey, clientRequestId).first<RequestRow>();
}

async function databaseError(db: D1DatabaseLike, actor: UsageActor, now: number, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const usage = await getTranscriptionUsageSummary(db, actor, now);
  if (/transcription-monthly-limit/i.test(message) || usage.monthlyRemainingSeconds === 0) {
    return new UsagePersistenceError(`You've used this month's ${Math.round(usage.monthlyLimitSeconds / 60)} transcription minutes. Your saved lectures remain available.`, "transcription_monthly_limit_reached", 429, usage);
  }
  if (/transcription_usage_limit/i.test(message) || usage.limitReached) {
    return new UsagePersistenceError(`You've used today's ${usage.limit} lecture transcriptions. Your limit resets at 00:00 UTC.`, "transcription_usage_limit_reached", 429, usage);
  }
  if (/transcription_rate_limit/i.test(message)) {
    return new UsagePersistenceError("You're starting recordings too quickly. Wait a minute and try again.", "transcription_rate_limited", 429, usage);
  }
  return new UsagePersistenceError("Transcription usage tracking is temporarily unavailable.", "transcription_usage_unavailable", 503, usage);
}

export async function reserveTranscriptionRequest(db: D1DatabaseLike, actor: UsageActor, raw: TranscriptionUsageMetadata, now = Date.now()) {
  const metadata = validateTranscriptionMetadata(raw);
  const maxDurationSeconds = PLAN_LIMITS[actor.plan].maxLectureMinutes * 60;
  if (metadata.totalDurationSeconds > maxDurationSeconds) {
    throw new UsagePersistenceError(`Your ${planLabel(actor.plan)} plan supports up to ${PLAN_LIMITS[actor.plan].maxLectureMinutes} minutes per lecture. Your audio has not been uploaded.`, "lecture_duration_limit_reached", 429, await getTranscriptionUsageSummary(db, actor, now));
  }
  const stale = await db.prepare(`SELECT client_request_id FROM transcription_requests WHERE actor_key = ? AND status = 'reserved' AND updated_at < ?`)
    .bind(actor.actorKey, now - TRANSCRIPTION_RESERVATION_TIMEOUT_MS).all<{ client_request_id: string }>();
  for (const request of stale.results) await failTranscriptionRequest(db, actor, request.client_request_id, now);

  const existing = await requestByClientId(db, actor.actorKey, metadata.transcriptionRequestId);
  if (existing) {
    if (existing.segment_count !== metadata.segmentCount || existing.total_duration_seconds !== metadata.totalDurationSeconds) {
      throw new UsagePersistenceError("This transcription ID belongs to different audio.", "transcription_request_conflict", 409);
    }
    if (existing.status === "succeeded") throw new UsagePersistenceError("This lecture was already transcribed.", "transcription_already_completed", 409, await getTranscriptionUsageSummary(db, actor, now));
    if (existing.status === "reserved") return existing;
  }

  const usageDate = utcUsageDate(now);
  const usageMonth = utcUsageMonth(now);
  const dailyLimit = PLAN_LIMITS[actor.plan].transcriptionsPerDay;
  const monthlyLimitSeconds = PLAN_LIMITS[actor.plan].transcriptionMinutesPerMonth * 60;
  const windowStart = Math.floor(now / TRANSCRIPTION_RATE_LIMIT.windowMs) * TRANSCRIPTION_RATE_LIMIT.windowMs;
  const requestId = existing?.id ?? crypto.randomUUID();
  const operationGuard = `transcription-operation:${requestId}:${now}`;
  const rateGuard = `transcription-rate:${requestId}:${now}`;
  const quotaGuard = `transcription-quota:${requestId}:${now}`;
  const monthlyQuotaGuard = `transcription-monthly-limit:${requestId}:${now}`;
  const requestStatement = existing
    ? db.prepare(`UPDATE transcription_requests SET plan = ?, daily_limit = ?, usage_date = ?, status = 'reserved', active_segment_index = -1, updated_at = ? WHERE id = ? AND status = 'failed'`)
      .bind(actor.plan, dailyLimit, usageDate, now, existing.id)
    : db.prepare(`
      INSERT INTO transcription_requests (id, actor_key, client_request_id, user_id, guest_id, plan, daily_limit, usage_date, status, segment_count, completed_segments, active_segment_index, total_duration_seconds, total_audio_bytes, provider, model, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, 0, -1, ?, 0, NULL, NULL, ?, ?)
    `).bind(requestId, actor.actorKey, metadata.transcriptionRequestId, actor.userId, actor.guestId, actor.plan, dailyLimit, usageDate, metadata.segmentCount, metadata.totalDurationSeconds, now, now);
  try {
    await db.batch([
      requestStatement,
      db.prepare(`INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed) VALUES (?, NULL, CASE WHEN changes() = 1 THEN 1 ELSE 0 END)`).bind(operationGuard),
      db.prepare(`
        INSERT INTO transcription_rate_windows (id, actor_key, window_start, request_count, updated_at)
        VALUES (?, ?, ?, 1, ?)
        ON CONFLICT (actor_key, window_start) DO UPDATE SET request_count = request_count + 1, updated_at = excluded.updated_at
        WHERE request_count < ?
      `).bind(`${actor.actorKey}:${windowStart}`, actor.actorKey, windowStart, now, TRANSCRIPTION_RATE_LIMIT.requests),
      db.prepare(`INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed) VALUES (?, CASE WHEN changes() = 1 THEN 1 ELSE 0 END, NULL)`).bind(rateGuard),
      db.prepare(`
        INSERT INTO usage_daily_counters (id, actor_key, usage_date, plan, used_count, reserved_count, transcription_used_count, transcription_reserved_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, 0, 0, 1, ?, ?)
        ON CONFLICT (actor_key, usage_date) DO UPDATE SET plan = excluded.plan, transcription_reserved_count = transcription_reserved_count + 1, updated_at = excluded.updated_at
        WHERE transcription_used_count + transcription_reserved_count < ?
      `).bind(`${actor.actorKey}:${usageDate}`, actor.actorKey, usageDate, actor.plan, now, now, dailyLimit),
      db.prepare(`INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed) VALUES (?, NULL, CASE WHEN changes() = 1 THEN 1 ELSE 0 END)`).bind(quotaGuard),
      db.prepare(`
        INSERT INTO usage_monthly_counters (id, actor_key, usage_month, plan, transcription_used_seconds, transcription_reserved_seconds, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, ?, ?, ?)
        ON CONFLICT (actor_key, usage_month) DO UPDATE SET plan = excluded.plan,
          transcription_reserved_seconds = transcription_reserved_seconds + excluded.transcription_reserved_seconds,
          updated_at = excluded.updated_at
        WHERE transcription_used_seconds + transcription_reserved_seconds + excluded.transcription_reserved_seconds <= ?
      `).bind(`${actor.actorKey}:${usageMonth}`, actor.actorKey, usageMonth, actor.plan, metadata.totalDurationSeconds, now, now, monthlyLimitSeconds),
      db.prepare(`INSERT INTO usage_atomic_guards (id, rate_allowed, quota_allowed) VALUES (?, NULL, CASE WHEN changes() = 1 THEN 1 ELSE 0 END)`).bind(monthlyQuotaGuard),
      db.prepare(`DELETE FROM usage_atomic_guards WHERE id IN (?, ?, ?, ?)`).bind(operationGuard, rateGuard, quotaGuard, monthlyQuotaGuard),
    ]);
  } catch (error) {
    throw await databaseError(db, actor, now, error);
  }
  const row = await requestByClientId(db, actor.actorKey, metadata.transcriptionRequestId);
  if (!row || row.status !== "reserved") throw new UsagePersistenceError("Transcription could not be reserved.", "transcription_usage_unavailable", 503);
  await trackServerEvent(db, actor, "transcription_started", { sourceType: "lecture", generationType: "transcription", durationBucket: durationBucket(row.total_duration_seconds) }, { dedupeKey: `transcription:${row.id}:started`, occurredAt: now });
  return row;
}

export async function claimTranscriptionSegment(db: D1DatabaseLike, actor: UsageActor, metadata: TranscriptionUsageMetadata, now = Date.now()) {
  const row = await db.prepare(`
    UPDATE transcription_requests SET active_segment_index = ?, updated_at = ?
    WHERE actor_key = ? AND client_request_id = ? AND status = 'reserved'
      AND active_segment_index = -1 AND completed_segments = ? AND segment_count = ?
    RETURNING id, actor_key, client_request_id, plan, usage_date, status, segment_count,
      completed_segments, active_segment_index, total_duration_seconds, total_audio_bytes, provider, model
  `).bind(metadata.segmentIndex, now, actor.actorKey, metadata.transcriptionRequestId, metadata.segmentIndex, metadata.segmentCount).first<RequestRow>();
  if (row) return row;
  const current = await requestByClientId(db, actor.actorKey, metadata.transcriptionRequestId);
  if (current?.active_segment_index !== -1) throw new UsagePersistenceError("This audio segment is already processing.", "transcription_in_progress", 409);
  throw new UsagePersistenceError("Audio segments are out of sync. Start the transcription again.", "transcription_step_mismatch", 409);
}

export async function recordTranscriptionSegment(db: D1DatabaseLike, requestId: string, metadata: TranscriptionUsageMetadata, provider: string, model: string, now = Date.now()) {
  await db.batch([
    db.prepare(`
      INSERT INTO transcription_request_segments (id, request_id, segment_index, duration_seconds, audio_bytes, mime_type, created_at)
      SELECT ?, id, ?, ?, ?, ?, ? FROM transcription_requests
      WHERE id = ? AND status = 'reserved' AND active_segment_index = ?
    `).bind(crypto.randomUUID(), metadata.segmentIndex, metadata.durationSeconds, metadata.audioBytes, metadata.mimeType, now, requestId, metadata.segmentIndex),
    db.prepare(`
      UPDATE transcription_requests SET completed_segments = completed_segments + 1, active_segment_index = -1,
        total_audio_bytes = total_audio_bytes + ?, provider = ?, model = ?, updated_at = ?
      WHERE id = ? AND status = 'reserved' AND active_segment_index = ?
    `).bind(metadata.audioBytes, provider, model, now, requestId, metadata.segmentIndex),
  ]);
}

export async function failTranscriptionRequest(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, now = Date.now()) {
  const current = await requestByClientId(db, actor.actorKey, clientRequestId);
  if (!current || current.status !== "reserved") return;
  await db.batch([
    db.prepare(`UPDATE transcription_requests SET status = 'failed', active_segment_index = -1, updated_at = ? WHERE id = ? AND status = 'reserved'`).bind(now, current.id),
    db.prepare(`UPDATE usage_daily_counters SET transcription_reserved_count = MAX(transcription_reserved_count - 1, 0), updated_at = ? WHERE actor_key = ? AND usage_date = ?`).bind(now, actor.actorKey, current.usage_date),
    db.prepare(`UPDATE usage_monthly_counters SET transcription_reserved_seconds = MAX(transcription_reserved_seconds - ?, 0), updated_at = ? WHERE actor_key = ? AND usage_month = ?`).bind(current.total_duration_seconds, now, actor.actorKey, current.usage_date.slice(0, 7)),
  ]);
  await trackServerEvent(db, actor, "transcription_failed", { sourceType: "lecture", generationType: "transcription", durationBucket: durationBucket(current.total_duration_seconds), success: false, errorCategory: "transcription_error" }, { dedupeKey: `transcription:${current.id}:failed`, occurredAt: now });
}

export async function completeTranscriptionRequest(db: D1DatabaseLike, actor: UsageActor, clientRequestId: string, now = Date.now()) {
  const current = await requestByClientId(db, actor.actorKey, clientRequestId);
  if (!current) throw new UsagePersistenceError("Transcription request was not found.", "transcription_not_found", 404);
  if (current.status === "succeeded") return { usage: await getTranscriptionUsageSummary(db, actor, now), duplicate: true };
  if (current.status !== "reserved" || current.completed_segments !== current.segment_count || current.active_segment_index !== -1 || !current.provider || !current.model) {
    throw new UsagePersistenceError("Transcription is not complete yet.", "transcription_incomplete", 409);
  }
  await db.batch([
    db.prepare(`UPDATE transcription_requests SET status = 'succeeded', updated_at = ? WHERE id = ? AND status = 'reserved'`).bind(now, current.id),
    db.prepare(`UPDATE usage_daily_counters SET transcription_reserved_count = MAX(transcription_reserved_count - 1, 0), transcription_used_count = transcription_used_count + 1, updated_at = ? WHERE actor_key = ? AND usage_date = ?`).bind(now, actor.actorKey, current.usage_date),
    db.prepare(`UPDATE usage_monthly_counters SET transcription_reserved_seconds = MAX(transcription_reserved_seconds - ?, 0), transcription_used_seconds = transcription_used_seconds + ?, updated_at = ? WHERE actor_key = ? AND usage_month = ?`).bind(current.total_duration_seconds, current.total_duration_seconds, now, actor.actorKey, current.usage_date.slice(0, 7)),
    db.prepare(`
      INSERT INTO transcription_usage_events (id, actor_key, user_id, guest_id, request_id, plan, successful, segment_count, duration_seconds, audio_bytes, provider, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), actor.actorKey, actor.userId, actor.guestId, current.id, current.plan, current.segment_count, current.total_duration_seconds, current.total_audio_bytes, current.provider, current.model, now),
  ]);
  await trackServerEvent(db, actor, "transcription_completed", { sourceType: "lecture", generationType: "transcription", durationBucket: durationBucket(current.total_duration_seconds), success: true }, { dedupeKey: `transcription:${current.id}:completed`, occurredAt: now });
  return { usage: await getTranscriptionUsageSummary(db, actor, now), duplicate: false };
}
