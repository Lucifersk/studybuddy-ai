import type { OnboardingSourceType, OnboardingStudyMode, ProductEventName } from "../services/onboardingPersistence";

type SafeProductMetadata = {
  sourceType?: OnboardingSourceType;
  studyMode?: OnboardingStudyMode;
};

export function trackProductEvent(eventName: ProductEventName, metadata: SafeProductMetadata = {}) {
  const payload = {
    eventName,
    sourceType: metadata.sourceType ?? null,
    studyMode: metadata.studyMode ?? null,
  };
  void fetch("/api/onboarding/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => undefined);
}
