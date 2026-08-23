import type { ChapterCandidate, TranscriptUnit, TranscriptUnitChunk } from "../services/lectureChapterTypes.ts";

const TRANSITION = /^(?:now\s+(?:let(?:'s| us)|we(?:'ll| will))\s+(?:move|turn|switch)|next\s+(?:we(?:'ll| will)|let(?:'s| us))|another\s+(?:important\s+)?topic|moving\s+on|let(?:'s| us)\s+(?:discuss|look at|consider)|the\s+next\s+(?:topic|concept))/i;
const ADMIN = /\b(?:assignment|deadline|due\s+(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday)|attendance|office hours|good morning|welcome back|take a break|class dismissed)\b/i;
const STOP = new Set(["about", "after", "again", "also", "another", "because", "before", "being", "between", "could", "discuss", "during", "every", "first", "from", "going", "have", "into", "lecture", "more", "move", "next", "only", "other", "should", "some", "than", "that", "their", "there", "these", "they", "this", "those", "through", "today", "topic", "using", "very", "what", "when", "where", "which", "while", "with", "would"]);

export class LectureChapterValidationError extends Error {
  constructor(message: string) { super(message); this.name = "LectureChapterValidationError"; }
}

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function transcriptFingerprint(text: string) {
  let first = 2166136261;
  let second = 2246822507;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489909);
  }
  return `${text.length.toString(36)}-${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
}

export function buildTranscriptUnits(transcript: string): TranscriptUnit[] {
  const units: TranscriptUnit[] = [];
  const pattern = /[^.!?\n]+(?:[.!?]+[”'"]?|$)/g;
  for (const match of transcript.matchAll(pattern)) {
    const raw = match[0];
    const leading = raw.match(/^\s*/)?.[0].length || 0;
    const trailing = raw.match(/\s*$/)?.[0].length || 0;
    const text = raw.trim();
    if (!text) continue;
    const startOffset = (match.index || 0) + leading;
    units.push({ index: units.length, text, startOffset, endOffset: (match.index || 0) + raw.length - trailing, wordCount: text.split(/\s+/).length });
  }
  if (!units.length && transcript.trim()) {
    const startOffset = transcript.indexOf(transcript.trim());
    units.push({ index: 0, text: transcript.trim(), startOffset, endOffset: startOffset + transcript.trim().length, wordCount: transcript.trim().split(/\s+/).length });
  }
  return units;
}

export function chunkTranscriptUnits(units: TranscriptUnit[], targetWords = 1_800, maxWords = 2_000): TranscriptUnitChunk[] {
  const chunks: TranscriptUnitChunk[] = [];
  for (let start = 0; start < units.length;) {
    let words = 0;
    let end = start;
    while (end < units.length && (words < targetWords || end === start)) {
      if (words && words + units[end].wordCount > maxWords) break;
      words += units[end].wordCount;
      end += 1;
    }
    const selected = units.slice(start, end);
    chunks.push({ units: selected, startUnit: selected[0].index, endUnit: selected.at(-1)!.index });
    start = end;
  }
  return chunks;
}

function keyConcepts(text: string) {
  const counts = new Map<string, number>();
  for (const word of text.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) || []) {
    if (STOP.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, 5).map(([word]) => word.replace(/\b\w/g, (letter) => letter.toUpperCase()));
}

function chapterTitle(text: string, concepts: string[]) {
  const transitionRemoved = text.replace(TRANSITION, "").replace(/^[\s,:—-]+/, "");
  const definition = transitionRemoved.match(/^(.{3,70}?)\s+(?:is|are|means|refers to)\b/i)?.[1];
  const source = definition || concepts.slice(0, 3).join(" & ") || transitionRemoved;
  const words = source.replace(/[.!?].*$/, "").trim().split(/\s+/).slice(0, 8).join(" ");
  return words ? words.replace(/^\w/, (letter) => letter.toUpperCase()).slice(0, 100) : "Lecture Overview";
}

function candidateFromRange(units: TranscriptUnit[], start: number, end: number): ChapterCandidate {
  const selected = units.slice(start, end + 1);
  const text = selected.map((unit) => unit.text).join(" ");
  const concepts = keyConcepts(text);
  const studyRelevant = !(ADMIN.test(text) && selected.length <= 3);
  return {
    title: studyRelevant ? chapterTitle(selected[0]?.text || text, concepts) : "Administrative Notes",
    summary: selected.slice(0, 2).map((unit) => unit.text).join(" ").slice(0, 650),
    startUnit: selected[0]?.index ?? start,
    endUnit: selected.at(-1)?.index ?? end,
    keyConcepts: concepts,
    studyRelevant,
  };
}

export function localChapterCandidates(units: TranscriptUnit[]) {
  if (!units.length) return [];
  const boundaries = [0];
  for (let index = 1; index < units.length; index += 1) if (TRANSITION.test(units[index].text)) boundaries.push(index);
  const totalWords = units.reduce((sum, unit) => sum + unit.wordCount, 0);
  if (boundaries.length === 1 && totalWords > 2_500) {
    const target = Math.min(12, Math.max(2, Math.round(totalWords / 1_200)));
    const wordsPerChapter = Math.ceil(totalWords / target);
    let words = 0;
    for (let index = 0; index < units.length - 1; index += 1) {
      words += units[index].wordCount;
      if (words >= wordsPerChapter) { boundaries.push(index + 1); words = 0; }
    }
  }
  return boundaries.sort((a, b) => a - b).map((start, index, all) => candidateFromRange(units, start, (all[index + 1] ?? units.length) - 1));
}

export function validateChapterCandidates(value: unknown, units: TranscriptUnit[]): ChapterCandidate[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LectureChapterValidationError("Chapter output is invalid.");
  const chapters = (value as { chapters?: unknown }).chapters;
  if (!Array.isArray(chapters)) throw new LectureChapterValidationError("Chapter output is incomplete.");
  const validUnitIds = new Set(units.map((unit) => unit.index));
  return chapters.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    const title = cleanText(row.title, 100);
    const summary = cleanText(row.summary, 700);
    const startUnit = Number(row.startUnit);
    const endUnit = Number(row.endUnit);
    const concepts = Array.isArray(row.keyConcepts) ? row.keyConcepts.map((value) => cleanText(value, 80)).filter(Boolean).slice(0, 8) : [];
    if (!title || !summary || !Number.isInteger(startUnit) || !Number.isInteger(endUnit) || endUnit < startUnit || !validUnitIds.has(startUnit) || !validUnitIds.has(endUnit)) return null;
    return { title, summary, startUnit, endUnit, keyConcepts: concepts, studyRelevant: row.studyRelevant !== false };
  }).filter((item): item is ChapterCandidate => Boolean(item)).slice(0, 30);
}

export function finalizeChapterCandidates(candidates: ChapterCandidate[], units: TranscriptUnit[]) {
  if (!units.length) throw new LectureChapterValidationError("The transcript does not contain readable chapter content.");
  const usable = candidates.filter((item) => item.startUnit >= 0 && item.startUnit < units.length).sort((left, right) => left.startUnit - right.startUnit);
  const source = usable.length ? usable : localChapterCandidates(units);
  const starts = [...new Set([0, ...source.map((item) => Math.max(0, Math.min(units.length - 1, item.startUnit)))])].sort((a, b) => a - b).slice(0, 15);
  const chapters = starts.map((start, index) => {
    const end = (starts[index + 1] ?? units.length) - 1;
    const closest = source.reduce((best, item) => Math.abs(item.startUnit - start) < Math.abs(best.startUnit - start) ? item : best, source[0]);
    const fallback = candidateFromRange(units, start, end);
    return { ...fallback, title: closest?.title || fallback.title, summary: closest?.summary || fallback.summary, keyConcepts: closest?.keyConcepts.length ? closest.keyConcepts : fallback.keyConcepts, studyRelevant: closest?.studyRelevant ?? fallback.studyRelevant, startUnit: start, endUnit: end };
  });
  return chapters;
}
