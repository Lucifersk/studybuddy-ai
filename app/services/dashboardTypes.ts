import type { Flashcard, FlashcardReviewState, GenerationSettings, MaterialSource, PdfExtractionMethod, QuizQuestion } from "../types";

export type DashboardStudySet = {
  id: string;
  title: string;
  sourceType: MaterialSource;
  sourceFileName: string | null;
  flashcardCount: number;
  quizQuestionCount: number;
  latestScore: number | null;
  reviewDueCount: number;
  reviewNewCount: number;
  createdAt: string;
  updatedAt: string;
  lastStudiedAt: string;
};

export type DashboardQuizAttempt = {
  id: string;
  studySetId: string;
  studySetTitle: string;
  score: number;
  totalQuestions: number;
  percentage: number;
  completedAt: string;
};

export type DashboardData = {
  studySets: DashboardStudySet[];
  recentAttempts: DashboardQuizAttempt[];
  progress: {
    totalStudySets: number;
    totalAttempts: number;
    averageScore: number | null;
  };
  review: {
    dueCount: number;
    newCount: number;
    newAvailableCount: number;
    sessionCardCount: number;
    remainingDueCount: number;
    reviewedToday: number;
  };
};

export type ReviewFlashcard = Flashcard & {
  id: string;
  studySetId: string;
  studySetTitle: string;
  position: number;
  reviewState: FlashcardReviewState;
};

export type ReviewSession = {
  cards: ReviewFlashcard[];
  summary: DashboardData["review"] & { studySetId: string | null };
};

export type SavedStudySet = {
  studySet: {
    id: string;
    title: string;
    sourceType: MaterialSource;
    sourceText: string;
    sourceFileName: string | null;
    sourcePageCount: number | null;
    sourceWordCount: number;
    extractionMethod: PdfExtractionMethod | null;
    pdfStudyMode: "complete" | "selected" | "first-2000" | null;
    selectedPageStart: number | null;
    selectedPageEnd: number | null;
    studiedWordCount: number;
    generationSettings: GenerationSettings | null;
    createdAt: string;
    updatedAt: string;
  };
  flashcards: Array<Flashcard & { id: string; position: number }>;
  quiz: Array<QuizQuestion & { id: string; position: number }>;
  latestAttempt: DashboardQuizAttempt | null;
  review: {
    dueCount: number;
    newCount: number;
    readyCount: number;
  };
};

export type SavedQuizAttempt = {
  attempt: DashboardQuizAttempt;
  questions: Array<QuizQuestion & { id: string; position: number }>;
  answers: number[];
};
