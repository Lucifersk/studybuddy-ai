import type { SaveStudySetInput } from "./studyPersistence";

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(body.error || "The save request failed.");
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
