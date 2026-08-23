import {
  completeTranscriptionRequest,
  failTranscriptionRequest,
  getTranscriptionUsageSummary,
} from "../../../services/transcriptionUsagePersistence";
import { UsagePersistenceError } from "../../../services/usagePersistence";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../services/usageRoute";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    context = await usageRequestContext(request);
    return usageResponse(context, { usage: await getTranscriptionUsageSummary(context.db, context.actor) });
  } catch (error) {
    return usageErrorResponse(context, error, "Transcription usage is temporarily unavailable.");
  }
}

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    const body = await request.json() as { transcriptionRequestId?: unknown; action?: unknown };
    if (typeof body.transcriptionRequestId !== "string" || (body.action !== "complete" && body.action !== "cancel")) {
      throw new UsagePersistenceError("Transcription completion request is invalid.", "invalid_transcription_request", 400);
    }
    context = await usageRequestContext(request);
    if (body.action === "cancel") {
      await failTranscriptionRequest(context.db, context.actor, body.transcriptionRequestId);
      return usageResponse(context, { canceled: true, usage: await getTranscriptionUsageSummary(context.db, context.actor) });
    }
    return usageResponse(context, await completeTranscriptionRequest(context.db, context.actor, body.transcriptionRequestId));
  } catch (error) {
    return usageErrorResponse(context, error, "We couldn't finish recording this transcription.");
  }
}
