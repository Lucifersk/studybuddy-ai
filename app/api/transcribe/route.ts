import type { TranscriptionUsageMetadata } from "../../services/usageTypes";
import {
  claimTranscriptionSegment,
  failTranscriptionRequest,
  recordTranscriptionSegment,
  reserveTranscriptionRequest,
  validateTranscriptionMetadata,
} from "../../services/transcriptionUsagePersistence.ts";
import { UsagePersistenceError } from "../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../services/usageRoute.ts";

export const maxDuration = 60;

type TranscriptionProvider = "groq" | "openai";
// Keep the route on Vercel's Node runtime so deployments can opt into its
// larger request-body allowance. Edge functions retain a smaller hard limit.
const MAX_TRANSCRIPTION_REQUEST_BYTES = 20 * 1024 * 1024;

function chooseTranscriptionProvider(): TranscriptionProvider | null {
  const selected = (process.env.TRANSCRIPTION_PROVIDER || "auto").trim().toLowerCase();
  if ((selected === "groq" || selected === "auto") && process.env.GROQ_API_KEY) return "groq";
  if ((selected === "openai" || selected === "auto") && process.env.OPENAI_API_KEY) return "openai";
  return null;
}

export async function GET() {
  return Response.json({ available: Boolean(chooseTranscriptionProvider()) }, { headers: { "Cache-Control": "no-store" } });
}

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

async function readRequestBodyWithinLimit(request: Request) {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_TRANSCRIPTION_REQUEST_BYTES) {
    throw new UsagePersistenceError("This audio segment is too large to upload. Shorten the segment and retry.", "transcription_audio_too_large", 413);
  }
  if (!request.body) throw new UsagePersistenceError("A recorded audio segment is required.", "invalid_transcription_request", 400);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_TRANSCRIPTION_REQUEST_BYTES) {
        await reader.cancel();
        throw new UsagePersistenceError("This audio segment is too large to upload. Shorten the segment and retry.", "transcription_audio_too_large", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  return new Request(request.url, { method: request.method, headers, body: bytes });
}

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let metadata: TranscriptionUsageMetadata | null = null;
  let claimed = false;
  try {
    const boundedRequest = await readRequestBodyWithinLimit(request);
    const form = await boundedRequest.formData();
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

    const provider = chooseTranscriptionProvider();
    if (!provider) throw new UsagePersistenceError("Lecture transcription needs GROQ_API_KEY or OPENAI_API_KEY before it can run.", "transcription_not_configured", 503);
    const apiKey = provider === "groq" ? process.env.GROQ_API_KEY! : process.env.OPENAI_API_KEY!;
    const model = provider === "groq" ? process.env.GROQ_TRANSCRIPTION_MODEL || "whisper-large-v3-turbo" : process.env.OPENAI_TRANSCRIPTION_MODEL || "gpt-4o-mini-transcribe";
    const endpoint = provider === "groq" ? "https://api.groq.com/openai/v1/audio/transcriptions" : "https://api.openai.com/v1/audio/transcriptions";
    const providerForm = new FormData();
    providerForm.append("file", audio, audio.name);
    providerForm.append("model", model);
    providerForm.append("response_format", "json");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), process.env.VERCEL === "1" ? 55_000 : 120_000);
    let providerResponse: Response;
    try {
      providerResponse = await fetch(endpoint, {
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
    await recordTranscriptionSegment(context.db, requestRow.id, metadata, provider, model);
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
