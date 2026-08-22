import type { GenerationChunkContext, GenerationRequestSettings, StudyMode } from "../../types";
import {
  GenerationValidationError,
  buildGenerationPrompt,
  localFlashcards,
  localQuiz,
  parseGenerationRequestSettings,
  validateGeneratedItems,
} from "../../utils/generationEngine.ts";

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
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: buildGenerationPrompt(notes, mode, settings) }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.35 },
    }),
  });
  if (!response.ok) throw new Error("AI provider request failed.");
  const body = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const raw = body.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error("AI provider returned an empty response.");
  return validateGeneratedItems(mode, JSON.parse(cleanJson(raw)), settings.count);
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { notes?: unknown; mode?: unknown; settings?: unknown; chunk?: unknown };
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

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      const items = await callGemini(notes, mode, settings, apiKey);
      return Response.json({ items, source: "ai" });
    }

    const items = mode === "flashcards" ? localFlashcards(notes, settings) : localQuiz(notes, settings);
    const minimum = Math.min(4, settings.count);
    if (items.length < minimum) {
      return Response.json({ error: "Add a little more detail so we can create useful study material." }, { status: 400 });
    }
    return Response.json({ items, source: "smart-fallback" });
  } catch (error) {
    if (error instanceof GenerationValidationError) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ error: "Something went wrong generating your study material. Try again or shorten your notes." }, { status: 500 });
  }
}
