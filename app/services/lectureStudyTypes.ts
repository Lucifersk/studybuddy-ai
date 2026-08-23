import type { GenerationSettings, Flashcard, QuizQuestion, StudyMode } from "../types.ts";

export type LectureStudyFocus = "balanced" | "key-concepts" | "exam-focus" | "definitions" | "difficult-concepts";

export type LectureStudyGenerationInput = {
  transcript: string;
  mode: StudyMode;
  focus: LectureStudyFocus;
  generationSettings: GenerationSettings;
};

export type LectureStudyGenerationResult = {
  mode: StudyMode;
  items: Flashcard[] | QuizQuestion[];
  source: "ai" | "smart-fallback";
  provider: string;
  model: string | null;
  chunkCount: number;
};

export type LectureStudyMaterialSummary = {
  studySetId: string | null;
  flashcardCount: number;
  quizQuestionCount: number;
  hasReviewHistory: boolean;
  quizAttemptCount: number;
  focus: LectureStudyFocus;
};

export const LECTURE_STUDY_FOCUSES: Array<{ value: LectureStudyFocus; label: string }> = [
  { value: "balanced", label: "Balanced" },
  { value: "key-concepts", label: "Key Concepts" },
  { value: "exam-focus", label: "Exam Focus" },
  { value: "definitions", label: "Definitions" },
  { value: "difficult-concepts", label: "Difficult Concepts" },
];
