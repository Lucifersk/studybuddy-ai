import type { ChapterCandidate } from "../../../../../services/lectureChapterTypes.ts";
import type { GenerationUsageMetadata } from "../../../../../services/usageTypes.ts";
import { extractChapterCandidates, synthesizeLectureChapters } from "../../../../../services/lectureChapterProvider.ts";
import { getLecture, saveDetectedLectureChapters } from "../../../../../services/lecturePersistence.ts";
import { StudyPersistenceError } from "../../../../../services/studyPersistence.ts";
import { UsagePersistenceError, claimGenerationChunk, completeGenerationRequest, failGenerationRequest, recordGenerationChunk, reserveGenerationRequest } from "../../../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../../../services/usageRoute.ts";
import { buildTranscriptUnits, chunkTranscriptUnits, transcriptFingerprint } from "../../../../../utils/lectureChapters.ts";
import { ProviderConfigurationError } from "../../../../../utils/providerRuntime.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, routeContext: RouteContext) {
  let context: UsageRequestContext | null = null;
  let generationRequestId = "";
  try {
    const [body, { id }] = await Promise.all([request.json() as Promise<Record<string, unknown>>, routeContext.params]);
    if (!body || typeof body !== "object" || Array.isArray(body) || "userId" in body) throw new StudyPersistenceError("Chapter request is invalid.", 400);
    generationRequestId = typeof body.generationRequestId === "string" ? body.generationRequestId : "";
    context = await usageRequestContext(request);
    if (!context.actor.userId) throw new UsagePersistenceError("Sign in to create chapters for a saved lecture.", "authentication_required", 401);
    const lecture = await getLecture(context.db, context.actor.userId, id);
    if (lecture.chapterCollection.hasStudyMaterial && body.replaceConfirmed !== true) throw new StudyPersistenceError("Updating chapters will remove study material linked to current chapter boundaries. Confirm to continue.", 409);
    const transcript = (lecture.editedTranscript || lecture.rawTranscript).trim();
    const units = buildTranscriptUnits(transcript);
    if (units.length < 1 || transcript.length < 80) throw new StudyPersistenceError("Add a readable lecture transcript before creating chapters.", 400);
    const chunks = chunkTranscriptUnits(units);
    const chunkCount = chunks.length + 1;
    const base: Omit<GenerationUsageMetadata, "chunkIndex"> = { generationRequestId, generationType: "lecture-chapters", sourceType: "lecture", chunkCount, pageCount: null };
    await reserveGenerationRequest(context.db, context.actor, { ...base, chunkIndex: 0 });

    const candidates: ChapterCandidate[] = [];
    let provider = "smart-fallback";
    let model: string | null = null;
    for (let index = 0; index < chunks.length; index += 1) {
      const claimed = await claimGenerationChunk(context.db, context.actor, { ...base, chunkIndex: index });
      const generated = await extractChapterCandidates(chunks[index], index, chunks.length);
      candidates.push(...generated.candidates); provider = generated.provider; model = generated.model;
      await recordGenerationChunk(context.db, claimed.id, index, generated.source, generated.model);
    }
    const synthesisIndex = chunks.length;
    const claimed = await claimGenerationChunk(context.db, context.actor, { ...base, chunkIndex: synthesisIndex });
    const generated = await synthesizeLectureChapters(candidates, units);
    provider = generated.provider; model = generated.model;
    await recordGenerationChunk(context.db, claimed.id, synthesisIndex, generated.source, generated.model);
    const collection = await saveDetectedLectureChapters(context.db, context.actor.userId, id, {
      chapters: generated.chapters, units, sourceTranscriptHash: transcriptFingerprint(transcript), provider, model, replaceConfirmed: body.replaceConfirmed === true,
    });
    const completed = await completeGenerationRequest(context.db, context.actor, generationRequestId);
    return usageResponse(context, { ...collection, usage: completed.usage, chunkCount: chunks.length });
  } catch (error) {
    if (context && generationRequestId) { try { await failGenerationRequest(context.db, context.actor, generationRequestId); } catch { /* Preserve original failure. */ } }
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    const status = error instanceof StudyPersistenceError ? error.status : error instanceof ProviderConfigurationError ? 503 : 500;
    const message = error instanceof Error ? error.message : "We couldn't create grounded lecture chapters. Existing chapters are unchanged.";
    return context ? usageResponse(context, { error: "lecture_chapters_generation_failed", message }, status) : Response.json({ error: "lecture_chapters_generation_failed", message }, { status });
  }
}
