import type { GenerationChunkContext, GenerationRequestSettings, GenerationResult, StudyMode } from "../types";
import type { GenerationUsageMetadata, UsageSummary } from "../services/usageTypes";

type ErrorPayload = { error?: string; message?: string; code?: string; usage?: UsageSummary };

export class GenerationRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly usage?: UsageSummary;

  constructor(message: string, code: string, status: number, usage?: UsageSummary) {
    super(message);
    this.name = "GenerationRequestError";
    this.code = code;
    this.status = status;
    this.usage = usage;
  }
}

async function readPayload<T>(response: Response): Promise<T & ErrorPayload> {
  try {
    return await response.json() as T & ErrorPayload;
  } catch {
    return {} as T & ErrorPayload;
  }
}

export async function loadUsageSummary(): Promise<UsageSummary> {
  const response = await fetch("/api/usage", { cache: "no-store" });
  const payload = await readPayload<{ usage?: UsageSummary }>(response);
  if (!response.ok || !payload.usage) throw new GenerationRequestError(payload.message || payload.error || "Usage information is unavailable.", payload.code || "usage_unavailable", response.status);
  return payload.usage;
}

export async function generateStudyMaterial(
  notes: string,
  mode: StudyMode,
  settings: GenerationRequestSettings,
  usage: Omit<GenerationUsageMetadata, "generationType">,
  chunk?: GenerationChunkContext,
): Promise<GenerationResult> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes, mode, settings, chunk, ...usage }),
      signal: controller.signal,
    });

    const payload = await readPayload<GenerationResult>(response);
    if (!response.ok || !Array.isArray(payload.items)) {
      throw new GenerationRequestError(payload.message || payload.error || "Generation failed", payload.code || "generation_failed", response.status, payload.usage);
    }
    return payload;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new GenerationRequestError("This is taking longer than expected. Please try again.", "generation_timeout", 408);
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function generationLifecycleRequest(generationRequestId: string, action: "complete" | "cancel") {
  const response = await fetch("/api/usage/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ generationRequestId, action }),
  });
  const payload = await readPayload<{ usage?: UsageSummary; canceled?: boolean; duplicate?: boolean }>(response);
  if (!response.ok) throw new GenerationRequestError(payload.message || payload.error || "Generation tracking failed.", payload.code || "generation_tracking_failed", response.status, payload.usage);
  return payload;
}

export async function completeGenerationRequest(generationRequestId: string) {
  const payload = await generationLifecycleRequest(generationRequestId, "complete");
  if (!payload.usage) throw new GenerationRequestError("Usage information is unavailable.", "usage_unavailable", 503);
  return payload.usage;
}

export async function cancelGenerationRequest(generationRequestId: string) {
  await generationLifecycleRequest(generationRequestId, "cancel");
}
