import type { ChatGPTUser } from "../chatgpt-auth.ts";
import type { RetentionDashboard } from "./retentionTypes.ts";
import type { D1DatabaseLike } from "./studyPersistence.ts";
import { StudyPersistenceError } from "./studyPersistence.ts";
import type { NotificationPreferences, ReminderSignals, StudyReminder } from "./notificationTypes.ts";
import { DEFAULT_NOTIFICATION_PREFERENCES, getBestReminderForUser, localClock, reminderDedupeKey, zonedDayBounds } from "../utils/notificationEligibility.ts";

type PreferenceRow = Record<string, string | number | null>;
type InAppRow = { id: string; type: StudyReminder["type"]; title: string; body: string; action_label: string; action_href: string; local_date: string; expires_at: number };

function bool(value: string | number | null | undefined, fallback: boolean) { return value === undefined || value === null ? fallback : Boolean(value); }
function cleanOffset(value: number) { return Number.isFinite(value) ? Math.max(-840, Math.min(840, Math.trunc(value))) : 0; }

export function emailProviderConfigured(environment: Record<string, string | undefined> = process.env) {
  const appUrl = environment.BUDDY_APP_URL?.trim();
  const from = environment.BUDDY_REMINDER_FROM_EMAIL?.trim();
  const schedulerSecret = environment.REMINDER_JOB_SECRET?.trim();
  let secureOrigin = false;
  try { secureOrigin = Boolean(appUrl && new URL(appUrl).protocol === "https:"); } catch { /* Invalid origins keep email disabled. */ }
  return Boolean(environment.RESEND_API_KEY?.trim() && from && /<[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>$|^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(from) && secureOrigin && schedulerSecret && schedulerSecret.length >= 24);
}

function preferencesFromRow(row: PreferenceRow | null): NotificationPreferences {
  if (!row) return DEFAULT_NOTIFICATION_PREFERENCES;
  return {
    paused: bool(row.paused, false), inAppEnabled: bool(row.in_app_enabled, true), emailEnabled: bool(row.email_enabled, false),
    dueReviewEnabled: bool(row.due_review_enabled, true), studyPlanEnabled: bool(row.study_plan_enabled, true), examReminderEnabled: bool(row.exam_reminder_enabled, true),
    mistakeReviewEnabled: bool(row.mistake_review_enabled, true), weeklySummaryEnabled: bool(row.weekly_summary_enabled, false), quietHoursEnabled: bool(row.quiet_hours_enabled, true),
    quietHoursStart: String(row.quiet_hours_start || "22:00"), quietHoursEnd: String(row.quiet_hours_end || "07:00"), preferredReminderTime: String(row.preferred_reminder_time || "08:00"),
    timezone: String(row.timezone || "UTC"), timezoneOffsetMinutes: cleanOffset(Number(row.timezone_offset_minutes || 0)),
  };
}

export async function getNotificationPreferences(db: D1DatabaseLike, user: ChatGPTUser, now = Date.now()) {
  await db.prepare(`INSERT INTO notification_preferences (user_id,account_email,created_at,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET account_email=excluded.account_email,updated_at=excluded.updated_at`).bind(user.userId, user.email, now, now).run();
  const row = await db.prepare("SELECT * FROM notification_preferences WHERE user_id=?").bind(user.userId).first<PreferenceRow>();
  return preferencesFromRow(row);
}

function object(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new StudyPersistenceError("Notification settings are invalid.", 400);
  return value as Record<string, unknown>;
}
function time(value: unknown, name: string) {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new StudyPersistenceError(`${name} is invalid.`, 400);
  return value;
}
function boolean(value: unknown, name: string) { if (typeof value !== "boolean") throw new StudyPersistenceError(`${name} is invalid.`, 400); return value; }

export function parseNotificationPreferences(value: unknown) {
  const row = object(value);
  const keys = ["paused","inAppEnabled","emailEnabled","dueReviewEnabled","studyPlanEnabled","examReminderEnabled","mistakeReviewEnabled","weeklySummaryEnabled","quietHoursEnabled","quietHoursStart","quietHoursEnd","preferredReminderTime","timezone","timezoneOffsetMinutes"];
  if (Object.keys(row).some((key) => !keys.includes(key)) || keys.some((key) => !(key in row))) throw new StudyPersistenceError("Notification settings are incomplete.", 400);
  if (typeof row.timezone !== "string" || !row.timezone.trim() || row.timezone.length > 64) throw new StudyPersistenceError("Timezone is invalid.", 400);
  try { new Intl.DateTimeFormat("en", { timeZone: row.timezone }).format(); } catch { throw new StudyPersistenceError("Timezone is invalid.", 400); }
  if (!Number.isInteger(row.timezoneOffsetMinutes) || Number(row.timezoneOffsetMinutes) < -840 || Number(row.timezoneOffsetMinutes) > 840) throw new StudyPersistenceError("Timezone offset is invalid.", 400);
  return {
    paused: boolean(row.paused,"Pause setting"), inAppEnabled: boolean(row.inAppEnabled,"In-app setting"), emailEnabled: boolean(row.emailEnabled,"Email setting"),
    dueReviewEnabled: boolean(row.dueReviewEnabled,"Due review setting"), studyPlanEnabled: boolean(row.studyPlanEnabled,"Study Plan setting"), examReminderEnabled: boolean(row.examReminderEnabled,"Exam setting"), mistakeReviewEnabled: boolean(row.mistakeReviewEnabled,"Mistake setting"), weeklySummaryEnabled: boolean(row.weeklySummaryEnabled,"Weekly summary setting"), quietHoursEnabled: boolean(row.quietHoursEnabled,"Quiet hours setting"),
    quietHoursStart: time(row.quietHoursStart,"Quiet hours start"), quietHoursEnd: time(row.quietHoursEnd,"Quiet hours end"), preferredReminderTime: time(row.preferredReminderTime,"Preferred reminder time"), timezone: row.timezone, timezoneOffsetMinutes: Number(row.timezoneOffsetMinutes),
  } satisfies NotificationPreferences;
}

export async function saveNotificationPreferences(db: D1DatabaseLike, user: ChatGPTUser, preferences: NotificationPreferences, now = Date.now()) {
  if (preferences.emailEnabled && !emailProviderConfigured()) throw new StudyPersistenceError("Email reminders are not configured for this deployment yet.", 409);
  await db.prepare(`INSERT INTO notification_preferences (user_id,account_email,paused,in_app_enabled,email_enabled,due_review_enabled,study_plan_enabled,exam_reminder_enabled,mistake_review_enabled,weekly_summary_enabled,quiet_hours_enabled,quiet_hours_start,quiet_hours_end,preferred_reminder_time,timezone,timezone_offset_minutes,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET account_email=excluded.account_email,paused=excluded.paused,in_app_enabled=excluded.in_app_enabled,email_enabled=excluded.email_enabled,due_review_enabled=excluded.due_review_enabled,study_plan_enabled=excluded.study_plan_enabled,exam_reminder_enabled=excluded.exam_reminder_enabled,mistake_review_enabled=excluded.mistake_review_enabled,weekly_summary_enabled=excluded.weekly_summary_enabled,quiet_hours_enabled=excluded.quiet_hours_enabled,quiet_hours_start=excluded.quiet_hours_start,quiet_hours_end=excluded.quiet_hours_end,preferred_reminder_time=excluded.preferred_reminder_time,timezone=excluded.timezone,timezone_offset_minutes=excluded.timezone_offset_minutes,updated_at=excluded.updated_at`).bind(
      user.userId,user.email,preferences.paused,preferences.inAppEnabled,preferences.emailEnabled,preferences.dueReviewEnabled,preferences.studyPlanEnabled,preferences.examReminderEnabled,preferences.mistakeReviewEnabled,preferences.weeklySummaryEnabled,preferences.quietHoursEnabled,preferences.quietHoursStart,preferences.quietHoursEnd,preferences.preferredReminderTime,preferences.timezone,preferences.timezoneOffsetMinutes,now,now).run();
  return preferences;
}

export async function setDoneForToday(db: D1DatabaseLike, userId: string, localDate: string, done: boolean, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) throw new StudyPersistenceError("Local date is invalid.", 400);
  await db.prepare(`INSERT INTO notification_day_states (user_id,local_date,done_for_today,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(user_id,local_date) DO UPDATE SET done_for_today=excluded.done_for_today,updated_at=excluded.updated_at`).bind(userId, localDate, done, now).run();
}

function signalsFromRetention(retention: RetentionDashboard, preferences: NotificationPreferences, doneForToday: boolean, now: number): ReminderSignals {
  const clock = localClock(now, preferences.timezone, preferences.timezoneOffsetMinutes); const bounds = zonedDayBounds(retention.localDate, preferences.timezone, preferences.timezoneOffsetMinutes);
  const weak = retention.nextAction?.type === "weak_topic" ? retention.nextAction.title.replace(/^Practice /, "") : null;
  return { localDate: retention.localDate, localMinute: clock.localMinute, dayOfWeek: clock.dayOfWeek, dayEndsAt: bounds.end,
    doneForToday, studiedToday: retention.today.actualActivityCount > 0, dueCards: retention.today.dueCards, pendingPlanTasks: Math.max(0, retention.today.totalTasks - retention.today.completedTasks), plannedMinutes: retention.today.plannedMinutes,
    examTitle: retention.exam?.title || null, examDays: retention.exam && !retention.exam.passed ? retention.exam.daysUntilExam : null, repeatedMistakes: retention.today.repeatedMistakes, weakTopicTitle: weak,
    inactiveDays: retention.returning.lastActivityAt ? Math.max(0, Math.floor((now - Date.parse(retention.returning.lastActivityAt)) / 86_400_000)) : null, activePlan: retention.today.totalTasks > 0, weeklyStudyDays: 0, weeklyCardsReviewed: 0, weeklyQuizzes: 0, weeklyTopicsImproved: 0 };
}

export async function syncInAppReminder(db: D1DatabaseLike, user: ChatGPTUser, retention: RetentionDashboard, now = Date.now()): Promise<StudyReminder | null> {
  const preferences = await getNotificationPreferences(db, user, now);
  const day = await db.prepare("SELECT done_for_today FROM notification_day_states WHERE user_id=? AND local_date=?").bind(user.userId, retention.localDate).first<{ done_for_today: number }>();
  const signals = signalsFromRetention(retention, preferences, Boolean(day?.done_for_today), now);
  const candidate = getBestReminderForUser(signals, preferences, "in_app");
  if (candidate) {
    const dedupe = reminderDedupeKey(user.userId, candidate, "in_app");
    await db.prepare(`INSERT OR IGNORE INTO in_app_notifications (id,user_id,type,title,body,action_label,action_href,dedupe_key,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),user.userId,candidate.type,candidate.title,candidate.body,candidate.actionLabel,candidate.actionHref,dedupe,now,candidate.expiresAt).run();
    await db.prepare(`INSERT OR IGNORE INTO notification_deliveries (id,user_id,type,channel,local_date,scheduled_for,sent_at,status,dedupe_key,attempts,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'sent',?,1,?,?)`).bind(crypto.randomUUID(),user.userId,candidate.type,"in_app",candidate.localDate,now,now,dedupe,now,now).run();
  }
  const row = await db.prepare(`SELECT id,type,title,body,action_label,action_href,substr(dedupe_key,-10) local_date,expires_at FROM in_app_notifications WHERE user_id=? AND dismissed_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 1`).bind(user.userId, now).first<InAppRow>();
  return row ? { id: row.id, type: row.type, title: row.title, body: row.body, actionLabel: row.action_label, actionHref: row.action_href, localDate: retention.localDate, expiresAt: row.expires_at } : null;
}

export async function dismissInAppReminder(db: D1DatabaseLike, userId: string, id: string, now = Date.now()) {
  if (!/^[a-zA-Z0-9-]{8,128}$/.test(id)) throw new StudyPersistenceError("Notification is invalid.", 400);
  const result = await db.prepare("UPDATE in_app_notifications SET dismissed_at=?,read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?").bind(now,now,id,userId).run() as { meta?: { changes?: number } };
  if (!Number(result.meta?.changes || 0)) throw new StudyPersistenceError("Notification was not found.", 404);
}

export async function markInAppReminderRead(db: D1DatabaseLike, userId: string, id: string, now = Date.now()) {
  if (!/^[a-zA-Z0-9-]{8,128}$/.test(id)) throw new StudyPersistenceError("Notification is invalid.", 400);
  const result = await db.prepare("UPDATE in_app_notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?").bind(now,id,userId).run() as { meta?: { changes?: number } };
  if (!Number(result.meta?.changes || 0)) throw new StudyPersistenceError("Notification was not found.", 404);
}
