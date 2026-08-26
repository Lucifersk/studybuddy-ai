export type ReminderType = "exam" | "due_review" | "study_plan" | "mistake_review" | "weak_topic" | "inactivity" | "weekly_progress" | "referral_reward";
export type ReminderChannel = "in_app" | "email";

export type NotificationPreferences = {
  paused: boolean;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  dueReviewEnabled: boolean;
  studyPlanEnabled: boolean;
  examReminderEnabled: boolean;
  mistakeReviewEnabled: boolean;
  weeklySummaryEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  preferredReminderTime: string;
  timezone: string;
  timezoneOffsetMinutes: number;
};

export type StudyReminder = {
  id?: string;
  type: ReminderType;
  title: string;
  body: string;
  actionLabel: string;
  actionHref: string;
  localDate: string;
  expiresAt: number;
};

export type NotificationSettingsResponse = {
  preferences: NotificationPreferences;
  supportedChannels: { inApp: true; email: boolean; push: false };
  emailStatus: "available" | "not_configured";
};

export type ReminderSignals = {
  localDate: string;
  localMinute: number;
  dayOfWeek: number;
  dayEndsAt: number;
  doneForToday: boolean;
  studiedToday: boolean;
  dueCards: number;
  pendingPlanTasks: number;
  plannedMinutes: number;
  examTitle: string | null;
  examDays: number | null;
  repeatedMistakes: number;
  weakTopicTitle: string | null;
  inactiveDays: number | null;
  activePlan: boolean;
  weeklyStudyDays: number;
  weeklyCardsReviewed: number;
  weeklyQuizzes: number;
  weeklyTopicsImproved: number;
};
