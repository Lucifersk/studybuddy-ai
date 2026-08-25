import type { DashboardData, DashboardLecture, DashboardStudySet } from "./dashboardTypes.ts";
import type { LearningInsightsSummary, TopicInsight } from "./learningAnalyticsTypes.ts";
import type { PlanOverview } from "./planPersistence.ts";
import type { RetentionDashboard, NextStudyAction } from "./retentionTypes.ts";
import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { StudyPlanTodaySummary } from "./studyPlanTypes.ts";
import { localDayBounds } from "../utils/spacedRepetition.ts";
import { RETENTION_THRESHOLDS, caughtUpToday, classifyReturningState, getNextStudyAction, returnMessage, reviewBatchSize, type ContinuationCandidate } from "../utils/retentionPriority.ts";

type RetentionActivityRow = {
  reviewed_cards: number;
  quizzes_completed: number;
  adaptive_sessions_completed: number;
  mistakes_reviewed: number;
  plan_tasks_completed: number;
};

type LastActivityRow = { last_activity_at: number | null };

export type RetentionSignals = {
  dashboard: DashboardData;
  lectures: DashboardLecture[];
  learningInsights: LearningInsightsSummary;
  todayPlan: StudyPlanTodaySummary | null;
  mistakes: { unresolved: number; repeated: number };
  planOverview: PlanOverview;
};

function safeOffset(value: number) {
  return Number.isFinite(value) ? Math.max(-840, Math.min(840, Math.trunc(value))) : 0;
}

export function retentionLocalDate(now: number, timezoneOffsetMinutes: number) {
  const shifted = new Date(now - safeOffset(timezoneOffsetMinutes) * 60_000);
  return shifted.toISOString().slice(0, 10);
}

function recentEnough(value: string, now: number) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp >= now - RETENTION_THRESHOLDS.continuationDays * 86_400_000;
}

function studySetContinuation(set: DashboardStudySet, now: number): ContinuationCandidate | null {
  if (!recentEnough(set.lastStudiedAt, now)) return null;
  const lastActivityAt = Date.parse(set.lastStudiedAt);
  if (set.flashcardCount > 0 && set.reviewNewCount > 0) return {
    type: "unfinished_study", returnReason: "unfinished_study", title: `Study ${set.title} flashcards`, detail: `${set.flashcardCount} saved cards are ready when you are.`, label: "Continue Studying", destination: `/study/${encodeURIComponent(set.id)}`, estimatedMinutes: 10, requiresAi: false, lastActivityAt, learningRank: 4,
  };
  if (set.quizQuestionCount > 0 && set.latestScore === null) return {
    type: "unfinished_study", returnReason: "unfinished_study", title: `Take the ${set.title} quiz`, detail: `${set.quizQuestionCount} saved questions are ready to practice.`, label: "Continue Studying", destination: `/study/${encodeURIComponent(set.id)}`, estimatedMinutes: 10, requiresAi: false, lastActivityAt, learningRank: 3,
  };
  return null;
}

function lectureContinuation(lecture: DashboardLecture, now: number): ContinuationCandidate | null {
  if (!recentEnough(lecture.lastStudiedAt, now)) return null;
  const lastActivityAt = Date.parse(lecture.lastStudiedAt);
  if (lecture.flashcardCount > 0 || lecture.quizQuestionCount > 0) return {
    type: "unfinished_study", returnReason: "unfinished_study", title: `Study ${lecture.title}`, detail: lecture.flashcardCount > 0 ? `${lecture.flashcardCount} lecture flashcards are ready.` : `${lecture.quizQuestionCount} lecture quiz questions are ready.`, label: "Continue Lecture", destination: `/lecture/${encodeURIComponent(lecture.id)}`, estimatedMinutes: 12, requiresAi: false, lastActivityAt, learningRank: 4,
  };
  if (lecture.hasAiNotes) return {
    type: "unfinished_study", returnReason: "unfinished_study", title: `Continue ${lecture.title}`, detail: "Your lecture notes are ready to study.", label: "Continue Lecture", destination: `/lecture/${encodeURIComponent(lecture.id)}?tab=notes`, estimatedMinutes: 10, requiresAi: false, lastActivityAt, learningRank: 3,
  };
  return {
    type: "unfinished_study", returnReason: "unfinished_study", title: `Continue ${lecture.title}`, detail: "The transcript is ready if you want to create study notes.", label: "Create Study Notes", destination: `/lecture/${encodeURIComponent(lecture.id)}?tab=notes`, estimatedMinutes: 10, requiresAi: true, lastActivityAt, learningRank: 1,
  };
}

export function getMeaningfulContinuation(studySets: DashboardStudySet[], lectures: DashboardLecture[], aiLimitReached: boolean, now = Date.now()): NextStudyAction | null {
  const candidates = [...studySets.map((set) => studySetContinuation(set, now)), ...lectures.map((lecture) => lectureContinuation(lecture, now))]
    .filter((item): item is ContinuationCandidate => Boolean(item) && (!item?.requiresAi || !aiLimitReached))
    .sort((a, b) => b.learningRank - a.learningRank || b.lastActivityAt - a.lastActivityAt);
  if (!candidates[0]) return null;
  const candidate = candidates[0];
  return { type: candidate.type, returnReason: candidate.returnReason, title: candidate.title, detail: candidate.detail, label: candidate.label, destination: candidate.destination, estimatedMinutes: candidate.estimatedMinutes, requiresAi: candidate.requiresAi };
}

function weakTopic(insights: LearningInsightsSummary): TopicInsight | null {
  return insights.weakTopics.find((topic) => topic.confidence !== "limited") || insights.weakTopics[0] || null;
}

export async function getRetentionDashboard(db: D1DatabaseLike, userId: string, signals: RetentionSignals, timezoneOffsetMinutes = 0, now = Date.now()): Promise<RetentionDashboard> {
  const offset = safeOffset(timezoneOffsetMinutes);
  const day = localDayBounds(now, offset);
  const [activity, lastActivity] = await Promise.all([
    db.prepare(`SELECT
      (SELECT COUNT(*) FROM flashcard_review_events WHERE user_id=? AND reviewed_at>=? AND reviewed_at<?) reviewed_cards,
      (SELECT COUNT(*) FROM quiz_attempts WHERE user_id=? AND completed_at>=? AND completed_at<?) quizzes_completed,
      (SELECT COUNT(*) FROM adaptive_practice_sessions WHERE user_id=? AND status='completed' AND completed_at>=? AND completed_at<?) adaptive_sessions_completed,
      (SELECT COUNT(*) FROM mistake_review_events WHERE user_id=? AND reviewed_at>=? AND reviewed_at<?) mistakes_reviewed,
      (SELECT COUNT(*) FROM study_plan_tasks WHERE user_id=? AND status='completed' AND completed_at>=? AND completed_at<?) plan_tasks_completed
    `).bind(userId, day.start, day.end, userId, day.start, day.end, userId, day.start, day.end, userId, day.start, day.end, userId, day.start, day.end).first<RetentionActivityRow>(),
    db.prepare(`SELECT MAX(activity_at) last_activity_at FROM (
      SELECT MAX(reviewed_at) activity_at FROM flashcard_review_events WHERE user_id=?
      UNION ALL SELECT MAX(completed_at) FROM quiz_attempts WHERE user_id=?
      UNION ALL SELECT MAX(completed_at) FROM adaptive_practice_sessions WHERE user_id=? AND status='completed'
      UNION ALL SELECT MAX(reviewed_at) FROM mistake_review_events WHERE user_id=?
      UNION ALL SELECT MAX(completed_at) FROM study_plan_tasks WHERE user_id=? AND status='completed'
    )`).bind(userId, userId, userId, userId, userId).first<LastActivityRow>(),
  ]);

  const aiLimitReached = signals.planOverview.usage.ai.limitReached;
  const continuation = getMeaningfulContinuation(signals.dashboard.studySets, signals.lectures, aiLimitReached, now);
  const weak = weakTopic(signals.learningInsights);
  const nextAction = getNextStudyAction({
    dueCount: signals.dashboard.review.dueCount,
    newAvailableCount: signals.dashboard.review.newAvailableCount,
    reviewedToday: signals.dashboard.review.reviewedToday,
    plan: signals.todayPlan,
    repeatedMistakes: signals.mistakes.repeated,
    unresolvedMistakes: signals.mistakes.unresolved,
    weakTopic: weak ? { title: weak.title, studySetId: weak.studySetId, actionHref: weak.actions.find((action) => action.primary)?.href || weak.actions[0]?.href || null } : null,
    continuation,
    aiLimitReached,
  });
  const reviewedCards = Number(activity?.reviewed_cards || 0);
  const quizzesCompleted = Number(activity?.quizzes_completed || 0);
  const adaptiveSessionsCompleted = Number(activity?.adaptive_sessions_completed || 0);
  const mistakesReviewed = Number(activity?.mistakes_reviewed || 0);
  const planTasksCompleted = Number(activity?.plan_tasks_completed || 0);
  const actualActivityCount = (reviewedCards > 0 ? 1 : 0) + quizzesCompleted + adaptiveSessionsCompleted + (mistakesReviewed > 0 ? 1 : 0);
  const hasStudyData = signals.dashboard.progress.totalStudySets > 0 || signals.dashboard.progress.totalLectures > 0 || signals.todayPlan !== null;
  const lastActivityAt = lastActivity?.last_activity_at === null || lastActivity?.last_activity_at === undefined ? null : Number(lastActivity.last_activity_at);
  const returningState = classifyReturningState(lastActivityAt, now, hasStudyData);
  const exam = signals.todayPlan?.examDate ? { title: signals.todayPlan.title, examDate: signals.todayPlan.examDate, daysUntilExam: signals.todayPlan.daysUntilExam || 0, passed: signals.todayPlan.examPassed } : null;

  return {
    localDate: retentionLocalDate(now, offset),
    returnReason: nextAction?.returnReason || "none",
    nextAction,
    continuation,
    today: {
      plannedMinutes: signals.todayPlan?.plannedMinutes || 0,
      completedTasks: signals.todayPlan?.completedTasks || 0,
      totalTasks: signals.todayPlan?.totalTasks || 0,
      dueCards: signals.dashboard.review.dueCount,
      reviewBatchSize: reviewBatchSize(signals.dashboard.review.dueCount, signals.todayPlan?.plannedMinutes || 0),
      weakTopics: signals.learningInsights.overview.needsReview + signals.learningInsights.overview.developing,
      repeatedMistakes: signals.mistakes.repeated,
      actualActivityCount,
      reviewedCards,
      quizzesCompleted,
      adaptiveSessionsCompleted,
      mistakesReviewed,
      planTasksCompleted,
      caughtUp: caughtUpToday(nextAction, signals.todayPlan),
      tasks: signals.todayPlan?.tasks || [],
    },
    exam,
    returning: { state: returningState, message: returnMessage(returningState, nextAction), lastActivityAt: lastActivityAt === null ? null : new Date(lastActivityAt).toISOString() },
  };
}
