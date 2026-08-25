import { getPlanOverview, reserveAdaptiveSessionAllowance } from "../../../services/planPersistence.ts";
import { UsagePersistenceError } from "../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    context = await usageRequestContext(request);
    if (context.actor.userId) throw new UsagePersistenceError("Signed-in Adaptive Practice is metered when its saved session starts.", "adaptive_allowance_not_required", 400);
    await reserveAdaptiveSessionAllowance(context.db, context.actor);
    const overview = await getPlanOverview(context.db, context.actor);
    return usageResponse(context, { usage: overview.usage.adaptive });
  } catch (error) {
    return usageErrorResponse(context, error, "Adaptive Practice usage is temporarily unavailable.");
  }
}
