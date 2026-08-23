import { completeGenerationRequest, failGenerationRequest, UsagePersistenceError } from "../../../services/usagePersistence";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute";

export const runtime = "edge";

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    const body = await request.json() as { generationRequestId?: unknown; action?: unknown };
    if (typeof body.generationRequestId !== "string" || (body.action !== "complete" && body.action !== "cancel")) {
      throw new UsagePersistenceError("Generation completion request is invalid.", "invalid_generation_request", 400);
    }
    context = await usageRequestContext(request);
    if (body.action === "cancel") {
      await failGenerationRequest(context.db, context.actor, body.generationRequestId);
      return usageResponse(context, { canceled: true });
    }
    const result = await completeGenerationRequest(context.db, context.actor, body.generationRequestId);
    return usageResponse(context, result);
  } catch (error) {
    return usageErrorResponse(context, error, "We couldn't finish recording this generation. Please try again.");
  }
}
