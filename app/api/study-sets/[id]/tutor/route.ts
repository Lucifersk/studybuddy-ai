import type { GenerationUsageMetadata } from "../../../../services/usageTypes.ts";
import { StudyPersistenceError, getStudySet } from "../../../../services/studyPersistence.ts";
import { answerStudyTutorQuestion, type StudyTutorHistoryItem } from "../../../../services/studyTutorProvider.ts";
import {
  claimGenerationChunk,
  completeGenerationRequest,
  failGenerationRequest,
  recordGenerationChunk,
  reserveGenerationRequest,
} from "../../../../services/usagePersistence.ts";
import { UsagePersistenceError } from "../../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../../services/usageRoute.ts";
import { ProviderConfigurationError } from "../../../../utils/providerRuntime.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

function historyItems(value: unknown): StudyTutorHistoryItem[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-12).flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    if ((row.role !== "user" && row.role !== "assistant") || typeof row.content !== "string") return [];
    const content = row.content.trim().slice(0, 2_000);
    return content ? [{ role: row.role, content } as StudyTutorHistoryItem] : [];
  });
}

export async function POST(request: Request, routeContext: RouteContext) {
  let context: UsageRequestContext | null = null;
  let requestId = "";
  let reserved = false;
  try {
    const [{ id }, body] = await Promise.all([routeContext.params, request.json() as Promise<Record<string, unknown>>]);
    if (!body || typeof body !== "object" || Array.isArray(body) || "userId" in body) {
      throw new StudyPersistenceError("Tutor request is invalid.", 400);
    }
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (!question || question.length > 3_000) throw new StudyPersistenceError("Ask a question up to 3,000 characters.", 400);
    requestId = typeof body.requestId === "string" ? body.requestId : "";
    const history = historyItems(body.history);
    context = await usageRequestContext(request);
    if (!context.actor.userId) throw new UsagePersistenceError("Sign in to ask questions about saved study material.", "authentication_required", 401);

    const saved = await getStudySet(context.db, context.actor.userId, id);
    const source = saved.studySet.sourceText.trim();
    if (!source) throw new StudyPersistenceError("This study set has no readable source text to ask about.", 422);
    const sourceType = saved.studySet.sourceType;
    const metadata: GenerationUsageMetadata = {
      generationRequestId: requestId,
      generationType: "study-tutor",
      sourceType,
      chunkCount: 1,
      chunkIndex: 0,
      pageCount: sourceType === "pdf" ? saved.studySet.sourcePageCount : null,
    };

    const requestRow = await reserveGenerationRequest(context.db, context.actor, metadata, Date.now(), { allowBonusCredits: false });
    reserved = true;
    await claimGenerationChunk(context.db, context.actor, metadata);
    const generated = await answerStudyTutorQuestion({
      question,
      title: saved.studySet.title,
      sourceType,
      source,
      sourcePageSpans: saved.studySet.sourcePageSpans,
      history,
    });
    await recordGenerationChunk(context.db, requestRow.id, 0, generated.provider === "smart-fallback" ? "smart-fallback" : "ai", generated.model);
    const completed = await completeGenerationRequest(context.db, context.actor, requestId);
    reserved = false;
    return usageResponse(context, {
      answer: generated.answer,
      materialCoverage: generated.materialCoverage,
      passages: generated.passages.slice(0, 3).map(({ start, end, text, pageNumbers }) => ({ start, end, text: text.slice(0, 700), pageNumbers })),
      usage: completed.usage,
    });
  } catch (error) {
    if (context && requestId && reserved) {
      try { await failGenerationRequest(context.db, context.actor, requestId); } catch { /* Preserve the tutor error. */ }
    }
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    const status = error instanceof StudyPersistenceError ? error.status : 503;
    const message = error instanceof StudyPersistenceError || error instanceof ProviderConfigurationError
      ? error.message
      : "Buddy couldn't answer from this study material right now. Try again.";
    return context ? usageResponse(context, { error: "study_tutor_failed", message }, status) : Response.json({ error: "study_tutor_failed", message }, { status });
  }
}
