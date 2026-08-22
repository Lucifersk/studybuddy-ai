import type { Flashcard, QuizQuestion, StudyMode } from "../../types";

export const runtime = "edge";

const cleanJson = (raw: string) => raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

function sentencesFrom(notes: string) {
  const sentences = notes
    .replace(/\r/g, " ")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.replace(/^[-•*\d.)\s]+/, "").trim())
    .filter((sentence) => sentence.length >= 24);
  return sentences.length >= 4 ? sentences : notes.split(/[,;]\s+/).filter((sentence) => sentence.length >= 15);
}

function localFlashcards(notes: string): Flashcard[] {
  const sentences = sentencesFrom(notes).slice(0, 12);
  return sentences.map((answer, index) => {
    const definition = answer.match(/^(.{2,48}?)\s+(?:is|are|means|refers to)\s+(.+)/i);
    if (definition) {
      return { question: `What ${index % 2 ? "does" : "is"} ${definition[1].trim()}${index % 2 ? " mean" : ""}?`, answer };
    }
    const subject = answer.split(/\s+/).slice(0, 5).join(" ").replace(/[,:;.]$/, "");
    return { question: `What should you remember about ${subject}?`, answer };
  }).slice(0, Math.max(8, Math.min(12, sentences.length)));
}

function localQuiz(notes: string): QuizQuestion[] {
  const sentences = sentencesFrom(notes).slice(0, 10);
  const pool = sentences.map((sentence) => sentence.length > 115 ? `${sentence.slice(0, 112)}…` : sentence);
  return sentences.map((sentence, index) => {
    const subject = sentence.split(/\s+/).slice(0, 5).join(" ").replace(/[,:;.]$/, "");
    const correct = pool[index];
    const distractors = [1, 2, 3].map((offset) => pool[(index + offset) % pool.length] || "None of the above");
    const correctIndex = index % 4;
    const options = [...distractors];
    options.splice(correctIndex, 0, correct);
    return { question: `Which statement best explains ${subject}?`, options: options.slice(0, 4), correctIndex };
  });
}

function validate(mode: StudyMode, parsed: unknown): Flashcard[] | QuizQuestion[] {
  if (!Array.isArray(parsed) || parsed.length < 4) throw new Error("The response did not contain enough study items.");
  if (mode === "flashcards") {
    const items = parsed.filter((item): item is Flashcard => Boolean(item && typeof item.question === "string" && typeof item.answer === "string"));
    if (items.length < 4) throw new Error("Invalid flashcards returned.");
    return items.slice(0, 12);
  }
  const items = parsed.filter((item): item is QuizQuestion => Boolean(
    item && typeof item.question === "string" && Array.isArray(item.options) && item.options.length === 4 && Number.isInteger(item.correctIndex) && item.correctIndex >= 0 && item.correctIndex <= 3,
  ));
  if (items.length < 4) throw new Error("Invalid quiz returned.");
  return items.slice(0, 10);
}

async function callGemini(notes: string, mode: StudyMode, apiKey: string) {
  const instructions = mode === "flashcards"
    ? "Generate 8-12 concise flashcards for exam revision. Each must test one specific concept. Return ONLY a JSON array: [{\"question\":\"...\",\"answer\":\"...\"}]"
    : "Generate 8-10 multiple-choice questions for exam revision. Each must have exactly 4 plausible options and one correct answer. Return ONLY a JSON array: [{\"question\":\"...\",\"options\":[\"...\",\"...\",\"...\",\"...\"],\"correctIndex\":0}]";
  const model = process.env.GEMINI_MODEL || "gemini-3.7-flash";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `${instructions}\n\nNotes:\n${notes}` }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.35 },
    }),
  });
  if (!response.ok) throw new Error("AI provider request failed.");
  const body = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const raw = body.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error("AI provider returned an empty response.");
  return validate(mode, JSON.parse(cleanJson(raw)));
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { notes?: string; mode?: StudyMode };
    const notes = body.notes?.trim() || "";
    const mode = body.mode;
    const words = notes.split(/\s+/).filter(Boolean).length;
    if (!mode || !["flashcards", "quiz"].includes(mode) || words < 5 || words > 2000) {
      return Response.json({ error: "Please add between 5 and 2,000 words of notes." }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      const items = await callGemini(notes, mode, apiKey);
      return Response.json({ items, source: "ai" });
    }

    const items = mode === "flashcards" ? localFlashcards(notes) : localQuiz(notes);
    if (items.length < 4) return Response.json({ error: "Add a little more detail so we can create useful study material." }, { status: 400 });
    return Response.json({ items, source: "smart-fallback" });
  } catch {
    return Response.json({ error: "Something went wrong generating your study material. Try again or shorten your notes." }, { status: 500 });
  }
}
