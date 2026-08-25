import type { StudyPlanTaskType } from "./studyPlanTypes.ts";

export type ReturnReason = "due_reviews" | "study_plan" | "weak_topic" | "mistakes" | "unfinished_study" | "exam_preparation" | "none";
export type RetentionActionType = "flashcard_review" | "study_plan" | "mistake_review" | "weak_topic" | "unfinished_study" | "maintenance_review";
export type ReturningState = "new" | "recent" | "inactive" | "long_inactive";

export type NextStudyAction = {
  type: RetentionActionType;
  returnReason: ReturnReason;
  title: string;
  detail: string;
  label: string;
  destination: string;
  estimatedMinutes: number | null;
  requiresAi: boolean;
};

export type RetentionPlanTask = {
  id: string;
  title: string;
  type: StudyPlanTaskType;
  status: "pending" | "completed" | "skipped" | "unavailable";
  estimatedMinutes: number;
  actionHref: string | null;
};

export type RetentionDashboard = {
  localDate: string;
  returnReason: ReturnReason;
  nextAction: NextStudyAction | null;
  continuation: NextStudyAction | null;
  today: {
    plannedMinutes: number;
    completedTasks: number;
    totalTasks: number;
    dueCards: number;
    reviewBatchSize: number;
    weakTopics: number;
    repeatedMistakes: number;
    actualActivityCount: number;
    reviewedCards: number;
    quizzesCompleted: number;
    adaptiveSessionsCompleted: number;
    mistakesReviewed: number;
    planTasksCompleted: number;
    caughtUp: boolean;
    tasks: RetentionPlanTask[];
  };
  exam: null | { title: string; examDate: string; daysUntilExam: number; passed: boolean };
  returning: { state: ReturningState; message: string | null; lastActivityAt: string | null };
};

