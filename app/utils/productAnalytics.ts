import type { OnboardingSourceType, OnboardingStudyMode, ProductEventContext, ProductEventName } from "../services/onboardingPersistence";
import type { PlanType } from "./planConfig";

type SafeProductMetadata = {
  sourceType?: OnboardingSourceType;
  studyMode?: OnboardingStudyMode;
  plan?: PlanType;
  eventContext?: ProductEventContext;
};

export function trackProductEvent(eventName: ProductEventName, metadata: SafeProductMetadata = {}) {
  const payload = {
    eventName,
    sourceType: metadata.sourceType ?? null,
    studyMode: metadata.studyMode ?? null,
    plan: metadata.plan ?? null,
    eventContext: metadata.eventContext ?? null,
  };
  void fetch("/api/onboarding/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => undefined);
}
