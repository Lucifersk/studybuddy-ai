import type { SaveStudySetInput } from "./studyPersistence";
import type { DashboardData, SavedQuizAttempt, SavedStudySet } from "./dashboardTypes";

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

export async function saveQuizAttemptRequest(payload: { studySetId: string; clientAttemptKey: string; answers: number[] }) {
  const response = await fetch("/api/quiz-attempts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return responseJson<{ attemptId: string; score: number; totalQuestions: number; percentage: number; completedAt: number; duplicate: boolean }>(response);
}

export async function loadDashboardRequest() {
  return responseJson<DashboardData>(await fetch("/api/dashboard", { cache: "no-store" }));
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
