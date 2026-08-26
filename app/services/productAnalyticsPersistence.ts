import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { UsageActor } from "./usagePersistence.ts";
import { sanitizeAnalyticsProperties } from "./productAnalyticsSchema.ts";
import type { AnalyticsEventInput, AnalyticsSourceType, ProductAnalyticsEventName, SafeAnalyticsProperties } from "./productAnalyticsTypes.ts";
import { experimentContextForOutcome, linkExperimentAssignments, recordExperimentExposure } from "./experimentPersistence.ts";

export type AnalyticsEnvironment = "development" | "preview" | "production";
export type AnalyticsEventSource = "client" | "server";

export type AnalyticsCapture = {
  actor: UsageActor;
  eventName: ProductAnalyticsEventName;
  properties?: SafeAnalyticsProperties;
  eventSource: AnalyticsEventSource;
  occurredAt?: number;
  dedupeKey?: string;
};

export interface AnalyticsProvider {
  capture(db: D1DatabaseLike, event: AnalyticsCapture): Promise<{ recorded: boolean }>;
  linkIdentity(db: D1DatabaseLike, guestId: string, userId: string, now?: number): Promise<{ linked: boolean }>;
}

function analyticsEnvironment(): AnalyticsEnvironment {
  const configured = process.env.BUDDY_ANALYTICS_ENV;
  if (configured === "production" || configured === "preview" || configured === "development") return configured;
  if (process.env.NODE_ENV !== "production") return "development";
  return "production";
}

function legacySource(source: AnalyticsSourceType | undefined) {
  return source === "manual_notes" ? "manual" : source === "ocr_pdf" ? "ocr" : source ?? null;
}

function legacyMode(properties: SafeAnalyticsProperties) {
  if (properties.generationType === "lecture_notes") return "lecture-notes";
  if (properties.generationType === "transcription") return "transcription";
  if (properties.generationType === "flashcards" || properties.studyType === "flashcards") return "flashcards";
  if (properties.generationType === "quiz" || properties.studyType === "quiz") return "quiz";
  return null;
}

const LEGACY_PROJECTION: Partial<Record<ProductAnalyticsEventName, string>> = {
  landing_viewed: "onboarding_started",
  source_selected: "source_selected",
  first_source_added: "first_source_added",
  generation_started: "first_generation_started",
  first_generation_completed: "first_generation_completed",
  study_session_started: "first_study_session_started",
  first_study_session_completed: "first_study_session_completed",
  first_value_reached: "first_value_reached",
  signup_prompt_shown: "signup_prompt_shown",
  signup_completed_after_value: "signup_completed_after_value",
};

async function projectLegacyMilestone(db: D1DatabaseLike, event: AnalyticsCapture, properties: SafeAnalyticsProperties, now: number) {
  const eventName = LEGACY_PROJECTION[event.eventName];
  if (!eventName) return;
  await db.prepare(`INSERT OR IGNORE INTO product_events
    (id,actor_key,user_id,guest_id,event_name,source_type,study_mode,plan,event_context,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), event.actor.actorKey, event.actor.userId, event.actor.guestId, eventName, legacySource(properties.sourceType), legacyMode(properties), event.actor.plan, properties.eventContext ?? null, now).run();
}

async function insertCanonical(db: D1DatabaseLike, event: AnalyticsCapture) {
  const receivedAt = Date.now();
  const occurredAt = event.occurredAt ?? receivedAt;
  const experimentContext = event.eventName === "experiment_exposed" ? {} : await experimentContextForOutcome(db, event.actor, event.eventName, occurredAt);
  const properties = sanitizeAnalyticsProperties(event.eventName, { ...event.properties, ...experimentContext, plan: event.actor.plan });
  const environment = analyticsEnvironment();
  const dedupeKey = event.dedupeKey ?? `${environment}:${event.eventSource}:${event.actor.actorKey}:${event.eventName}:${crypto.randomUUID()}`;
  const result = await db.prepare(`INSERT OR IGNORE INTO analytics_events
    (id,dedupe_key,actor_key,user_id,guest_id,event_name,event_version,event_source,environment,plan,source_type,generation_type,properties_json,occurred_at,received_at)
    VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), dedupeKey, event.actor.actorKey, event.actor.userId, event.actor.guestId, event.eventName, event.eventSource, environment, event.actor.plan, properties.sourceType ?? null, properties.generationType ?? null, JSON.stringify(properties), occurredAt, receivedAt).run() as { meta?: { changes?: number } };
  const recorded = Number(result?.meta?.changes ?? 0) > 0;
  if (recorded) await projectLegacyMilestone(db, event, properties, occurredAt);
  return { recorded, properties, occurredAt };
}

async function deriveMilestones(db: D1DatabaseLike, event: AnalyticsCapture, properties: SafeAnalyticsProperties, occurredAt: number) {
  const base = { actor: event.actor, properties, eventSource: "server" as const, occurredAt };
  const meaningful = ["generation_completed", "transcription_completed", "study_session_completed", "flashcard_session_completed", "quiz_completed", "review_completed", "adaptive_practice_completed", "smart_review_completed"].includes(event.eventName);
  if (meaningful) {
    const dayStart = Date.parse(`${new Date(occurredAt).toISOString().slice(0, 10)}T00:00:00.000Z`);
    const priorValue = await db.prepare("SELECT 1 found FROM analytics_events WHERE actor_key=? AND event_name='first_value_reached' AND occurred_at<? LIMIT 1").bind(event.actor.actorKey, dayStart).first<{ found: number }>();
    if (priorValue) await insertCanonical(db, { ...base, eventName: "meaningful_study_return", dedupeKey: `return:${event.actor.actorKey}:${new Date(occurredAt).toISOString().slice(0, 10)}` });
  }
  if (event.eventName === "generation_completed" || event.eventName === "transcription_completed") {
    await insertCanonical(db, { ...base, eventName: "first_generation_completed", dedupeKey: `milestone:${event.actor.actorKey}:first_generation_completed` });
    await insertCanonical(db, { ...base, eventName: "first_value_reached", dedupeKey: `milestone:${event.actor.actorKey}:first_value_reached` });
  }
  if (["study_session_completed", "flashcard_session_completed", "quiz_completed", "review_completed", "adaptive_practice_completed", "smart_review_completed"].includes(event.eventName)) {
    if (event.eventName !== "study_session_completed") await insertCanonical(db, { ...base, eventName: "study_session_completed", dedupeKey: `${event.dedupeKey ?? crypto.randomUUID()}:study_session_completed` });
    await insertCanonical(db, { ...base, eventName: "first_study_session_completed", dedupeKey: `milestone:${event.actor.actorKey}:first_study_session_completed` });
  }
}

export const d1AnalyticsProvider: AnalyticsProvider = {
  async capture(db, event) {
    const saved = await insertCanonical(db, event);
    if (saved.recorded) await deriveMilestones(db, event, saved.properties, saved.occurredAt);
    return { recorded: saved.recorded };
  },
  async linkIdentity(db, guestId, userId, now = Date.now()) {
    if (!/^[a-f0-9-]{36}$/i.test(guestId) || !userId) return { linked: false };
    const result = await db.prepare("INSERT OR IGNORE INTO analytics_identity_links (guest_id,user_id,linked_at) VALUES (?,?,?)")
      .bind(guestId, userId, now).run() as { meta?: { changes?: number } };
    return { linked: Number(result?.meta?.changes ?? 0) > 0 };
  },
};

export async function trackServerEvent(db: D1DatabaseLike, actor: UsageActor, eventName: ProductAnalyticsEventName, properties: SafeAnalyticsProperties = {}, options: { occurredAt?: number; dedupeKey?: string } = {}) {
  try {
    return await d1AnalyticsProvider.capture(db, { actor, eventName, properties, eventSource: "server", ...options });
  } catch {
    return { recorded: false };
  }
}

export async function ingestClientEvent(db: D1DatabaseLike, actor: UsageActor, input: AnalyticsEventInput, options: { priorGuestId?: string | null } = {}) {
  try {
    if (input.eventName === "experiment_exposed") {
      const exposure = await recordExperimentExposure(db, actor, input.properties, { priorGuestId: options.priorGuestId, occurredAt: input.occurredAt });
      if (!exposure) return { recorded: false };
      return await d1AnalyticsProvider.capture(db, { actor, eventName: input.eventName, properties: exposure.properties, eventSource: "client", occurredAt: input.occurredAt, dedupeKey: exposure.dedupeKey });
    }
    return await d1AnalyticsProvider.capture(db, { actor, eventName: input.eventName, properties: input.properties, eventSource: "client", occurredAt: input.occurredAt, dedupeKey: `client:${input.eventId}` });
  } catch {
    return { recorded: false };
  }
}

export async function linkGuestToUser(db: D1DatabaseLike, actor: UsageActor, guestId: string, now = Date.now()) {
  if (!actor.userId) return { linked: false };
  try {
    const linked = await d1AnalyticsProvider.linkIdentity(db, guestId, actor.userId, now);
    if (linked.linked) {
      await linkExperimentAssignments(db, guestId, actor, now);
      await trackServerEvent(db, actor, "signup_completed", {}, { dedupeKey: `signup:${actor.userId}`, occurredAt: now });
    }
    return linked;
  } catch {
    return { linked: false };
  }
}
