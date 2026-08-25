import { parseProductEventInput, recordProductEvent } from "../../../services/onboardingPersistence.ts";
import { persistenceErrorResponse, readJsonBody } from "../../../services/persistenceRoute.ts";
import { usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";

export const runtime = "edge";

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    context = await usageRequestContext(request);
    const event = parseProductEventInput(await readJsonBody(request));
    return usageResponse(context, await recordProductEvent(context.db, context.actor, event), 202);
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't record this product event.");
  }
}
