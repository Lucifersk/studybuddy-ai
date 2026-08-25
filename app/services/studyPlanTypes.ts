import type { MasteryStatus } from "./learningAnalyticsTypes";

export type StudyPlanMode = "exam" | "ongoing";
export type StudyPlanStatus = "active" | "completed" | "archived";
export type StudyPlanDayStatus = "upcoming" | "in_progress" | "completed" | "missed";
export type StudyPlanTaskStatus = "pending" | "completed" | "skipped" | "unavailable";
export type StudyPlanTaskType = "flashcard_review" | "mistake_review" | "topic_review" | "quiz" | "adaptive_practice" | "lecture_chapter" | "ask_buddy" | "recap";
export type WeeklyAvailability = Record<string, number>;

export type StudyPlanSource = {
  id: string;
  title: string;
  sourceType: "manual" | "pdf" | "lecture";
};

export type StudyPlanTask = {
  id: string;
  type: StudyPlanTaskType;
  title: string;
  reason: string;
  estimatedMinutes: number;
  priority: number;
  status: StudyPlanTaskStatus;
  studySetId: string | null;
  lectureId: string | null;
  chapterId: string | null;
  topicKey: string | null;
  actionHref: string | null;
  actionLabel: string | null;
};

export type StudyPlanDay = {
  id: string;
  date: string;
  availableMinutes: number;
  status: StudyPlanDayStatus;
  tasks: StudyPlanTask[];
  completedMinutes: number;
};

export type StudyPlanData = {
  plan: {
    id: string;
    title: string;
    mode: StudyPlanMode;
    examDate: string | null;
    status: StudyPlanStatus;
    defaultDailyMinutes: number;
    weeklyAvailability: WeeklyAvailability;
    selectedStudySetIds: string[] | null;
    createdAt: string;
    updatedAt: string;
  } | null;
  today: string;
  daysUntilExam: number | null;
  days: StudyPlanDay[];
  sources: StudyPlanSource[];
  summary: {
    completedTasks: number;
    totalTasks: number;
    completedMinutes: number;
    plannedMinutes: number;
    weakTopicCount: number;
    dueCardCount: number;
  };
};

export type PlannerTopic = {
  key: string;
  title: string;
  status: MasteryStatus;
  score: number | null;
  trend: "improving" | "stable" | "needs_attention" | null;
  studySetId: string | null;
  lectureId: string | null;
  chapterId: string | null;
  hasQuiz: boolean;
};

export type PlannerDueGroup = {
  studySetId: string;
  title: string;
  dueCount: number;
};

export type PlannerMistakes = { unresolvedCount: number; repeatedCount: number };

export type PlannerTaskDraft = Omit<StudyPlanTask, "id" | "status" | "actionHref" | "actionLabel">;
export type PlannerDayDraft = { date: string; availableMinutes: number; tasks: PlannerTaskDraft[] };

export type StudyPlanTodaySummary = {
  planId: string;
  title: string;
  mode: StudyPlanMode;
  examDate: string | null;
  daysUntilExam: number | null;
  examPassed: boolean;
  needsRebalance: boolean;
  completedTasks: number;
  totalTasks: number;
  plannedMinutes: number;
  nextTask: Pick<StudyPlanTask, "id" | "title" | "type" | "estimatedMinutes" | "actionHref" | "actionLabel"> | null;
  tasks: Array<Pick<StudyPlanTask, "id" | "title" | "type" | "status" | "estimatedMinutes" | "actionHref">>;
};
