import type { OnboardingSourceType, OnboardingStudyMode, ProductEventContext } from "../services/onboardingPersistence";
import type { ProductAnalyticsEventName, SafeAnalyticsProperties, TrackableProductEventName } from "../services/productAnalyticsTypes";
import type { PlanType } from "./planConfig";

type SafeProductMetadata = Omit<SafeAnalyticsProperties, "sourceType" | "eventContext"> & {
  sourceType?: OnboardingSourceType | SafeAnalyticsProperties["sourceType"];
  studyMode?: OnboardingStudyMode;
  plan?: PlanType;
  eventContext?: ProductEventContext | SafeAnalyticsProperties["eventContext"];
};

const LEGACY_MAP: Partial<Record<TrackableProductEventName, ProductAnalyticsEventName>> = {
  onboarding_started: "landing_viewed", first_generation_started: "generation_started",
  first_generation_completed: "first_generation_completed", first_study_session_started: "study_session_started",
  first_study_session_completed: "first_study_session_completed", daily_review_started: "review_started",
  daily_review_completed: "review_completed", mistake_review_started: "smart_review_started",
  returning_user_opened: "returned_to_app",
};
const TRUSTED_SERVER_EVENTS = new Set<ProductAnalyticsEventName>(["first_generation_completed", "first_study_session_completed", "first_value_reached", "generation_completed", "quiz_completed", "adaptive_practice_completed", "ask_buddy_response_completed"]);

function canonicalSource(source: SafeProductMetadata["sourceType"]): SafeAnalyticsProperties["sourceType"] {
  return source === "manual" ? "manual_notes" : source === "ocr" ? "ocr_pdf" : source;
}

function generationType(mode: SafeProductMetadata["studyMode"]): SafeAnalyticsProperties["generationType"] {
  return mode === "lecture-notes" ? "lecture_notes" : mode === "transcription" ? "transcription" : mode;
}

function studyType(mode: SafeProductMetadata["studyMode"]): SafeAnalyticsProperties["studyType"] {
  return mode === "flashcards" || mode === "quiz" ? mode : undefined;
}

function disabled() {
  if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") return true;
  if (typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return true;
  try { return localStorage.getItem("buddy-ai:analytics-disabled") === "1"; } catch { return false; }
}

const EXPOSURE_KEYS = new Set<string>();

function deviceType(): SafeAnalyticsProperties["deviceType"] {
  if (typeof window === "undefined") return undefined;
  return window.innerWidth < 640 ? "mobile" : window.innerWidth < 1024 ? "tablet" : "desktop";
}

export function trackProductEvent(eventName: TrackableProductEventName, metadata: SafeProductMetadata = {}) {
  if (disabled()) return;
  const canonicalName = eventName === "first_study_session_completed"
    ? metadata.studyMode === "flashcards" ? "flashcard_session_completed" : "study_session_completed"
    : LEGACY_MAP[eventName] ?? eventName as ProductAnalyticsEventName;
  if (TRUSTED_SERVER_EVENTS.has(canonicalName)) return;
  const properties: SafeAnalyticsProperties = {
    ...metadata,
    sourceType: canonicalSource(metadata.sourceType),
    generationType: metadata.generationType ?? generationType(metadata.studyMode),
    studyType: metadata.studyType ?? studyType(metadata.studyMode),
    deviceType: metadata.deviceType ?? deviceType(),
    platform: "web",
  };
  delete (properties as SafeProductMetadata).studyMode;
  const payload = { eventName: canonicalName, properties, eventId: crypto.randomUUID(), occurredAt: Date.now() };
  void fetch("/api/analytics/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => undefined);
}

export function trackExperimentExposure(assignment: { experimentId: string; variant: string; surface: NonNullable<SafeAnalyticsProperties["experimentSurface"]>; shouldExpose: boolean }) {
  if (!assignment.shouldExpose || disabled()) return;
  const key = `${assignment.experimentId}:${assignment.surface}`;
  if (EXPOSURE_KEYS.has(key)) return;
  EXPOSURE_KEYS.add(key);
  trackProductEvent("experiment_exposed", { experimentId: assignment.experimentId, variant: assignment.variant, experimentSurface: assignment.surface });
}
