import type { GenerationChunkContext, GenerationRequestSettings, StudyMode } from "../../types";
import {
  GenerationValidationError,
  buildGenerationPrompt,
  localFlashcards,
  localQuiz,
  parseGenerationRequestSettings,
  validateGeneratedItems,
} from "../../utils/generationEngine.ts";
import type { GenerationUsageMetadata } from "../../services/usageTypes.ts";
import {
  UsagePersistenceError,
  claimGenerationChunk,
  failGenerationRequest,
  recordGenerationChunk,
  reserveGenerationRequest,
  validateGenerationUsageMetadata,
} from "../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../services/usageRoute.ts";
import { fetchProvider, ProviderConfigurationError, smartFallbackAllowed } from "../../utils/providerRuntime.ts";

export const runtime = "edge";

const cleanJson = (raw: string) => raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

function parseChunkContext(value: unknown): GenerationChunkContext | null {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new GenerationValidationError("PDF section information is invalid.");
  const row = value as Record<string, unknown>;
  if (!Number.isInteger(row.index) || !Number.isInteger(row.total) || (row.index as number) < 0 || (row.total as number) < 2 || (row.total as number) > 100 || (row.index as number) >= (row.total as number)) {
    throw new GenerationValidationError("PDF section information is invalid.");
  }
  return { index: row.index as number, total: row.total as number };
}

async function callGemini(notes: string, mode: StudyMode, settings: GenerationRequestSettings, apiKey: string) {
  const model = process.env.GEMINI_MODEL || "gemini-3.7-flash";
  const response = await fetchProvider(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: buildGenerationPrompt(notes, mode, settings) }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.35 },
    }),
  }, fetch, 18_000);
  if (!response.ok) throw new Error("AI provider request failed.");
  const body = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const raw = body.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error("AI provider returned an empty response.");
  return { items: validateGeneratedItems(mode, JSON.parse(cleanJson(raw)), settings.count), model };
}

export async function POST(request: Request) {
  let context: UsageRequestContext | null = null;
  let metadata: GenerationUsageMetadata | null = null;
  let claimedRequestId: string | null = null;
  try {
    const body = await request.json() as {
      notes?: unknown;
      mode?: unknown;
      settings?: unknown;
      chunk?: unknown;
      generationRequestId?: unknown;
      sourceType?: unknown;
      pageCount?: unknown;
      chunkCount?: unknown;
      chunkIndex?: unknown;
    };
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    const mode = body.mode;
    const words = notes.split(/\s+/).filter(Boolean).length;
    if (mode !== "flashcards" && mode !== "quiz") {
      return Response.json({ error: "Generation type must be flashcards or quiz." }, { status: 400 });
    }
    if (words < 5 || words > 2000) {
      return Response.json({ error: "Please add between 5 and 2,000 words of notes." }, { status: 400 });
    }
    const chunk = parseChunkContext(body.chunk);
    const settings = parseGenerationRequestSettings(mode, body.settings, Boolean(chunk));
    metadata = validateGenerationUsageMetadata({
      generationRequestId: typeof body.generationRequestId === "string" ? body.generationRequestId : "",
      generationType: mode,
      sourceType: body.sourceType as GenerationUsageMetadata["sourceType"],
      chunkCount: body.chunkCount as number,
      chunkIndex: body.chunkIndex as number,
      pageCount: body.pageCount === null ? null : body.pageCount as number,
    });
    if ((chunk && (chunk.index !== metadata.chunkIndex || chunk.total !== metadata.chunkCount)) || (!chunk && (metadata.chunkIndex !== 0 || metadata.chunkCount !== 1))) {
      throw new UsagePersistenceError("Generation section information is inconsistent.", "invalid_generation_request", 400);
    }

    context = await usageRequestContext(request);
    await reserveGenerationRequest(context.db, context.actor, metadata);
    const claimed = await claimGenerationChunk(context.db, context.actor, metadata);
    claimedRequestId = claimed.id;

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      const generated = await callGemini(notes, mode, settings, apiKey);
      await recordGenerationChunk(context.db, claimed.id, metadata.chunkIndex, "ai", generated.model);
      claimedRequestId = null;
      return usageResponse(context, { items: generated.items, source: "ai" });
    }

    if (!smartFallbackAllowed()) throw new ProviderConfigurationError();
    const items = mode === "flashcards" ? localFlashcards(notes, settings) : localQuiz(notes, settings);
    const minimum = Math.min(4, settings.count);
    if (items.length < minimum) {
      throw new GenerationValidationError("Add a little more detail so we can create useful study material.");
    }
    await recordGenerationChunk(context.db, claimed.id, metadata.chunkIndex, "smart-fallback", null);
    claimedRequestId = null;
    return usageResponse(context, { items, source: "smart-fallback" });
  } catch (error) {
    if (context && metadata && claimedRequestId) {
      try { await failGenerationRequest(context.db, context.actor, metadata.generationRequestId); } catch { /* Preserve the original generation error. */ }
    }
    if (error instanceof GenerationValidationError) {
      const payload = { error: error.message, code: "generation_validation_failed" };
      return context ? usageResponse(context, payload, 400) : Response.json(payload, { status: 400 });
    }
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    if (error instanceof ProviderConfigurationError) {
      const payload = { error: error.message, code: "provider_not_configured" };
      return context ? usageResponse(context, payload, 503) : Response.json(payload, { status: 503 });
    }
    const payload = { error: "Something went wrong generating your study material. Try again or shorten your notes.", code: "generation_failed" };
    return context ? usageResponse(context, payload, 500) : Response.json(payload, { status: 500 });
  }
}
