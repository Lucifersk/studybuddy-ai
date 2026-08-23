import type { Difficulty } from "../types";

export type MistakeSourceType = "quiz_incorrect" | "adaptive_incorrect" | "adaptive_skipped" | "flashcard_again" | "flashcard_repeated_hard" | "misconception" | "teach_back_gap";
export type MistakeStatus = "unresolved" | "reviewing" | "improving" | "resolved";
export type MistakeReviewRating = "still_confused" | "getting_better" | "got_it";

export type MistakeRecord = {
  id: string;
  topicKey: string;
  topicTitle: string;
  sourceType: MistakeSourceType;
  sourceLabel: "Quiz" | "Flashcards" | "Adaptive" | "Tutor";
  prompt: string;
  userAnswer: string | null;
  correctAnswer: string | null;
  explanation: string | null;
  difficulty: Difficulty | null;
  status: MistakeStatus;
  mistakeCount: number;
  successfulReviewCount: number;
  successfulStreak: number;
  confusedReviewCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  nextReviewAt: string | null;
  resolvedAt: string | null;
  priority: number;
  source: { studySetId: string | null; lectureId: string | null; chapterId: string | null; conversationId: string | null; href: string | null };
};

export type MistakeNotebookData = {
  generatedAt: string;
  summary: { needsReview: number; repeated: number; improving: number; resolved: number };
  topics: Array<{ key: string; title: string; count: number }>;
  mistakes: MistakeRecord[];
};

