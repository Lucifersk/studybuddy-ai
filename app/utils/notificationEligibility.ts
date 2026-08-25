import type { NotificationPreferences, ReminderSignals, ReminderType, StudyReminder } from "../services/notificationTypes.ts";

export const NOTIFICATION_LIMITS = {
  externalPerDay: 1,
  externalPerWeek: 5,
  batchSize: 50,
  maxAttempts: 3,
  retryDelayMs: 15 * 60_000,
  largeBacklog: 50,
  examStages: [30, 14, 7, 3, 1] as readonly number[],
  inactivityStages: [3, 7, 14] as readonly number[],
} as const;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  paused: false,
  inAppEnabled: true,
  emailEnabled: false,
  dueReviewEnabled: true,
  studyPlanEnabled: true,
  examReminderEnabled: true,
  mistakeReviewEnabled: true,
  weeklySummaryEnabled: false,
  quietHoursEnabled: true,
  quietHoursStart: "22:00",
  quietHoursEnd: "07:00",
  preferredReminderTime: "08:00",
  timezone: "UTC",
  timezoneOffsetMinutes: 0,
};

export function timeToMinute(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]); const minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
}

export function isQuietHour(localMinute: number, start: string, end: string) {
  const startMinute = timeToMinute(start); const endMinute = timeToMinute(end);
  if (startMinute === null || endMinute === null || startMinute === endMinute) return false;
  return startMinute < endMinute
    ? localMinute >= startMinute && localMinute < endMinute
    : localMinute >= startMinute || localMinute < endMinute;
}

export function localClock(now: number, timezone: string, fallbackOffsetMinutes = 0) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now);
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return { localDate: `${value.year}-${value.month}-${value.day}`, localMinute: Number(value.hour) * 60 + Number(value.minute), dayOfWeek: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(value.weekday) };
  } catch {
    const shifted = new Date(now - fallbackOffsetMinutes * 60_000);
    return { localDate: shifted.toISOString().slice(0, 10), localMinute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(), dayOfWeek: shifted.getUTCDay() };
  }
}

function zonedEpoch(localDate: string, timezone: string, fallbackOffsetMinutes: number) {
  const target = Date.parse(`${localDate}T00:00:00Z`);
  try {
    let guess = target;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23" }).formatToParts(guess);
      const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
      const rendered = Date.UTC(Number(value.year),Number(value.month)-1,Number(value.day),Number(value.hour),Number(value.minute),Number(value.second));
      guess += target - rendered;
    }
    return guess;
  } catch { return target + fallbackOffsetMinutes * 60_000; }
}

export function zonedDayBounds(localDate: string, timezone: string, fallbackOffsetMinutes = 0) {
  const nextDate = new Date(Date.parse(`${localDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0,10);
  return { start: zonedEpoch(localDate,timezone,fallbackOffsetMinutes), end: zonedEpoch(nextDate,timezone,fallbackOffsetMinutes) };
}

function reminder(type: ReminderType, signals: ReminderSignals, title: string, body: string, actionLabel: string, actionHref: string): StudyReminder {
  return { type, title, body, actionLabel, actionHref, localDate: signals.localDate, expiresAt: signals.dayEndsAt };
}

export function getBestReminderForUser(signals: ReminderSignals, preferences: NotificationPreferences, channel: "in_app" | "email"): StudyReminder | null {
  if (channel === "email" && (preferences.paused || !preferences.emailEnabled)) return null;
  if (channel === "in_app" && !preferences.inAppEnabled) return null;
  if (signals.doneForToday) return null;

  if (preferences.examReminderEnabled && signals.examDays !== null && NOTIFICATION_LIMITS.examStages.includes(signals.examDays) && signals.pendingPlanTasks > 0) {
    const subject = signals.examDays === 1 ? "Your exam is tomorrow" : `${signals.examDays} days until your exam`;
    return reminder("exam", signals, subject, "Your highest-priority study plan task is ready.", "Open Today’s Plan", "/dashboard");
  }
  if (preferences.dueReviewEnabled && signals.dueCards > 0) {
    return signals.dueCards > NOTIFICATION_LIMITS.largeBacklog
      ? reminder("due_review", signals, "Your Buddy AI review is ready", "A quick catch-up review is ready when you are.", "Start Quick Catch-Up", "/review?limit=20")
      : reminder("due_review", signals, "Your Buddy AI review is ready", `${signals.dueCards} flashcard${signals.dueCards === 1 ? " is" : "s are"} ready for review.`, "Start Review", `/review?limit=${Math.min(50, signals.dueCards)}`);
  }
  if (preferences.studyPlanEnabled && signals.pendingPlanTasks > 0) return reminder("study_plan", signals, "Today’s study plan is ready", `You have ${signals.pendingPlanTasks} task${signals.pendingPlanTasks === 1 ? "" : "s"} left today${signals.plannedMinutes ? ` · ${signals.plannedMinutes} min planned` : ""}.`, "Open Today’s Plan", "/dashboard");
  if (preferences.mistakeReviewEnabled && signals.repeatedMistakes > 0) return reminder("mistake_review", signals, "A quick correction review is ready", `${signals.repeatedMistakes} repeated mistake${signals.repeatedMistakes === 1 ? " is" : "s are"} ready for a private review.`, "Review Mistakes", "/mistakes?review=1");
  if (preferences.mistakeReviewEnabled && signals.weakTopicTitle) return reminder("weak_topic", signals, "Focused practice is ready", "One saved topic could use another practice session.", "Open Today", "/dashboard");
  if (signals.activePlan && signals.inactiveDays !== null && NOTIFICATION_LIMITS.inactivityStages.includes(signals.inactiveDays)) return reminder("inactivity", signals, "Your study plan is ready when you are", "Your plan can be rebalanced when you’re ready to continue.", "Continue Plan", "/study-plan");
  if (preferences.weeklySummaryEnabled && signals.dayOfWeek === 1 && signals.weeklyStudyDays > 0) return reminder("weekly_progress", signals, "Your week with Buddy AI", `You studied on ${signals.weeklyStudyDays} day${signals.weeklyStudyDays === 1 ? "" : "s"}, reviewed ${signals.weeklyCardsReviewed} cards, and completed ${signals.weeklyQuizzes} quiz${signals.weeklyQuizzes === 1 ? "" : "zes"}.`, "View Progress", "/progress");
  return null;
}

export function reminderDedupeKey(userId: string, reminder: StudyReminder, channel: "email" | "in_app") {
  const stage = reminder.type === "exam" ? reminder.title.match(/^\d+/)?.[0] || "1" : "daily";
  return `${userId}:${channel}:${reminder.type}:${reminder.localDate}:${stage}`;
}

export function externalTimingAllowed(signals: ReminderSignals, preferences: NotificationPreferences) {
  if (preferences.quietHoursEnabled && isQuietHour(signals.localMinute, preferences.quietHoursStart, preferences.quietHoursEnd)) return false;
  const preferred = timeToMinute(preferences.preferredReminderTime) ?? 480;
  return signals.localMinute >= preferred;
}
