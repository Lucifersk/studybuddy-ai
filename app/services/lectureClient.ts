import type { SavedLecture, SavedLectureDetail } from "./lecturePersistence";
import type { LectureNotesDepth, LectureNotesDocument, SavedLectureNotes } from "./lectureNotesTypes";
import type { LectureStudyFocus, LectureStudyGenerationResult } from "./lectureStudyTypes";
import type { LectureChapterCollection, LectureTranscriptSegmentInput } from "./lectureChapterTypes";
import type { LectureConversationDetail, LectureConversationSummary, LectureTutorBootstrap, LectureTutorReply, LectureTutorScope, LectureTutorIndexStatus } from "./lectureTutorTypes";
import type { SavedStudySet } from "./dashboardTypes";
import type { Flashcard, GenerationSettings, QuizQuestion, StudyMode } from "../types";
import type { TranscriptionUsageMetadata, TranscriptionUsageSummary, UsageSummary } from "./usageTypes";
import { audioExtension } from "../utils/lectureRecording";
import { PersistenceRequestError } from "./studyPersistenceClient";

type ErrorBody = { error?: string; message?: string; code?: string; usage?: UsageSummary };

export class TranscriptionRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly usage?: UsageSummary;
  constructor(message: string, status: number, code: string, usage?: UsageSummary) {
    super(message); this.name = "TranscriptionRequestError"; this.status = status; this.code = code; this.usage = usage;
  }
}

async function json<T>(response: Response) {
  const body = await response.json().catch(() => ({})) as T & ErrorBody;
  if (!response.ok) {
    const message = body.message || body.error || (response.status === 413
      ? "This audio upload is too large for the server. Your recording is still in this tab; retry after the app update."
      : "The request failed.");
    throw new TranscriptionRequestError(message, response.status, body.code || (response.status === 413 ? "transcription_audio_too_large" : "request_failed"), body.usage);
  }
  return body;
}

export async function loadTranscriptionUsage() {
  return (await json<{ usage: TranscriptionUsageSummary }>(await fetch("/api/usage/transcriptions", { cache: "no-store" }))).usage;
}

export async function loadLectureChatUsage() {
  return (await json<{ usage: UsageSummary }>(await fetch("/api/usage/lecture-chat", { cache: "no-store" }))).usage;
}

export async function transcribeAudioSegment(audio: Blob, metadata: Omit<TranscriptionUsageMetadata, "audioBytes" | "mimeType">) {
  const form = new FormData();
  form.append("audio", audio, `lecture-${metadata.segmentIndex + 1}.${audioExtension(audio.type)}`);
  Object.entries(metadata).forEach(([key, value]) => form.append(key, String(value)));
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 130_000);
  try {
    return await json<{ text: string; segmentIndex: number }>(await fetch("/api/transcribe", { method: "POST", body: form, signal: controller.signal }));
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new TranscriptionRequestError("Transcription timed out. Retry while this tab remains open.", 408, "transcription_timeout");
    throw error;
  } finally { window.clearTimeout(timeout); }
}

export async function finishTranscription(transcriptionRequestId: string, action: "complete" | "cancel") {
  return json<{ usage: TranscriptionUsageSummary; canceled?: boolean; duplicate?: boolean }>(await fetch("/api/usage/transcriptions", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcriptionRequestId, action }),
  }));
}

export async function saveLectureRequest(payload: { clientSaveKey: string; title: string; rawTranscript: string; editedTranscript: string; durationSeconds: number; transcriptSegments?: LectureTranscriptSegmentInput[] }) {
  const response = await fetch("/api/lectures", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({})) as { lecture?: SavedLecture; duplicate?: boolean; error?: string };
  if (!response.ok || !body.lecture) throw new PersistenceRequestError(body.error || "We couldn't save this lecture.", response.status);
  return body as { lecture: SavedLecture; duplicate: boolean };
}

export async function generateLectureChaptersRequest(id: string, payload: { generationRequestId: string; replaceConfirmed: boolean }) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 240_000);
  try {
    const response = await fetch(`/api/lectures/${encodeURIComponent(id)}/chapters/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal });
    const body = await response.json().catch(() => ({})) as LectureChapterCollection & { message?: string; error?: string };
    if (!response.ok || !Array.isArray(body.chapters)) throw new PersistenceRequestError(body.message || body.error || "We couldn't create smart chapters.", response.status);
    return body;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new PersistenceRequestError("Chapter detection timed out. Your current chapters are unchanged.", 408);
    throw error;
  } finally { window.clearTimeout(timeout); }
}

export async function renameLectureChapterRequest(lectureId: string, chapterId: string, title: string) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/chapters/${encodeURIComponent(chapterId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
  const body = await response.json().catch(() => ({})) as { chapterId?: string; title?: string; updatedAt?: number; error?: string };
  if (!response.ok || !body.chapterId) throw new PersistenceRequestError(body.error || "We couldn't rename this chapter.", response.status);
  return body as { chapterId: string; title: string; updatedAt: number };
}

export async function loadLectureRequest(id: string) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(id)}`, { cache: "no-store" });
  const body = await response.json().catch(() => ({})) as SavedLectureDetail & { error?: string };
  if (!response.ok || !body.id) throw new PersistenceRequestError(body.error || "We couldn't load this lecture.", response.status);
  return body;
}

export type GenerateLectureNotesPayload = {
  transcript?: string;
  lectureId?: string;
  depth: LectureNotesDepth;
  subject: string;
  examType: string;
  includeBuddyExamples: boolean;
  generationRequestId: string;
};

export async function generateLectureNotesRequest(payload: GenerateLectureNotesPayload) {
  const response = await fetch("/api/lecture-notes/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({})) as { notes?: LectureNotesDocument; provider?: string; model?: string | null; usage?: UsageSummary; chunkCount?: number; message?: string; error?: string };
  if (!response.ok || !body.notes) throw new TranscriptionRequestError(body.message || body.error || "We couldn't generate lecture notes.", response.status, body.error || "lecture_notes_generation_failed", body.usage);
  return body as { notes: LectureNotesDocument; provider: string; model: string | null; usage: UsageSummary; chunkCount: number };
}

export async function saveLectureNotesRequest(id: string, payload: { notesDepth: LectureNotesDepth; subject: string; examType: string; includeBuddyExamples: boolean; notes: LectureNotesDocument; provider: string; model: string | null }) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(id)}/notes`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({})) as SavedLectureNotes & { error?: string };
  if (!response.ok || !body.id) throw new PersistenceRequestError(body.error || "We couldn't save these lecture notes.", response.status);
  return body;
}

export async function updateLectureRequest(id: string, payload: { title?: string; rawTranscript?: string; editedTranscript?: string; durationSeconds?: number; transcriptSegments?: LectureTranscriptSegmentInput[] }) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({})) as SavedLecture & { error?: string };
  if (!response.ok || !body.id) throw new PersistenceRequestError(body.error || "We couldn't update this lecture.", response.status);
  return body;
}

export async function deleteLectureRequest(id: string) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new PersistenceRequestError(body.error || "We couldn't delete this lecture.", response.status);
  }
}

export async function generateLectureStudyRequest(payload: { transcript?: string; lectureId?: string; chapterId?: string; mode: StudyMode; focus: LectureStudyFocus; generationSettings: GenerationSettings; generationRequestId: string }) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 240_000);
  try {
    const response = await fetch("/api/lecture-study/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal });
    const body = await response.json().catch(() => ({})) as Partial<LectureStudyGenerationResult> & { usage?: UsageSummary; message?: string; error?: string };
    if (!response.ok || !Array.isArray(body.items)) throw new TranscriptionRequestError(body.message || body.error || "We couldn't generate study material.", response.status, body.error || "lecture_study_generation_failed", body.usage);
    return body as LectureStudyGenerationResult & { usage: UsageSummary };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new TranscriptionRequestError("This long lecture is still taking too long. Please retry while keeping this tab open.", 408, "lecture_study_timeout");
    throw error;
  } finally { window.clearTimeout(timeout); }
}

export async function saveLectureStudyRequest(id: string, payload: { clientSaveKey: string; contentType: StudyMode; focus: LectureStudyFocus; flashcards: Flashcard[]; quiz: QuizQuestion[]; generationSettings: GenerationSettings; replaceConfirmed: boolean }) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(id)}/study`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({})) as { studySetId?: string; studySet?: SavedStudySet; error?: string };
  if (!response.ok || !body.studySetId || !body.studySet) throw new PersistenceRequestError(body.error || "We couldn't save this lecture study material.", response.status);
  return body as { studySetId: string; studySet: SavedStudySet; savedAt: number; duplicate: boolean };
}

export async function saveLectureChapterStudyRequest(lectureId: string, chapterId: string, payload: { clientSaveKey: string; contentType: StudyMode; focus: LectureStudyFocus; flashcards: Flashcard[]; quiz: QuizQuestion[]; generationSettings: GenerationSettings; replaceConfirmed: boolean }) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/chapters/${encodeURIComponent(chapterId)}/study`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({})) as { studySetId?: string; studySet?: SavedStudySet; error?: string };
  if (!response.ok || !body.studySetId || !body.studySet) throw new PersistenceRequestError(body.error || "We couldn't save this chapter study material.", response.status);
  return body as { studySetId: string; studySet: SavedStudySet; savedAt: number; duplicate: boolean };
}

export async function loadLectureTutorRequest(lectureId: string) {
  return json<LectureTutorBootstrap>(await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/tutor`, { cache: "no-store" }));
}

export async function createLectureConversationRequest(lectureId: string, scope: LectureTutorScope, chapterId: string | null) {
  return json<LectureConversationSummary>(await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/tutor/conversations`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, chapterId }),
  }));
}

export async function loadLectureConversationRequest(lectureId: string, conversationId: string) {
  return json<LectureConversationDetail>(await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/tutor/conversations/${encodeURIComponent(conversationId)}`, { cache: "no-store" }));
}

export async function deleteLectureConversationRequest(lectureId: string, conversationId: string) {
  const response = await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/tutor/conversations/${encodeURIComponent(conversationId)}`, { method: "DELETE" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as ErrorBody;
    throw new PersistenceRequestError(body.message || body.error || "We couldn't delete this conversation.", response.status);
  }
}

export async function updateLectureTutorIndexRequest(lectureId: string) {
  return json<{ index: LectureTutorIndexStatus }>(await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/tutor/index`, { method: "POST" }));
}

export async function askLectureTutorRequest(lectureId: string, payload: { question: string; conversationId: string | null; scope: LectureTutorScope; chapterId: string | null; requestId: string }) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 120_000);
  try {
    return await json<LectureTutorReply>(await fetch(`/api/lectures/${encodeURIComponent(lectureId)}/tutor`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal,
    }));
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new TranscriptionRequestError("Buddy took too long to check this lecture. Please try again.", 408, "lecture_tutor_timeout");
    throw error;
  } finally { window.clearTimeout(timeout); }
}
