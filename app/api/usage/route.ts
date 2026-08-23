import { getUsageSummary } from "../../services/usagePersistence";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../services/usageRoute";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    context = await usageRequestContext(request);
    return usageResponse(context, { usage: await getUsageSummary(context.db, context.actor) });
  } catch (error) {
    return usageErrorResponse(context, error);
  }
}
