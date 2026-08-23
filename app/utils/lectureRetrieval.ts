import type { LectureChapter } from "../services/lectureChapterTypes.ts";
import type { RetrievedLectureChunk } from "../services/lectureTutorTypes.ts";
import { buildTranscriptUnits } from "./lectureChapters.ts";

const DIMENSIONS = 256;
const STOP = new Set(["a","an","and","are","as","at","be","because","by","can","did","do","does","for","from","had","has","have","how","i","in","into","is","it","lecture","me","my","of","on","or","say","said","that","the","their","this","to","was","what","when","where","which","who","why","will","with","would","your"]);
const BROAD_INTENT = /\b(?:summari[sz]e|main idea|overview|important concepts|most important|revise|whole lecture|entire lecture|quiz me|test me|teach me|this chapter|this topic|explain this|give me (?:a|another) hint|another hint)\b/i;

export type RetrievalChunkDraft = {
  position: number;
  chapterId: string | null;
  chapterTitle: string | null;
  startTextOffset: number;
  endTextOffset: number;
  startTimeSeconds: number | null;
  endTimeSeconds: number | null;
  wordCount: number;
  embedding: number[];
};

type TimingSegment = { start_text_offset: number; end_text_offset: number; start_time_seconds: number; end_time_seconds: number };

export function retrievalTerms(text: string) {
  return (text.toLocaleLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_+-]*/gu) || [])
    .map((word) => word.length > 5 ? word.replace(/(?:ing|ed|es|s)$/i, "") : word)
    .filter((word) => word.length > 2 && !STOP.has(word));
}

function tokenHash(token: string) {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) hash = Math.imul(hash ^ token.charCodeAt(index), 16777619);
  return hash >>> 0;
}

export function localLectureEmbedding(text: string) {
  const vector = Array<number>(DIMENSIONS).fill(0);
  const terms = retrievalTerms(text);
  const features = [...terms, ...terms.slice(0, -1).map((term, index) => `${term}_${terms[index + 1]}`)];
  for (const feature of features) {
    const hash = tokenHash(feature);
    vector[hash % DIMENSIONS] += hash & 1 ? 1 : -1;
  }
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => Number((value / magnitude).toFixed(5)));
}

export function cosineSimilarity(left: number[], right: number[]) {
  const length = Math.min(left.length, right.length);
  let score = 0;
  for (let index = 0; index < length; index += 1) score += left[index] * right[index];
  return score;
}

function timeAt(segments: TimingSegment[], offset: number, end = false) {
  const item = segments.find((segment) => end ? segment.end_text_offset === offset : segment.start_text_offset === offset);
  return item ? Number(end ? item.end_time_seconds : item.start_time_seconds) : null;
}

export function buildLectureRetrievalChunks(transcript: string, chapters: Array<Pick<LectureChapter, "id" | "title" | "keyConcepts" | "startTextOffset" | "endTextOffset">>, segments: TimingSegment[] = [], targetWords = 190, maxWords = 260): RetrievalChunkDraft[] {
  const units = buildTranscriptUnits(transcript);
  const chunks: RetrievalChunkDraft[] = [];
  const chapterForUnit = (unitIndex: number) => {
    const unit = units[unitIndex];
    const midpoint = unit.startOffset + Math.floor((unit.endOffset - unit.startOffset) / 2);
    return chapters.find((item) => midpoint >= item.startTextOffset && midpoint < item.endTextOffset) || null;
  };
  for (let start = 0; start < units.length;) {
    let words = 0;
    let end = start;
    let stoppedAtChapterBoundary = false;
    const startChapter = chapterForUnit(start);
    while (end < units.length && (words < targetWords || end === start)) {
      const nextChapter = chapterForUnit(end);
      if (end > start && nextChapter?.id !== startChapter?.id) { stoppedAtChapterBoundary = true; break; }
      if (words > 0 && words + units[end].wordCount > maxWords) break;
      words += units[end].wordCount;
      end += 1;
    }
    const selected = units.slice(start, Math.max(end, start + 1));
    const startOffset = selected[0].startOffset;
    const endOffset = selected.at(-1)!.endOffset;
    const midpoint = startOffset + Math.floor((endOffset - startOffset) / 2);
    const chapter = chapters.find((item) => midpoint >= item.startTextOffset && midpoint < item.endTextOffset) || startChapter;
    const source = transcript.slice(startOffset, endOffset);
    const embeddingSource = `${chapter?.title || ""} ${(chapter?.keyConcepts || []).join(" ")} ${source}`;
    chunks.push({ position: chunks.length, chapterId: chapter?.id || null, chapterTitle: chapter?.title || null, startTextOffset: startOffset, endTextOffset: endOffset, startTimeSeconds: timeAt(segments, startOffset), endTimeSeconds: timeAt(segments, endOffset, true), wordCount: words, embedding: localLectureEmbedding(embeddingSource) });
    if (end >= units.length) break;
    start = stoppedAtChapterBoundary ? end : Math.max(start + 1, end - 1);
  }
  return chunks;
}

type IndexedChunk = Omit<RetrievedLectureChunk, "text" | "score" | "label"> & { embedding: number[]; chapterTitle: string | null };

export function rankLectureChunks(question: string, indexed: IndexedChunk[], transcript: string, topK = 5): RetrievedLectureChunk[] {
  if (!indexed.length) return [];
  if (BROAD_INTENT.test(question)) {
    const count = Math.min(topK, indexed.length);
    return Array.from({ length: count }, (_, index) => indexed[Math.min(indexed.length - 1, Math.floor(index * indexed.length / count))])
      .map((item) => ({ ...item, text: transcript.slice(item.startTextOffset, item.endTextOffset).trim(), score: 1, label: item.chapterTitle ? `From your lecture — ${item.chapterTitle}` : `From your lecture — section ${item.position + 1}` }));
  }
  const queryTerms = new Set(retrievalTerms(question));
  const queryEmbedding = localLectureEmbedding(question);
  const ranked = indexed.map((item) => {
    const text = transcript.slice(item.startTextOffset, item.endTextOffset).trim();
    const textTerms = new Set(retrievalTerms(`${item.chapterTitle || ""} ${text}`));
    const overlap = [...queryTerms].filter((term) => textTerms.has(term)).length;
    const vectorScore = cosineSimilarity(queryEmbedding, item.embedding);
    return { ...item, text, overlap, score: vectorScore + Math.min(.6, overlap * .16), label: item.chapterTitle ? `From your lecture — ${item.chapterTitle}` : `From your lecture — section ${item.position + 1}` };
  }).sort((left, right) => right.score - left.score || left.position - right.position);
  if (!ranked[0] || (ranked[0].overlap === 0 && ranked[0].score < .16)) return [];
  const selected = ranked.slice(0, topK).filter((item, index) => index < 2 || item.overlap > 0 || item.score >= .2);
  return selected;
}
