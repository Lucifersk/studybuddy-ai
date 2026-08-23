import type { LectureStudyMaterialSummary } from "./lectureStudyTypes.ts";

export type LectureTranscriptSegmentInput = {
  text: string;
  durationSeconds: number;
};

export type LectureChapter = {
  id: string;
  lectureId: string;
  position: number;
  title: string;
  summary: string;
  startTimeSeconds: number | null;
  endTimeSeconds: number | null;
  startTextOffset: number;
  endTextOffset: number;
  keyConcepts: string[];
  studyRelevant: boolean;
  studyMaterial: LectureStudyMaterialSummary;
  createdAt: string;
  updatedAt: string;
};

export type LectureChapterCollection = {
  chapters: LectureChapter[];
  sourceTranscriptHash: string | null;
  sourceTranscriptUpdatedAt: string | null;
  stale: boolean;
  provider: string | null;
  model: string | null;
  hasStudyMaterial: boolean;
};

export type ChapterCandidate = {
  title: string;
  summary: string;
  startUnit: number;
  endUnit: number;
  keyConcepts: string[];
  studyRelevant: boolean;
};

export type TranscriptUnit = {
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
  wordCount: number;
};

export type TranscriptUnitChunk = {
  units: TranscriptUnit[];
  startUnit: number;
  endUnit: number;
};

export const EMPTY_CHAPTER_COLLECTION: LectureChapterCollection = {
  chapters: [], sourceTranscriptHash: null, sourceTranscriptUpdatedAt: null,
  stale: false, provider: null, model: null, hasStudyMaterial: false,
};
