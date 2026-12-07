import type { Flashcard, FlashcardReviewState, GenerationSettings, PdfExtractionMethod, QuizQuestion, StudySetSource } from "../types";
import type { LearningInsightsSummary } from "./learningAnalyticsTypes";
import type { StudyPlanTodaySummary } from "./studyPlanTypes";
import type { PlanOverview } from "./planPersistence";
import type { RetentionDashboard } from "./retentionTypes";
import type { StudyReminder } from "./notificationTypes";

export type DashboardStudySet = {
  id: string;
  title: string;
  sourceType: Exclude<StudySetSource, "lecture">;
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

export type DashboardLecture = {
  id: string;
  title: string;
  sourceType: "lecture";
  sourceFileName: null;
  durationSeconds: number;
  wordCount: number;
  hasAiNotes: boolean;
  flashcardCount: number;
  quizQuestionCount: number;
  chapterCount: number;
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
  lectures: DashboardLecture[];
  recentAttempts: DashboardQuizAttempt[];
  progress: {
    totalStudySets: number;
    totalLectures: number;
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
  learningInsights?: LearningInsightsSummary;
  todayPlan?: StudyPlanTodaySummary | null;
  mistakes?: { unresolved: number; repeated: number; top: Array<{ id: string; topicTitle: string; prompt: string; mistakeCount: number }> };
  planOverview?: PlanOverview;
  retention?: RetentionDashboard;
  notification?: StudyReminder | null;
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
    sourceType: StudySetSource;
    sourceText: string;
    sourcePageSpans: Array<{ pageNumber: number; start: number; end: number }> | null;
    sourceFileName: string | null;
    sourcePageCount: number | null;
    sourceWordCount: number;
    extractionMethod: PdfExtractionMethod | null;
    pdfStudyMode: "complete" | "selected" | "first-2000" | null;
    selectedPageStart: number | null;
    selectedPageEnd: number | null;
    studiedWordCount: number;
    generationSettings: GenerationSettings | null;
    lectureId: string | null;
    sourceChapterId: string | null;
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
    totalReviewed: number;
  };
  quizAttemptCount: number;
};

export type SavedQuizAttempt = {
  attempt: DashboardQuizAttempt;
  questions: Array<QuizQuestion & { id: string; position: number }>;
  answers: number[];
};
