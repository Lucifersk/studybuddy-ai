import type {
  LectureChunkExtraction,
  LectureNotesDepth,
  LectureNotesDocument,
  LectureNotesGenerationInput,
} from "../services/lectureNotesTypes.ts";

const DEPTHS = new Set<LectureNotesDepth>(["concise", "standard", "detailed"]);
const MAX_TRANSCRIPT_CHARS = 2_000_000;
const MAX_TEXT = 8_000;

export class LectureNotesValidationError extends Error {
  constructor(message: string) { super(message); this.name = "LectureNotesValidationError"; }
}

function objectValue(value: unknown, label = "AI notes") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LectureNotesValidationError(`${label} are invalid.`);
  return value as Record<string, unknown>;
}

function cleanText(value: unknown, max = MAX_TEXT) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function stringList(value: unknown, maxItems: number, maxLength = 1_500) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanText(item, maxLength)).filter(Boolean).slice(0, maxItems);
}

export function parseLectureNotesGenerationInput(value: unknown): LectureNotesGenerationInput {
  const row = objectValue(value, "Lecture note settings");
  const transcript = typeof row.transcript === "string" ? row.transcript.trim() : "";
  if (transcript.length < 80) throw new LectureNotesValidationError(`The transcript sent for notes has only ${transcript.length} characters. Add at least 80 characters (a few complete sentences) before generating grounded notes.`);
  if (transcript.length > MAX_TRANSCRIPT_CHARS) throw new LectureNotesValidationError("This transcript is too large to process safely.");
  const depth = row.depth;
  if (typeof depth !== "string" || !DEPTHS.has(depth as LectureNotesDepth)) throw new LectureNotesValidationError("Choose a valid notes depth.");
  const subject = cleanText(row.subject, 80);
  const examType = cleanText(row.examType, 80);
  if (!subject || !examType) throw new LectureNotesValidationError("Subject and study context are required.");
  return { transcript, depth: depth as LectureNotesDepth, subject, examType, includeBuddyExamples: row.includeBuddyExamples === true };
}

export function chunkLectureTranscript(transcript: string, targetWords = 1_800, maxWords = 2_000) {
  if (!Number.isInteger(targetWords) || !Number.isInteger(maxWords) || targetWords < 200 || maxWords < targetWords) throw new Error("Invalid lecture chunk limits.");
  const words = transcript.trim().split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  for (let start = 0; start < words.length;) {
    let end = Math.min(start + targetWords, words.length);
    if (end < words.length) {
      const hardEnd = Math.min(start + maxWords, words.length);
      for (let cursor = end; cursor < hardEnd; cursor += 1) {
        if (/[.!?][”'"]?$/.test(words[cursor])) { end = cursor + 1; break; }
      }
    }
    chunks.push(words.slice(start, end).join(" "));
    start = end;
  }
  return chunks;
}

export function validateLectureChunkExtraction(value: unknown): LectureChunkExtraction {
  const row = objectValue(value, "Lecture extraction");
  const concepts = Array.isArray(row.concepts) ? row.concepts.map((value) => {
    const concept = objectValue(value, "Lecture concept");
    return { title: cleanText(concept.title, 160), explanation: cleanText(concept.explanation, 2_000), details: stringList(concept.details, 12) };
  }).filter((item) => item.title && item.explanation).slice(0, 20) : [];
  const definitions = Array.isArray(row.definitions) ? row.definitions.map((value) => {
    const definition = objectValue(value, "Lecture definition");
    return { term: cleanText(definition.term, 160), definition: cleanText(definition.definition, 1_500) };
  }).filter((item) => item.term && item.definition).slice(0, 30) : [];
  return {
    overview: cleanText(row.overview, 2_500), concepts, definitions,
    lecturerExamples: Array.isArray(row.lecturerExamples) ? row.lecturerExamples.map((value) => {
      const example = objectValue(value, "Lecturer example");
      return { title: cleanText(example.title, 160), explanation: cleanText(example.explanation, 1_500) };
    }).filter((item) => item.title && item.explanation).slice(0, 20) : [],
    importantFacts: stringList(row.importantFacts, 30),
    emphasizedPoints: stringList(row.emphasizedPoints, 20),
    unclearPoints: stringList(row.unclearPoints, 20),
  };
}

export function validateLectureNotesDocument(value: unknown): LectureNotesDocument {
  const row = objectValue(value);
  const keyConcepts = Array.isArray(row.keyConcepts) ? row.keyConcepts.map((value) => {
    const concept = objectValue(value, "Key concept");
    return {
      title: cleanText(concept.title, 160), explanation: cleanText(concept.explanation, 2_500),
      detailedPoints: stringList(concept.detailedPoints, 16), simpleExplanation: cleanText(concept.simpleExplanation, 1_500),
      whyItMatters: cleanText(concept.whyItMatters, 1_500), commonConfusion: cleanText(concept.commonConfusion, 1_500) || null,
      connections: stringList(concept.connections, 8), activeRecallQuestions: stringList(concept.activeRecallQuestions, 2, 500),
    };
  }).filter((item) => item.title && item.explanation && item.activeRecallQuestions.length).slice(0, 24) : [];
  const definitions = Array.isArray(row.definitions) ? row.definitions.map((value) => {
    const definition = objectValue(value, "Definition");
    return { term: cleanText(definition.term, 160), definition: cleanText(definition.definition, 1_500), simpleWords: cleanText(definition.simpleWords, 1_000) || null, sourceType: definition.sourceType === "simplification" ? "simplification" as const : "lecture" as const };
  }).filter((item) => item.term && item.definition).slice(0, 50) : [];
  const examples = (value: unknown, sourceType: "lecture" | "ai_example") => Array.isArray(value) ? value.map((item) => {
    const example = objectValue(item, "Example");
    return { title: cleanText(example.title, 160), explanation: cleanText(example.explanation, 1_500), sourceType };
  }).filter((item) => item.title && item.explanation).slice(0, 24) : [];
  const questions = Array.isArray(row.checkUnderstanding) ? row.checkUnderstanding.map((value) => {
    const question = objectValue(value, "Check question");
    return { question: cleanText(question.question, 500), answer: cleanText(question.answer, 1_500) };
  }).filter((item) => item.question && item.answer).slice(0, 5) : [];
  const document: LectureNotesDocument = {
    version: 1, overview: cleanText(row.overview, 4_000), keyConcepts, definitions,
    detailedNotes: stringList(row.detailedNotes, 80, 2_000), lecturerExamples: examples(row.lecturerExamples, "lecture"),
    buddyExamples: examples(row.buddyExamples, "ai_example"), importantFacts: stringList(row.importantFacts, 50),
    emphasizedPoints: stringList(row.emphasizedPoints, 30), keyTakeaways: stringList(row.keyTakeaways, 20),
    checkUnderstanding: questions, unclearPoints: stringList(row.unclearPoints, 30),
  };
  if (!document.overview || !document.keyConcepts.length || document.checkUnderstanding.length < 3) throw new LectureNotesValidationError("The AI response did not contain complete, usable lecture notes.");
  return document;
}

function sentences(text: string) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((item) => item.trim()).filter((item) => item.length >= 35);
}

export function localLectureExtraction(transcript: string): LectureChunkExtraction {
  const source = sentences(transcript);
  const selected = source.slice(0, 14);
  const definitions = selected.map((sentence) => sentence.match(/^(.{2,70}?)\s+(?:is|are|means|refers to)\s+(.+)/i)).filter(Boolean).slice(0, 10).map((match) => ({ term: match![1].trim(), definition: match![2].trim() }));
  return {
    overview: selected.slice(0, 3).join(" "),
    concepts: selected.slice(0, 8).map((sentence, index) => ({ title: `Lecture point ${index + 1}`, explanation: sentence, details: [] })),
    definitions, lecturerExamples: [], importantFacts: selected.slice(0, 10), emphasizedPoints: [],
    unclearPoints: source.length ? [] : ["The transcript did not contain enough complete sentences to identify clear concepts."],
  };
}

export function localLectureSynthesis(extractions: LectureChunkExtraction[], input: LectureNotesGenerationInput): LectureNotesDocument {
  const extractedConcepts = extractions.flatMap((item) => item.concepts);
  const facts = extractions.flatMap((item) => item.importantFacts);
  const concepts = (extractedConcepts.length ? extractedConcepts : facts.slice(0, 1).map((fact) => ({ title: "Main lecture point", explanation: fact, details: [] }))).slice(0, input.depth === "concise" ? 5 : input.depth === "detailed" ? 16 : 10);
  const takeaways = facts.slice(0, input.depth === "concise" ? 5 : 10);
  const questionAnswers = takeaways.length ? Array.from({ length: Math.min(5, Math.max(3, takeaways.length)) }, (_, index) => takeaways[index % takeaways.length]) : [];
  return validateLectureNotesDocument({
    version: 1,
    overview: extractions.map((item) => item.overview).filter(Boolean).slice(0, 4).join(" ") || facts.slice(0, 3).join(" "),
    keyConcepts: concepts.map((concept) => ({
      ...concept, detailedPoints: concept.details, simpleExplanation: concept.explanation,
      whyItMatters: "This was included as a major point in the lecture transcript.", commonConfusion: null, connections: [],
      activeRecallQuestions: [`How would you explain ${concept.title} using the lecture?`],
    })),
    definitions: extractions.flatMap((item) => item.definitions).map((item) => ({ ...item, simpleWords: null, sourceType: "lecture" })),
    detailedNotes: facts, lecturerExamples: extractions.flatMap((item) => item.lecturerExamples).map((item) => ({ ...item, sourceType: "lecture" })),
    buddyExamples: [], importantFacts: facts, emphasizedPoints: extractions.flatMap((item) => item.emphasizedPoints), keyTakeaways: takeaways,
    checkUnderstanding: questionAnswers.map((answer, index) => ({ question: `What was lecture takeaway ${index + 1}?`, answer })),
    unclearPoints: extractions.flatMap((item) => item.unclearPoints),
  });
}
