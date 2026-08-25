import type { D1DatabaseLike } from "./studyPersistence.ts";
import { StudyPersistenceError } from "./studyPersistence.ts";
import type { UsageActor } from "./usagePersistence.ts";

export const PRODUCT_EVENT_NAMES = [
  "onboarding_started",
  "source_selected",
  "first_source_added",
  "first_generation_started",
  "first_generation_completed",
  "first_study_session_started",
  "first_study_session_completed",
  "first_value_reached",
  "signup_prompt_shown",
  "signup_completed_after_value",
  "limit_warning_shown",
  "limit_reached",
  "upgrade_cta_clicked",
  "plan_comparison_viewed",
  "pricing_viewed",
  "upgrade_clicked",
  "checkout_started",
  "checkout_returned",
  "subscription_activated",
  "subscription_canceled",
  "today_viewed",
  "start_studying_clicked",
  "daily_review_started",
  "daily_review_completed",
  "continue_studying_clicked",
  "weak_topic_review_started",
  "mistake_review_started",
  "done_for_today",
  "returning_user_opened",
  "reminder_eligible",
  "reminder_sent",
  "reminder_suppressed",
  "reminder_opened",
  "notification_settings_updated",
  "email_reminders_enabled",
  "email_reminders_disabled",
] as const;

export type ProductEventName = typeof PRODUCT_EVENT_NAMES[number];
export type OnboardingSourceType = "manual" | "pdf" | "ocr" | "lecture" | "sample";
export type OnboardingStudyMode = "flashcards" | "quiz" | "lecture-notes" | "transcription";
export type StudyLevel = "school" | "university" | "competitive-exam" | "certification" | "other";
export type ProductEventContext = "generation_limit" | "tutor_limit" | "transcription_limit" | "lecture_limit" | "pdf_limit" | "adaptive_limit" | "plans_page" | "pricing_page" | "account_page" | "checkout_return" | "billing_portal" | "dashboard" | "today_dashboard" | "due_reviews" | "study_plan" | "weak_topic" | "mistakes" | "unfinished_study" | "exam_preparation" | "caught_up" | "notification_settings" | "due_review_reminder" | "study_plan_reminder" | "exam_reminder" | "mistake_reminder" | "weak_topic_reminder" | "inactivity_reminder" | "weekly_summary" | "none";

export type ProductEventInput = {
  eventName: ProductEventName;
  sourceType: OnboardingSourceType | null;
  studyMode: OnboardingStudyMode | null;
  plan?: UsageActor["plan"] | null;
  eventContext?: ProductEventContext | null;
};

export type OnboardingSummary = {
  isFirstTime: boolean;
  hasAddedSource: boolean;
  hasGeneratedStudyMaterial: boolean;
  hasCompletedStudySession: boolean;
  hasSavedContent: boolean;
  hasMeaningfulActivity: boolean;
  firstValueReached: boolean;
  onboardingDismissed: boolean;
  studyLevel: StudyLevel | null;
  subject: string | null;
};

type ActivityRow = {
  has_study_sets: number;
  has_lectures: number;
  has_quiz_attempts: number;
  has_reviews: number;
  has_adaptive_answers: number;
};

type ProfileRow = { study_level: StudyLevel | null; subject: string | null; dismissed: number };
type EventRow = { event_name: ProductEventName };

const EVENT_SET = new Set<string>(PRODUCT_EVENT_NAMES);
const SERVER_ONLY_EVENT_SET = new Set<string>(["subscription_activated", "subscription_canceled"]);
const SOURCE_SET = new Set<string>(["manual", "pdf", "ocr", "lecture", "sample"]);
const MODE_SET = new Set<string>(["flashcards", "quiz", "lecture-notes", "transcription"]);
const LEVEL_SET = new Set<string>(["school", "university", "competitive-exam", "certification", "other"]);
const PLAN_SET = new Set<string>(["guest", "free", "pro"]);
const CONTEXT_SET = new Set<string>(["generation_limit", "tutor_limit", "transcription_limit", "lecture_limit", "pdf_limit", "adaptive_limit", "plans_page", "pricing_page", "account_page", "checkout_return", "billing_portal", "dashboard", "today_dashboard", "due_reviews", "study_plan", "weak_topic", "mistakes", "unfinished_study", "exam_preparation", "caught_up", "notification_settings", "due_review_reminder", "study_plan_reminder", "exam_reminder", "mistake_reminder", "weak_topic_reminder", "inactivity_reminder", "weekly_summary", "none"]);

function objectValue(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new StudyPersistenceError("The onboarding request is invalid.", 400);
  return value as Record<string, unknown>;
}

export function parseProductEventInput(value: unknown): ProductEventInput {
  const row = objectValue(value);
  const allowed = new Set(["eventName", "sourceType", "studyMode", "plan", "eventContext"]);
  if (Object.keys(row).some((key) => !allowed.has(key))) throw new StudyPersistenceError("Product events accept safe metadata only.", 400);
  if (typeof row.eventName !== "string" || !EVENT_SET.has(row.eventName) || SERVER_ONLY_EVENT_SET.has(row.eventName)) throw new StudyPersistenceError("Product event is invalid.", 400);
  if (row.sourceType !== undefined && row.sourceType !== null && (typeof row.sourceType !== "string" || !SOURCE_SET.has(row.sourceType))) throw new StudyPersistenceError("Product event source is invalid.", 400);
  if (row.studyMode !== undefined && row.studyMode !== null && (typeof row.studyMode !== "string" || !MODE_SET.has(row.studyMode))) throw new StudyPersistenceError("Product event study mode is invalid.", 400);
  if (row.plan !== undefined && row.plan !== null && (typeof row.plan !== "string" || !PLAN_SET.has(row.plan))) throw new StudyPersistenceError("Product event plan is invalid.", 400);
  if (row.eventContext !== undefined && row.eventContext !== null && (typeof row.eventContext !== "string" || !CONTEXT_SET.has(row.eventContext))) throw new StudyPersistenceError("Product event context is invalid.", 400);
  return {
    eventName: row.eventName as ProductEventName,
    sourceType: (row.sourceType as OnboardingSourceType | undefined) ?? null,
    studyMode: (row.studyMode as OnboardingStudyMode | undefined) ?? null,
    ...(Object.hasOwn(row, "plan") ? { plan: (row.plan as UsageActor["plan"] | undefined) ?? null } : {}),
    ...(Object.hasOwn(row, "eventContext") ? { eventContext: (row.eventContext as ProductEventContext | undefined) ?? null } : {}),
  };
}

export function parseOnboardingPreferences(value: unknown) {
  const row = objectValue(value);
  const allowed = new Set(["studyLevel", "subject", "dismissed"]);
  if (Object.keys(row).some((key) => !allowed.has(key))) throw new StudyPersistenceError("Onboarding preferences are invalid.", 400);
  const studyLevel = row.studyLevel === null || row.studyLevel === undefined || row.studyLevel === "" ? null : row.studyLevel;
  if (studyLevel !== null && (typeof studyLevel !== "string" || !LEVEL_SET.has(studyLevel))) throw new StudyPersistenceError("Study level is invalid.", 400);
  const subject = row.subject === null || row.subject === undefined || row.subject === "" ? null : row.subject;
  if (subject !== null && (typeof subject !== "string" || !subject.trim() || subject.trim().length > 80)) throw new StudyPersistenceError("Subject must be 80 characters or fewer.", 400);
  if (row.dismissed !== undefined && typeof row.dismissed !== "boolean") throw new StudyPersistenceError("Onboarding dismissal is invalid.", 400);
  return { studyLevel: studyLevel as StudyLevel | null, subject: typeof subject === "string" ? subject.trim() : null, dismissed: row.dismissed === true };
}

export async function recordProductEvent(db: D1DatabaseLike, actor: UsageActor, input: ProductEventInput, now = Date.now()) {
  const result = await db.prepare(`
    INSERT OR IGNORE INTO product_events
      (id,actor_key,user_id,guest_id,event_name,source_type,study_mode,plan,event_context,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `).bind(crypto.randomUUID(), actor.actorKey, actor.userId, actor.guestId, input.eventName, input.sourceType, input.studyMode, input.plan ? actor.plan : null, input.eventContext ?? null, now).run() as { meta?: { changes?: number } };
  return { recorded: Number(result?.meta?.changes ?? 0) > 0 };
}

export async function getOnboardingSummary(db: D1DatabaseLike, actor: UsageActor): Promise<OnboardingSummary> {
  const activity = actor.userId ? await db.prepare(`
    SELECT
      EXISTS(SELECT 1 FROM study_sets WHERE user_id=? LIMIT 1) has_study_sets,
      EXISTS(SELECT 1 FROM lectures WHERE user_id=? LIMIT 1) has_lectures,
      EXISTS(SELECT 1 FROM quiz_attempts WHERE user_id=? LIMIT 1) has_quiz_attempts,
      EXISTS(SELECT 1 FROM flashcard_review_events WHERE user_id=? LIMIT 1) has_reviews,
      EXISTS(SELECT 1 FROM adaptive_answer_events WHERE user_id=? LIMIT 1) has_adaptive_answers
  `).bind(actor.userId, actor.userId, actor.userId, actor.userId, actor.userId).first<ActivityRow>() : null;
  const [events, profile] = await Promise.all([
    db.prepare("SELECT event_name FROM product_events WHERE actor_key=?").bind(actor.actorKey).all<EventRow>(),
    actor.userId ? db.prepare("SELECT study_level,subject,dismissed FROM onboarding_profiles WHERE user_id=?").bind(actor.userId).first<ProfileRow>() : Promise.resolve(null),
  ]);
  const eventNames = new Set(events.results.map((event) => event.event_name));
  const hasSavedContent = Boolean(activity?.has_study_sets || activity?.has_lectures);
  const hasMeaningfulActivity = Boolean(activity?.has_quiz_attempts || activity?.has_reviews || activity?.has_adaptive_answers || eventNames.has("first_value_reached"));
  const hasGeneratedStudyMaterial = hasSavedContent || eventNames.has("first_generation_completed");
  const hasAddedSource = hasGeneratedStudyMaterial || eventNames.has("first_source_added");
  const hasCompletedStudySession = hasMeaningfulActivity || eventNames.has("first_study_session_completed");
  const firstValueReached = hasSavedContent || eventNames.has("first_value_reached");
  const onboardingDismissed = Boolean(profile?.dismissed);
  return {
    isFirstTime: !hasSavedContent && !hasMeaningfulActivity && !onboardingDismissed,
    hasAddedSource,
    hasGeneratedStudyMaterial,
    hasCompletedStudySession,
    hasSavedContent,
    hasMeaningfulActivity,
    firstValueReached,
    onboardingDismissed,
    studyLevel: profile?.study_level ?? null,
    subject: profile?.subject ?? null,
  };
}

export async function saveOnboardingPreferences(db: D1DatabaseLike, userId: string, preferences: ReturnType<typeof parseOnboardingPreferences>, now = Date.now()) {
  await db.prepare(`
    INSERT INTO onboarding_profiles (user_id,study_level,subject,dismissed,created_at,updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET
      study_level=excluded.study_level,
      subject=excluded.subject,
      dismissed=CASE WHEN onboarding_profiles.dismissed=1 THEN 1 ELSE excluded.dismissed END,
      updated_at=excluded.updated_at
  `).bind(userId, preferences.studyLevel, preferences.subject, preferences.dismissed ? 1 : 0, now, now).run();
}
