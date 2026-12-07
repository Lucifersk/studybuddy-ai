import type { GenerationUsageMetadata } from "../../../services/usageTypes.ts";
import { getLecture } from "../../../services/lecturePersistence.ts";
import { extractLectureChunk, synthesizeLectureNotes } from "../../../services/lectureNotesProvider.ts";
import {
  UsagePersistenceError,
  claimGenerationChunk,
  completeGenerationRequest,
  failGenerationRequest,
  recordGenerationChunk,
  reserveGenerationRequest,
} from "../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";
import {
  LectureNotesValidationError,
  chunkLectureTranscript,
  localLectureExtraction,
  localLectureSynthesis,
  parseLectureNotesGenerationInput,
} from "../../../utils/lectureNotes.ts";
import { ProviderConfigurationError } from "../../../utils/providerRuntime.ts";

export const runtime = "edge";

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let generationRequestId = "";
  try {
    const body = await request.json() as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body) || "userId" in body) throw new LectureNotesValidationError("Lecture notes request is invalid.");
    generationRequestId = typeof body.generationRequestId === "string" ? body.generationRequestId : "";
    context = await usageRequestContext(request);

    let transcript = typeof body.transcript === "string" ? body.transcript : "";
    const lectureId = typeof body.lectureId === "string" ? body.lectureId : "";
    if (lectureId) {
      if (!context.actor.userId) throw new UsagePersistenceError("Sign in to generate notes for a saved lecture.", "authentication_required", 401);
      const savedLecture = await getLecture(context.db, context.actor.userId, lectureId);
      // Prefer the transcript currently visible in the recorder; edits may not have been saved yet.
      transcript = typeof body.transcript === "string" ? body.transcript : savedLecture.editedTranscript;
    }
    const input = parseLectureNotesGenerationInput({ ...body, transcript });
    const chunks = chunkLectureTranscript(input.transcript);
    const chunkCount = chunks.length + 1;
    const baseMetadata: Omit<GenerationUsageMetadata, "chunkIndex"> = {
      generationRequestId, generationType: "lecture-notes", sourceType: "lecture", chunkCount, pageCount: null,
    };
    await reserveGenerationRequest(context.db, context.actor, { ...baseMetadata, chunkIndex: 0 });

    const extractions = [];
    let provider = "smart-fallback";
    let model: string | null = null;
    for (let index = 0; index < chunks.length; index += 1) {
      const metadata = { ...baseMetadata, chunkIndex: index };
      const claimed = await claimGenerationChunk(context.db, context.actor, metadata);
      const generated = await extractLectureChunk(chunks[index], index, chunks.length);
      if (generated) { extractions.push(generated.value); provider = generated.provider; model = generated.model; }
      else extractions.push(localLectureExtraction(chunks[index]));
      await recordGenerationChunk(context.db, claimed.id, index, generated ? "ai" : "smart-fallback", generated?.model || null);
    }

    const synthesisIndex = chunks.length;
    const claimed = await claimGenerationChunk(context.db, context.actor, { ...baseMetadata, chunkIndex: synthesisIndex });
    const generated = await synthesizeLectureNotes(extractions, input);
    const notes = generated?.value || localLectureSynthesis(extractions, input);
    if (generated) { provider = generated.provider; model = generated.model; }
    await recordGenerationChunk(context.db, claimed.id, synthesisIndex, generated ? "ai" : "smart-fallback", generated?.model || null);
    const completed = await completeGenerationRequest(context.db, context.actor, generationRequestId);
    return usageResponse(context, { notes, provider, model, usage: completed.usage, chunkCount: chunks.length });
  } catch (error) {
    if (context && generationRequestId) {
      try { await failGenerationRequest(context.db, context.actor, generationRequestId); } catch { /* Keep the original failure. */ }
    }
    if (error instanceof LectureNotesValidationError) {
      const payload = { error: "lecture_notes_validation_failed", message: error.message, code: "lecture_notes_validation_failed" };
      return context ? usageResponse(context, payload, 400) : Response.json(payload, { status: 400 });
    }
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    if (error instanceof ProviderConfigurationError) {
      const payload = { error: "provider_not_configured", message: error.message, code: "provider_not_configured" };
      return context ? usageResponse(context, payload, 503) : Response.json(payload, { status: 503 });
    }
    const payload = { error: "lecture_notes_generation_failed", message: "We couldn't generate grounded lecture notes. Your transcript and existing notes are unchanged.", code: "lecture_notes_generation_failed" };
    return context ? usageResponse(context, payload, 500) : Response.json(payload, { status: 500 });
  }
}
