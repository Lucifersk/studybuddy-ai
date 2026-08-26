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
const ACQUISITION_KEY = "buddy-ai:acquisition-v1";
const ACQUISITION_TTL = 7 * 24 * 60 * 60 * 1000;

function safeCampaignValue(value: string | null) {
  if (!value) return undefined;
  const clean = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64);
  return clean || undefined;
}

function acquisitionContext(): Pick<SafeAnalyticsProperties, "acquisitionSource" | "utmSource" | "utmMedium" | "utmCampaign"> {
  if (typeof window === "undefined") return {};
  try {
    const query = new URLSearchParams(window.location.search);
    const incoming = { utmSource: safeCampaignValue(query.get("utm_source")), utmMedium: safeCampaignValue(query.get("utm_medium")), utmCampaign: safeCampaignValue(query.get("utm_campaign")) };
    const hasCampaign = Boolean(incoming.utmSource || incoming.utmMedium || incoming.utmCampaign);
    if (hasCampaign) {
      const saved = { ...incoming, acquisitionSource: "campaign" as const, expiresAt: Date.now() + ACQUISITION_TTL };
      localStorage.setItem(ACQUISITION_KEY, JSON.stringify(saved));
      return saved;
    }
    const stored = JSON.parse(localStorage.getItem(ACQUISITION_KEY) || "null") as (Pick<SafeAnalyticsProperties, "acquisitionSource" | "utmSource" | "utmMedium" | "utmCampaign"> & { expiresAt?: number }) | null;
    if (stored?.expiresAt && stored.expiresAt > Date.now()) return { acquisitionSource: stored.acquisitionSource, utmSource: stored.utmSource, utmMedium: stored.utmMedium, utmCampaign: stored.utmCampaign };
    if (stored) localStorage.removeItem(ACQUISITION_KEY);
    const referrer = document.referrer ? new URL(document.referrer) : null;
    if (!referrer || referrer.origin === window.location.origin) return { acquisitionSource: "direct" };
    return { acquisitionSource: /(^|\.)google\.|(^|\.)bing\.|(^|\.)duckduckgo\./i.test(referrer.hostname) ? "search" : "referral" };
  } catch { return { acquisitionSource: "direct" }; }
}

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
  const marketing = canonicalName.startsWith("marketing_") || canonicalName.startsWith("seo_tool_") || canonicalName.startsWith("public_share_") ? acquisitionContext() : {};
  const properties: SafeAnalyticsProperties = {
    ...marketing,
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
