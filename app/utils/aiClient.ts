import type { GenerationChunkContext, GenerationRequestSettings, GenerationResult, StudyMode } from "../types";

export async function generateStudyMaterial(notes: string, mode: StudyMode, settings: GenerationRequestSettings, chunk?: GenerationChunkContext): Promise<GenerationResult> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes, mode, settings, chunk }),
      signal: controller.signal,
    });

    const payload = await response.json() as GenerationResult & { error?: string };
    if (!response.ok || !Array.isArray(payload.items)) {
      throw new Error(payload.error || "Generation failed");
    }
    return payload;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("This is taking longer than expected. Please try again.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
