import type { SaveStudySetInput } from "./studyPersistence";
import type { DashboardData, ReviewSession, SavedQuizAttempt, SavedStudySet } from "./dashboardTypes";
import type { ReviewRating } from "../types";
import type { OnboardingSummary, StudyLevel } from "./onboardingPersistence";

export class PersistenceRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PersistenceRequestError";
    this.status = status;
  }
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new PersistenceRequestError(body.error || "The save request failed.", response.status);
  return body;
}

export async function saveStudySetRequest(payload: SaveStudySetInput) {
  const response = await fetch("/api/study-sets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return responseJson<{ studySetId: string; savedAt: number; duplicate: boolean }>(response);
}

export async function saveQuizAttemptRequest(payload: { studySetId: string; clientAttemptKey: string; answers: number[]; planTaskId?: string | null }) {
  const response = await fetch("/api/quiz-attempts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return responseJson<{ attemptId: string; score: number; totalQuestions: number; percentage: number; completedAt: number; duplicate: boolean }>(response);
}

export async function updateStudyPlanTaskRequest(id: string, status: "completed" | "skipped" | "pending") {
  const response = await fetch(`/api/study-plan/tasks/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  return responseJson<{ taskId: string; status: string }>(response);
}

export async function loadDashboardRequest() {
  const timezoneOffset = new Date().getTimezoneOffset();
  return responseJson<DashboardData>(await fetch(`/api/dashboard?timezoneOffset=${timezoneOffset}`, { cache: "no-store" }));
}

export async function loadOnboardingRequest() {
  return responseJson<{ onboarding: OnboardingSummary }>(await fetch("/api/onboarding", { cache: "no-store" }));
}

export async function saveOnboardingPreferencesRequest(payload: { studyLevel: StudyLevel | null; subject: string | null; dismissed: boolean }) {
  return responseJson<{ onboarding: OnboardingSummary }>(await fetch("/api/onboarding", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }));
}

export async function loadReviewSessionRequest(studySetId: string | null, sessionLimit = 50) {
  const query = new URLSearchParams({ timezoneOffset: String(new Date().getTimezoneOffset()) });
  if (studySetId) query.set("studySetId", studySetId);
  query.set("limit", String(Math.max(1, Math.min(50, Math.trunc(sessionLimit)))));
  return responseJson<ReviewSession>(await fetch(`/api/reviews?${query}`, { cache: "no-store" }));
}

export async function saveFlashcardReviewRequest(payload: { flashcardId: string; clientReviewKey: string; rating: ReviewRating }) {
  const response = await fetch("/api/reviews", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return responseJson<{ eventId: string; flashcardId: string; rating: ReviewRating; previousIntervalDays: number; newIntervalDays: number; reviewedAt: number; nextReviewAt?: number; duplicate: boolean }>(response);
}

export async function loadStudySetRequest(id: string) {
  return responseJson<SavedStudySet>(await fetch(`/api/study-sets/${encodeURIComponent(id)}`, { cache: "no-store" }));
}

export async function loadQuizAttemptRequest(id: string) {
  return responseJson<SavedQuizAttempt>(await fetch(`/api/quiz-attempts/${encodeURIComponent(id)}`, { cache: "no-store" }));
}

export async function renameStudySetRequest(id: string, title: string) {
  const response = await fetch(`/api/study-sets/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  return responseJson<{ studySetId: string; title: string; updatedAt: number }>(response);
}

export async function deleteStudySetRequest(id: string) {
  const response = await fetch(`/api/study-sets/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new PersistenceRequestError(body.error || "We couldn't delete this study set.", response.status);
  }
}

export type PublicShareStatus = { active: boolean; publicPath: string | null; createdAt: number | null };

export async function loadPublicShareStatusRequest(id: string) {
  return responseJson<PublicShareStatus>(await fetch(`/api/study-sets/${encodeURIComponent(id)}/share`, { cache: "no-store" }));
}

export async function createPublicShareRequest(id: string) {
  return responseJson<PublicShareStatus>(await fetch(`/api/study-sets/${encodeURIComponent(id)}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmPublic: true }) }));
}

export async function revokePublicShareRequest(id: string) {
  const response = await fetch(`/api/study-sets/${encodeURIComponent(id)}/share`, { method: "DELETE" });
  if (!response.ok) await responseJson(response);
}
