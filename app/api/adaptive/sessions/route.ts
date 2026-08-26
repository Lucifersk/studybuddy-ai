import { createAdaptiveSession, getAdaptiveSession } from "../../../services/adaptivePracticePersistence.ts";
import { generateAdaptiveQuestions } from "../../../services/adaptiveQuestionProvider.ts";
import { StudyPersistenceError } from "../../../services/studyPersistence.ts";
import { UsagePersistenceError, claimGenerationChunk, completeGenerationRequest, failGenerationRequest, recordGenerationChunk, reserveGenerationRequest } from "../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";
import { ProviderConfigurationError } from "../../../utils/providerRuntime.ts";
import { completeAdaptiveSessionAllowance, releaseAdaptiveSessionAllowance, reserveAdaptiveSessionAllowance } from "../../../services/planPersistence.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let generationRequestId: string | null = null;
  let adaptiveRequestId: string | null = null;
  let adaptiveReserved = false;
  let sessionCreated = false;
  try {
    const body = await request.json() as Record<string, unknown>;
    context = await usageRequestContext(request);
    if (!context.actor.userId) return usageResponse(context, { error: "Sign in to save adaptive practice sessions." }, 401);
    adaptiveRequestId = typeof body.generationRequestId === "string" ? body.generationRequestId : "";
    const proposedSessionId = crypto.randomUUID();
    const allowance = await reserveAdaptiveSessionAllowance(context.db, context.actor, adaptiveRequestId, Date.now(), proposedSessionId);
    if (allowance.duplicate) {
      if (allowance.resource_id) {
        try {
          const existing = await getAdaptiveSession(context.db, context.actor.userId, allowance.resource_id);
          if (allowance.status === "reserved") await completeAdaptiveSessionAllowance(context.db, context.actor, adaptiveRequestId, allowance.resource_id);
          return usageResponse(context, existing);
        } catch (error) {
          if (allowance.status === "succeeded") throw error;
        }
      }
      throw new UsagePersistenceError("This Adaptive Practice session is already being prepared.", "adaptive_in_progress", 409);
    }
    adaptiveReserved = true;
    const adaptiveSessionId = allowance.resource_id || proposedSessionId;
    const response = await createAdaptiveSession(context.db, context.actor.userId, body, async (args) => {
      generationRequestId = adaptiveRequestId!;
      const metadata = { generationRequestId, generationType: "quiz" as const, sourceType: args.sourceType, chunkCount: 1, chunkIndex: 0, pageCount: null };
      await reserveGenerationRequest(context!.db, context!.actor, metadata, Date.now(), { allowBonusCredits: false });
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
    }, Date.now(), adaptiveSessionId);
    sessionCreated = true;
    await completeAdaptiveSessionAllowance(context.db, context.actor, adaptiveRequestId, response.session.id);
    adaptiveReserved = false;
    return usageResponse(context, response, 201);
  } catch (error) {
    if (context && adaptiveReserved && adaptiveRequestId && !sessionCreated) {
      try { await releaseAdaptiveSessionAllowance(context.db, context.actor, adaptiveRequestId); } catch { /* preserve original */ }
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
