import type { NextStudyAction, RetentionDashboard, ReturningState } from "../services/retentionTypes.ts";
import type { StudyPlanTodaySummary } from "../services/studyPlanTypes.ts";

const DAY = 86_400_000;

export const RETENTION_THRESHOLDS = {
  catchUpDueCards: 50,
  catchUpBatchSize: 20,
  normalReviewBatchSize: 50,
  continuationDays: 14,
  inactiveDays: 7,
  longInactiveDays: 30,
  urgentExamDays: 3,
} as const;

export type ContinuationCandidate = NextStudyAction & { lastActivityAt: number; learningRank: number };

export type RetentionPriorityInput = {
  dueCount: number;
  newAvailableCount: number;
  reviewedToday: number;
  plan: StudyPlanTodaySummary | null;
  repeatedMistakes: number;
  unresolvedMistakes: number;
  weakTopic: null | { title: string; studySetId: string | null; actionHref: string | null };
  continuation: NextStudyAction | null;
  aiLimitReached: boolean;
};

function minutesForCards(cards: number) {
  return Math.max(5, Math.ceil(cards * 0.65));
}

export function reviewBatchSize(dueCount: number, plannedMinutes = 0) {
  const base = dueCount > RETENTION_THRESHOLDS.catchUpDueCards
    ? RETENTION_THRESHOLDS.catchUpBatchSize
    : Math.min(Math.max(dueCount, 0), RETENTION_THRESHOLDS.normalReviewBatchSize);
  if (!base || plannedMinutes < 10) return base;
  return Math.max(5, Math.min(base, Math.floor(plannedMinutes / 0.65)));
}

function planAction(plan: StudyPlanTodaySummary, examPriority: boolean): NextStudyAction | null {
  const task = plan.nextTask;
  if (!task?.actionHref) return null;
  return {
    type: "study_plan",
    returnReason: examPriority ? "exam_preparation" : "study_plan",
    title: task.title,
    detail: `${task.estimatedMinutes} planned min · ${plan.completedTasks} of ${plan.totalTasks} tasks complete`,
    label: plan.completedTasks > 0 ? "Continue Today's Plan" : "Start Studying",
    destination: task.actionHref,
    estimatedMinutes: task.estimatedMinutes,
    requiresAi: task.type === "ask_buddy",
  };
}

export function getNextStudyAction(input: RetentionPriorityInput): NextStudyAction | null {
  const urgentPlan = Boolean(input.plan?.examDate && !input.plan.examPassed && input.plan.daysUntilExam !== null && input.plan.daysUntilExam <= RETENTION_THRESHOLDS.urgentExamDays);
  const examAction = input.plan ? planAction(input.plan, urgentPlan) : null;
  if (urgentPlan && examAction && (!examAction.requiresAi || !input.aiLimitReached)) return examAction;

  if (input.dueCount > 0) {
    const batch = reviewBatchSize(input.dueCount, input.plan?.plannedMinutes || 0);
    const catchUp = input.dueCount > RETENTION_THRESHOLDS.catchUpDueCards;
    return {
      type: "flashcard_review",
      returnReason: "due_reviews",
      title: catchUp ? `Quick Catch-Up: ${batch} cards` : `Review ${input.dueCount} due card${input.dueCount === 1 ? "" : "s"}`,
      detail: catchUp ? `A manageable ${batch}-card session from your ${input.dueCount}-card backlog.` : "Strengthen what is ready before learning something new.",
      label: catchUp ? "Start Quick Catch-Up" : "Start Studying",
      destination: `/review?limit=${batch}`,
      estimatedMinutes: minutesForCards(batch),
      requiresAi: false,
    };
  }

  if (!input.plan?.examPassed && examAction && (!examAction.requiresAi || !input.aiLimitReached)) return examAction;
  if (input.plan && !input.plan.examPassed) {
    const next = planAction(input.plan, false);
    if (next && (!next.requiresAi || !input.aiLimitReached)) return next;
    if (input.plan.needsRebalance) return { type: "study_plan", returnReason: "study_plan", title: "Let’s continue your study plan", detail: "Review the missed day and rebalance the remaining work without losing completed tasks.", label: "Update My Plan", destination: "/study-plan", estimatedMinutes: 5, requiresAi: false };
  }

  if (input.repeatedMistakes > 0) return {
    type: "mistake_review", returnReason: "mistakes", title: `Fix ${input.repeatedMistakes} repeated mistake${input.repeatedMistakes === 1 ? "" : "s"}`,
    detail: "Work through the highest-priority corrections already in your notebook.", label: "Fix Mistakes", destination: "/mistakes?review=1", estimatedMinutes: Math.min(15, Math.max(5, input.repeatedMistakes * 3)), requiresAi: false,
  };

  if (input.weakTopic) return {
    type: "weak_topic", returnReason: "weak_topic", title: `Practice ${input.weakTopic.title}`,
    detail: "Recent performance shows this topic needs focused practice.", label: "Practice Topic",
    destination: input.weakTopic.studySetId ? `/study/${encodeURIComponent(input.weakTopic.studySetId)}` : input.weakTopic.actionHref || "/progress",
    estimatedMinutes: 10, requiresAi: false,
  };

  if (input.unresolvedMistakes > 0) return {
    type: "mistake_review", returnReason: "mistakes", title: `Review ${input.unresolvedMistakes} mistake${input.unresolvedMistakes === 1 ? "" : "s"}`,
    detail: "Revisit saved corrections without generating new content.", label: "Start Smart Review", destination: "/mistakes?review=1", estimatedMinutes: Math.min(15, Math.max(5, input.unresolvedMistakes * 2)), requiresAi: false,
  };

  if (input.continuation && (!input.continuation.requiresAi || !input.aiLimitReached)) return input.continuation;

  if (input.plan?.examPassed) return { type: "study_plan", returnReason: "study_plan", title: "Your exam date has passed", detail: "Archive this plan or create a new goal when you’re ready.", label: "Update Study Plan", destination: "/study-plan", estimatedMinutes: 5, requiresAi: false };

  if (input.newAvailableCount > 0) {
    const batch = Math.min(input.newAvailableCount, 20);
    return { type: "maintenance_review", returnReason: "due_reviews", title: `Learn ${batch} new card${batch === 1 ? "" : "s"}`, detail: "A short maintenance review from your saved material.", label: "Start Review", destination: `/review?limit=${batch}`, estimatedMinutes: minutesForCards(batch), requiresAi: false };
  }
  return null;
}

export function classifyReturningState(lastActivityAt: number | null, now: number, hasStudyData: boolean): ReturningState {
  if (!hasStudyData || lastActivityAt === null) return "new";
  const days = Math.max(0, Math.floor((now - lastActivityAt) / DAY));
  if (days >= RETENTION_THRESHOLDS.longInactiveDays) return "long_inactive";
  if (days >= RETENTION_THRESHOLDS.inactiveDays) return "inactive";
  return "recent";
}

export function returnMessage(state: ReturningState, nextAction: NextStudyAction | null) {
  if (state === "inactive" || state === "long_inactive") {
    if (nextAction?.type === "flashcard_review") return `Welcome back. Buddy prepared a manageable review to help you continue today.`;
    return "Welcome back. Let’s continue with one useful next step.";
  }
  return null;
}

export function caughtUpToday(nextAction: NextStudyAction | null, plan: StudyPlanTodaySummary | null) {
  return !nextAction && (!plan || plan.totalTasks === 0 || plan.completedTasks >= plan.totalTasks);
}

export type RetentionToday = RetentionDashboard["today"];
