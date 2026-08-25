import { createAdaptiveSession } from "../../../services/adaptivePracticePersistence.ts";
import { generateAdaptiveQuestions } from "../../../services/adaptiveQuestionProvider.ts";
import { StudyPersistenceError } from "../../../services/studyPersistence.ts";
import { UsagePersistenceError, claimGenerationChunk, completeGenerationRequest, failGenerationRequest, recordGenerationChunk, reserveGenerationRequest } from "../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";
import { ProviderConfigurationError } from "../../../utils/providerRuntime.ts";
import { releaseAdaptiveSessionAllowance, reserveAdaptiveSessionAllowance } from "../../../services/planPersistence.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let generationRequestId: string | null = null;
  let adaptiveReserved = false;
  try {
    const body = await request.json() as Record<string, unknown>;
    context = await usageRequestContext(request);
    if (!context.actor.userId) return usageResponse(context, { error: "Sign in to save adaptive practice sessions." }, 401);
    await reserveAdaptiveSessionAllowance(context.db, context.actor);
    adaptiveReserved = true;
    const response = await createAdaptiveSession(context.db, context.actor.userId, body, async (args) => {
      generationRequestId = typeof body.generationRequestId === "string" ? body.generationRequestId : crypto.randomUUID();
      const metadata = { generationRequestId, generationType: "quiz" as const, sourceType: args.sourceType, chunkCount: 1, chunkIndex: 0, pageCount: null };
      await reserveGenerationRequest(context!.db, context!.actor, metadata);
      const claimed = await claimGenerationChunk(context!.db, context!.actor, metadata);
      try {
        const generated = await generateAdaptiveQuestions(args);
        await recordGenerationChunk(context!.db, claimed.id, 0, generated.source, generated.model);
        await completeGenerationRequest(context!.db, context!.actor, generationRequestId!);
        generationRequestId = null;
        return generated;
      } catch (error) {
        await failGenerationRequest(context!.db, context!.actor, generationRequestId!);
        generationRequestId = null;
        throw error;
      }
    });
    adaptiveReserved = false;
    return usageResponse(context, response, 201);
  } catch (error) {
    if (context && adaptiveReserved) {
      try { await releaseAdaptiveSessionAllowance(context.db, context.actor); } catch { /* preserve original */ }
    }
    if (context && generationRequestId) {
      try { await failGenerationRequest(context.db, context.actor, generationRequestId); } catch { /* preserve original */ }
    }
    if (error instanceof StudyPersistenceError) return context ? usageResponse(context, { error: error.message }, error.status) : Response.json({ error: error.message }, { status: error.status });
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    if (error instanceof ProviderConfigurationError) return context ? usageResponse(context, { error: error.message, code: "provider_not_configured" }, 503) : Response.json({ error: error.message, code: "provider_not_configured" }, { status: 503 });
    return context ? usageResponse(context, { error: "Buddy AI couldn't start adaptive practice. Please try again." }, 503) : Response.json({ error: "Buddy AI couldn't start adaptive practice. Please try again." }, { status: 503 });
  }
}
