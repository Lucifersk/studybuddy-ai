import type { TranscriptionUsageMetadata } from "../../services/usageTypes";
import {
  claimTranscriptionSegment,
  failTranscriptionRequest,
  recordTranscriptionSegment,
  reserveTranscriptionRequest,
  validateTranscriptionMetadata,
} from "../../services/transcriptionUsagePersistence";
import { UsagePersistenceError } from "../../services/usagePersistence";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../services/usageRoute";

export const runtime = "edge";

const PROVIDER = "openai";
const DEFAULT_MODEL = "gpt-4o-mini-transcribe";

function integerField(form: FormData, key: string) {
  const value = form.get(key);
  if (typeof value !== "string" || !/^\d+$/.test(value)) return Number.NaN;
  return Number(value);
}

function providerMessage(status: number) {
  if (status === 401 || status === 403) return "Lecture transcription is not configured correctly yet.";
  if (status === 413) return "This audio segment is too large. Start a new recording and try again.";
  if (status === 429) return "The transcription service is busy. Wait a moment and retry; your audio is still in this tab.";
  return "The transcription service couldn't process this audio. Retry while this tab remains open.";
}

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let metadata: TranscriptionUsageMetadata | null = null;
  let claimed = false;
  try {
    const form = await request.formData();
    const audio = form.get("audio");
    const requestId = form.get("transcriptionRequestId");
    if (!(audio instanceof File) || typeof requestId !== "string") {
      throw new UsagePersistenceError("A recorded audio segment is required.", "invalid_transcription_request", 400);
    }
    metadata = validateTranscriptionMetadata({
      transcriptionRequestId: requestId,
      segmentCount: integerField(form, "segmentCount"),
      segmentIndex: integerField(form, "segmentIndex"),
      durationSeconds: integerField(form, "durationSeconds"),
      totalDurationSeconds: integerField(form, "totalDurationSeconds"),
      audioBytes: audio.size,
      mimeType: audio.type,
    });
    context = await usageRequestContext(request);
    await reserveTranscriptionRequest(context.db, context.actor, metadata);
    const requestRow = await claimTranscriptionSegment(context.db, context.actor, metadata);
    claimed = true;

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new UsagePersistenceError("Lecture transcription needs an OpenAI API key before it can run.", "transcription_not_configured", 503);
    }
    const model = process.env.OPENAI_TRANSCRIPTION_MODEL || DEFAULT_MODEL;
    const providerForm = new FormData();
    providerForm.append("file", audio, audio.name);
    providerForm.append("model", model);
    providerForm.append("response_format", "json");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    let providerResponse: Response;
    try {
      providerResponse = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: providerForm,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!providerResponse.ok) {
      throw new UsagePersistenceError(providerMessage(providerResponse.status), "transcription_provider_failed", providerResponse.status === 429 ? 429 : 502);
    }
    const result = await providerResponse.json() as { text?: unknown };
    const text = typeof result.text === "string" ? result.text.trim() : "";
    if (!text) throw new UsagePersistenceError("No speech was detected in this segment. Retry in a quieter setting.", "transcription_empty", 422);
    await recordTranscriptionSegment(context.db, requestRow.id, metadata, PROVIDER, model);
    claimed = false;
    return usageResponse(context, { text, segmentIndex: metadata.segmentIndex });
  } catch (error) {
    if (context && metadata && claimed) {
      try { await failTranscriptionRequest(context.db, context.actor, metadata.transcriptionRequestId); } catch { /* Keep the original provider error. */ }
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      return usageErrorResponse(context, new UsagePersistenceError("Transcription timed out. Retry while this tab remains open.", "transcription_timeout", 504));
    }
    return usageErrorResponse(context, error, "We couldn't transcribe this audio. Retry while this tab remains open.");
  }
}
