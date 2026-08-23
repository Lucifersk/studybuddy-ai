import type { Flashcard, GenerationResult, QuizQuestion, StudyMode } from "../../../types.ts";
import type { GenerationUsageMetadata } from "../../../services/usageTypes.ts";
import type { LectureStudyFocus } from "../../../services/lectureStudyTypes.ts";
import { getLecture, getLectureChapterSource } from "../../../services/lecturePersistence.ts";
import { generateLectureStudyChunk } from "../../../services/lectureStudyProvider.ts";
import {
  UsagePersistenceError, claimGenerationChunk, completeGenerationRequest, failGenerationRequest,
  recordGenerationChunk, reserveGenerationRequest,
} from "../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";
import { chunkLectureTranscript } from "../../../utils/lectureNotes.ts";
import { mergeFlashcardGroups, mergeQuizGroups } from "../../../utils/deduplicateQuestions.ts";
import { distributeGenerationCount, parseStoredGenerationSettings, requestSettingsForMode } from "../../../utils/generationSettings.ts";
import { ProviderConfigurationError } from "../../../utils/providerRuntime.ts";

export const runtime = "edge";

function focusValue(value: unknown): LectureStudyFocus {
  return value === "key-concepts" || value === "exam-focus" || value === "definitions" || value === "difficult-concepts" ? value : "balanced";
}

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let generationRequestId = "";
  try {
    const body = await request.json() as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body) || "userId" in body) return Response.json({ error: "Lecture study request is invalid." }, { status: 400 });
    const mode: StudyMode | null = body.mode === "flashcards" || body.mode === "quiz" ? body.mode : null;
    if (!mode) return Response.json({ error: "Choose flashcards or quiz." }, { status: 400 });
    const generationSettings = parseStoredGenerationSettings(body.generationSettings);
    if (!generationSettings) return Response.json({ error: "Generation settings are invalid." }, { status: 400 });
    const focus = focusValue(body.focus);
    generationRequestId = typeof body.generationRequestId === "string" ? body.generationRequestId : "";
    context = await usageRequestContext(request);

    let transcript = typeof body.transcript === "string" ? body.transcript.trim() : "";
    let notes = null;
    const lectureId = typeof body.lectureId === "string" ? body.lectureId : "";
    const chapterId = typeof body.chapterId === "string" ? body.chapterId : "";
    if (lectureId) {
      if (!context.actor.userId) throw new UsagePersistenceError("Sign in to use a saved lecture.", "authentication_required", 401);
      if (chapterId) {
        transcript = (await getLectureChapterSource(context.db, context.actor.userId, lectureId, chapterId)).sourceText;
        notes = null;
      } else {
        const lecture = await getLecture(context.db, context.actor.userId, lectureId);
        const ownedOverride = typeof body.transcript === "string" ? body.transcript.trim() : "";
        transcript = ownedOverride || (lecture.editedTranscript || lecture.rawTranscript).trim();
        notes = lecture.studyNotes?.notes || null;
      }
    }
    if (transcript.length < 80 || transcript.length > 2_000_000) return usageResponse(context, { error: "Add a readable lecture transcript before generating." }, 400);

    const chunks = chunkLectureTranscript(transcript);
    const requestedSettings = requestSettingsForMode(generationSettings, mode);
    const distributed = distributeGenerationCount(requestedSettings.count, chunks.length);
    const studyChunks = chunks.map((chunk, index) => ({ chunk, originalIndex: index, count: distributed[index] })).filter((item) => item.count > 0);
    if (!studyChunks.length) return usageResponse(context, { error: "This lecture did not contain enough material." }, 400);
    const base: Omit<GenerationUsageMetadata, "chunkIndex"> = { generationRequestId, generationType: mode, sourceType: "lecture", chunkCount: studyChunks.length, pageCount: null };
    await reserveGenerationRequest(context.db, context.actor, { ...base, chunkIndex: 0 });

    const results: GenerationResult[] = [];
    let provider = "smart-fallback";
    let model: string | null = null;
    for (let index = 0; index < studyChunks.length; index += 1) {
      const item = studyChunks[index];
      const claimed = await claimGenerationChunk(context.db, context.actor, { ...base, chunkIndex: index });
      const generated = await generateLectureStudyChunk({ transcriptChunk: item.chunk, mode, settings: { ...requestedSettings, count: item.count }, focus, chunkIndex: item.originalIndex, chunkTotal: chunks.length, notes });
      results.push({ items: generated.items, source: generated.source });
      provider = generated.provider; model = generated.model;
      await recordGenerationChunk(context.db, claimed.id, index, generated.source, generated.model);
    }

    const items = mode === "flashcards"
      ? mergeFlashcardGroups(results.map((result) => result.items as Flashcard[]), requestedSettings.count)
      : mergeQuizGroups(results.map((result) => result.items as QuizQuestion[]), requestedSettings.count);
    if (items.length < Math.min(4, requestedSettings.count)) throw new Error("The lecture did not produce enough unique grounded questions.");
    const completed = await completeGenerationRequest(context.db, context.actor, generationRequestId);
    const source = results.some((result) => result.source === "ai") ? "ai" : "smart-fallback";
    return usageResponse(context, { mode, items, source, provider, model, chunkCount: studyChunks.length, usage: completed.usage });
  } catch (error) {
    if (context && generationRequestId) {
      try { await failGenerationRequest(context.db, context.actor, generationRequestId); } catch { /* Preserve original failure. */ }
    }
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    if (error instanceof ProviderConfigurationError) {
      const payload = { error: "provider_not_configured", message: error.message, code: "provider_not_configured" };
      return context ? usageResponse(context, payload, 503) : Response.json(payload, { status: 503 });
    }
    const payload = { error: "lecture_study_generation_failed", message: "We couldn't create grounded study material. Existing saved cards and quiz questions are unchanged." };
    return context ? usageResponse(context, payload, 500) : Response.json(payload, { status: 500 });
  }
}
