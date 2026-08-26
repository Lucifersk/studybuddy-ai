import { ingestClientEvent, linkGuestToUser } from "../../../services/productAnalyticsPersistence.ts";
import { parseAnalyticsEventInput } from "../../../services/productAnalyticsSchema.ts";
import { persistenceErrorResponse, readJsonBody } from "../../../services/persistenceRoute.ts";
import { usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute.ts";

export const runtime = "edge";

function guestCookie(request: Request) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === "buddy_guest_id") {
      const id = decodeURIComponent(value.join("="));
      return /^[a-f0-9-]{36}$/i.test(id) ? id : null;
    }
  }
  return null;
}

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    context = await usageRequestContext(request);
    const event = parseAnalyticsEventInput(await readJsonBody(request));
    const priorGuestId = guestCookie(request);
    if (priorGuestId && context.actor.userId) await linkGuestToUser(context.db, context.actor, priorGuestId);
    const result = await ingestClientEvent(context.db, context.actor, event, { priorGuestId });
    return usageResponse(context, result, 202);
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't record this analytics event.");
  }
}
