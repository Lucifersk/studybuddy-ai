import { completeAdaptiveSessionAllowance, getPlanOverview, releaseAdaptiveSessionAllowance, reserveAdaptiveSessionAllowance } from "../../../services/planPersistence.ts";
import { UsagePersistenceError } from "../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let clientRequestId = "";
  let reserved = false;
  try {
    const body = await request.json() as { clientRequestId?: unknown };
    clientRequestId = typeof body.clientRequestId === "string" ? body.clientRequestId : "";
    context = await usageRequestContext(request);
    if (context.actor.userId) throw new UsagePersistenceError("Signed-in Adaptive Practice is metered when its saved session starts.", "adaptive_allowance_not_required", 400);
    const allowance = await reserveAdaptiveSessionAllowance(context.db, context.actor, clientRequestId, Date.now(), "guest");
    if (allowance.status === "reserved" && allowance.duplicate) {
      throw new UsagePersistenceError("This Adaptive Practice session is already being prepared.", "adaptive_in_progress", 409);
    }
    if (!allowance.duplicate) {
      reserved = true;
      await completeAdaptiveSessionAllowance(context.db, context.actor, clientRequestId, "guest");
      reserved = false;
    }
    const overview = await getPlanOverview(context.db, context.actor);
    return usageResponse(context, { usage: overview.usage.adaptive });
  } catch (error) {
    if (context && reserved && clientRequestId) {
      try { await releaseAdaptiveSessionAllowance(context.db, context.actor, clientRequestId); } catch { /* preserve original */ }
    }
    return usageErrorResponse(context, error, "Adaptive Practice usage is temporarily unavailable.");
  }
}
