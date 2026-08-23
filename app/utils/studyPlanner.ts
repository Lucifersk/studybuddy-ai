import type { PlannerDayDraft, PlannerDueGroup, PlannerMistakes, PlannerTaskDraft, PlannerTopic, WeeklyAvailability } from "../services/studyPlanTypes";

const DAY = 86_400_000;
export const STUDY_PLAN_HORIZON_DAYS = 7;
export const MIN_DAILY_MINUTES = 10;
export const MAX_DAILY_MINUTES = 240;
export const MAX_REVIEW_BLOCK_MINUTES = 30;

function isoDate(value: Date) { return value.toISOString().slice(0, 10); }
function dateAtUtc(value: string) { return new Date(`${value}T00:00:00.000Z`); }
export function addPlanDays(value: string, count: number) { const date = dateAtUtc(value); date.setUTCDate(date.getUTCDate() + count); return isoDate(date); }
export function planDaysBetween(from: string, to: string) { return Math.round((dateAtUtc(to).getTime() - dateAtUtc(from).getTime()) / DAY); }
export function weekdayKey(value: string) { return String(dateAtUtc(value).getUTCDay()); }

export function normalizeAvailability(defaultDailyMinutes: number, value?: Partial<WeeklyAvailability> | null): WeeklyAvailability {
  const fallback = Math.max(MIN_DAILY_MINUTES, Math.min(MAX_DAILY_MINUTES, Math.round(defaultDailyMinutes)));
  return Object.fromEntries(Array.from({ length: 7 }, (_, day) => {
    const raw = value?.[String(day)];
    return [String(day), raw === undefined ? fallback : Math.max(0, Math.min(MAX_DAILY_MINUTES, Math.round(Number(raw) || 0)))];
  }));
}

function topicPriority(topic: PlannerTopic, daysUntilExam: number | null) {
  const base = topic.status === "needs_review" ? 82 : topic.status === "developing" ? 68 : topic.status === "insufficient_data" ? 54 : topic.status === "good" ? 38 : 24;
  const trend = topic.trend === "needs_attention" ? 10 : topic.trend === "improving" ? -3 : 0;
  const exam = daysUntilExam !== null && daysUntilExam <= 3 && topic.status !== "strong" ? 12 : daysUntilExam !== null && daysUntilExam <= 14 ? 5 : 0;
  return base + trend + exam + (topic.score === null ? 0 : (100 - topic.score) / 20);
}

function taskForTopic(topic: PlannerTopic, minutes: number, daysUntilExam: number | null): PlannerTaskDraft {
  const nearExam = daysUntilExam !== null && daysUntilExam <= 7;
  const finalDays = daysUntilExam !== null && daysUntilExam <= 3;
  const type = (topic.status === "needs_review" || topic.status === "developing") && topic.studySetId ? "adaptive_practice" : nearExam && topic.hasQuiz && topic.studySetId ? "quiz" : topic.chapterId ? "lecture_chapter" : "topic_review";
  const prefix = type === "adaptive_practice" ? "Adaptive practice" : type === "quiz" ? "Test" : type === "lecture_chapter" ? "Review chapter" : "Strengthen";
  const reason = finalDays
    ? "Exam is close, so this high-value recall task focuses on a weaker area."
    : topic.status === "needs_review" ? "Recent quiz or flashcard evidence shows this topic needs attention."
      : topic.status === "developing" ? "This topic is developing and benefits from another focused pass."
        : topic.status === "insufficient_data" ? "A short practice block will create enough evidence to personalize future plans."
          : "A light maintenance block helps keep this topic available for recall.";
  return { type, title: `${prefix}: ${topic.title}`, reason, estimatedMinutes: minutes, priority: topicPriority(topic, daysUntilExam), studySetId: topic.studySetId, lectureId: topic.lectureId, chapterId: topic.chapterId, topicKey: topic.key };
}

function dailyTopicLimit(minutes: number) { return minutes <= 20 ? 2 : minutes <= 45 ? 3 : minutes <= 90 ? 4 : 5; }

export function buildStudyPlanDays(input: {
  today: string;
  examDate: string | null;
  defaultDailyMinutes: number;
  availability: WeeklyAvailability;
  topics: PlannerTopic[];
  dueGroups: PlannerDueGroup[];
  mistakes?: PlannerMistakes;
}): PlannerDayDraft[] {
  const examDistance = input.examDate ? Math.max(0, planDaysBetween(input.today, input.examDate)) : null;
  const horizon = examDistance === null ? STUDY_PLAN_HORIZON_DAYS : Math.max(1, Math.min(STUDY_PLAN_HORIZON_DAYS, examDistance + 1));
  const topics = [...input.topics].sort((a, b) => topicPriority(b, examDistance) - topicPriority(a, examDistance) || a.title.localeCompare(b.title));
  const due = [...input.dueGroups].filter((group) => group.dueCount > 0).sort((a, b) => b.dueCount - a.dueCount || a.title.localeCompare(b.title));
  return Array.from({ length: horizon }, (_, index) => {
    const date = addPlanDays(input.today, index);
    const availableMinutes = input.availability[weekdayKey(date)] ?? input.defaultDailyMinutes;
    if (!availableMinutes) return { date, availableMinutes: 0, tasks: [] };
    const daysUntilExam = input.examDate ? Math.max(0, planDaysBetween(date, input.examDate)) : null;
    const tasks: PlannerTaskDraft[] = [];
    let remaining = availableMinutes;
    if (due.length) {
      const group = due[index % due.length];
      const reviewMinutes = Math.min(MAX_REVIEW_BLOCK_MINUTES, Math.max(10, Math.round(availableMinutes * .35)), Math.max(10, Math.ceil(group.dueCount * .75)), remaining);
      tasks.push({ type: "flashcard_review", title: `Review due cards: ${group.title}`, reason: `${group.dueCount} cards are due or overdue; the backlog is capped so it will not take over the whole day.`, estimatedMinutes: reviewMinutes, priority: 100 + Math.min(20, group.dueCount / 5), studySetId: group.studySetId, lectureId: null, chapterId: null, topicKey: `study-set:${group.studySetId}` });
      remaining -= reviewMinutes;
    }
    if (input.mistakes?.unresolvedCount && remaining >= 10 && (index === 0 || input.mistakes.repeatedCount > 2 && index % 2 === 0)) {
      const minutes = Math.min(15, remaining);
      tasks.push({ type: "mistake_review", title: "Fix My Mistakes", reason: `${input.mistakes.unresolvedCount} unresolved mistake${input.mistakes.unresolvedCount === 1 ? "" : "s"}${input.mistakes.repeatedCount ? `, including ${input.mistakes.repeatedCount} repeated` : ""}, are ready for focused recall.`, estimatedMinutes: minutes, priority: 96 + Math.min(12, input.mistakes.repeatedCount * 2), studySetId: null, lectureId: null, chapterId: null, topicKey: "mistake-notebook" });
      remaining -= minutes;
    }
    const maximumTopics = Math.max(0, dailyTopicLimit(availableMinutes) - tasks.length);
    for (let offset = 0; offset < topics.length && tasks.filter((task) => task.type !== "flashcard_review").length < maximumTopics && remaining >= 10; offset += 1) {
      const topic = topics[(index + offset) % topics.length];
      if (tasks.some((task) => task.topicKey === topic.key)) continue;
      const slotsLeft = Math.max(1, maximumTopics - tasks.filter((task) => task.type !== "flashcard_review").length);
      const minutes = Math.min(30, Math.max(10, Math.floor(remaining / slotsLeft / 5) * 5));
      tasks.push(taskForTopic(topic, minutes, daysUntilExam));
      remaining -= minutes;
    }
    if (availableMinutes >= 45 && remaining >= 10 && tasks.length) {
      tasks.push({ type: "recap", title: "Quick recall recap", reason: "Finish by recalling the main ideas without looking at the answers.", estimatedMinutes: Math.min(15, remaining), priority: 20, studySetId: null, lectureId: null, chapterId: null, topicKey: null });
    }
    return { date, availableMinutes, tasks };
  });
}
