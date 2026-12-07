import type { PlanType } from "../utils/planConfig.ts";

export const PRODUCT_ANALYTICS_EVENTS = [
  "landing_viewed", "page_viewed", "guest_started", "signup_started", "signup_completed", "source_selected", "source_added", "first_source_added",
  "generation_started", "generation_completed", "generation_failed", "first_generation_completed", "study_session_started", "study_session_completed", "first_study_session_completed", "first_value_reached",
  "signup_prompt_shown", "signup_completed_after_value", "pdf_upload_started", "pdf_upload_completed", "pdf_extraction_completed", "ocr_started", "ocr_completed",
  "lecture_recording_started", "lecture_recording_completed", "transcription_started", "transcription_completed", "transcription_failed", "lecture_notes_generated", "lecture_flashcards_generated", "lecture_quiz_generated",
  "flashcard_session_started", "flashcard_session_completed", "quiz_started", "quiz_completed", "review_started", "review_completed", "adaptive_practice_started", "adaptive_practice_completed", "adaptive_hint_used",
  "mistake_notebook_opened", "smart_review_started", "smart_review_completed", "mistake_resolved", "returned_to_app", "meaningful_study_return", "today_viewed", "start_studying_clicked", "study_action_completed", "done_for_today", "continue_studying_clicked", "weak_topic_review_started",
  "ask_buddy_opened", "ask_buddy_message_sent", "ask_buddy_response_completed", "ask_buddy_limit_reached", "study_plan_created", "study_plan_task_started", "study_plan_task_completed", "study_plan_rebalanced",
  "pricing_viewed", "upgrade_clicked", "checkout_started", "checkout_returned", "subscription_activated", "subscription_canceled", "subscription_expired", "limit_warning_shown", "limit_reached", "upgrade_cta_clicked", "plan_comparison_viewed",
  "referral_link_copied", "referral_link_shared", "referral_visit", "referral_signup", "referral_first_value", "referral_qualified", "referral_reward_granted",
  "reminder_eligible", "reminder_sent", "reminder_suppressed", "reminder_opened", "notification_settings_updated", "email_reminders_enabled", "email_reminders_disabled", "experiment_exposed", "page_load", "app_error",
  "marketing_page_viewed", "marketing_cta_clicked", "seo_tool_page_viewed", "public_share_viewed", "public_share_cta_clicked", "share_created", "share_revoked",
] as const;

export type ProductAnalyticsEventName = typeof PRODUCT_ANALYTICS_EVENTS[number];
export type AnalyticsSourceType = "manual_notes" | "pdf" | "ocr_pdf" | "lecture" | "sample";
export type AnalyticsGenerationType = "flashcards" | "quiz" | "lecture_notes" | "lecture_chapters" | "study_tutor" | "transcription" | "adaptive_questions";
export type AnalyticsStudyType = "flashcards" | "quiz" | "review" | "adaptive_practice" | "smart_review";
export type AnalyticsDeviceType = "mobile" | "tablet" | "desktop";
export type AnalyticsPageName = "landing" | "dashboard" | "new_study" | "lecture_workspace" | "review" | "progress" | "pricing" | "invite" | "settings" | "adaptive" | "mistakes" | "study_plan";
export type AnalyticsScopeType = "lecture" | "chapter" | "study_set" | "daily" | "topic" | "general";
export type AnalyticsErrorCategory = "provider_error" | "timeout" | "invalid_output" | "usage_limit" | "validation_error" | "pdf_error" | "ocr_error" | "transcription_error" | "db_error" | "billing_error" | "unknown";
export type AnalyticsEventContext = "generation_limit" | "ask_buddy_limit" | "tutor_limit" | "transcription_limit" | "lecture_limit" | "pdf_limit" | "adaptive_limit" | "plans_page" | "pricing_page" | "account_page" | "checkout_return" | "billing_portal" | "dashboard" | "today_dashboard" | "due_reviews" | "study_plan" | "weak_topic" | "mistakes" | "unfinished_study" | "exam_preparation" | "caught_up" | "notification_settings" | "due_review_reminder" | "study_plan_reminder" | "exam_reminder" | "mistake_reminder" | "weak_topic_reminder" | "inactivity_reminder" | "weekly_summary" | "referral" | "none";
export type AnalyticsExperimentSurface = "onboarding_quick_start" | "onboarding_sample" | "signup_after_value" | "dashboard_primary_action" | "pricing_value_proposition" | "limit_reached_prompt" | "lecture_ask_buddy";

export type SafeAnalyticsProperties = {
  plan?: PlanType;
  sourceType?: AnalyticsSourceType;
  generationType?: AnalyticsGenerationType;
  studyType?: AnalyticsStudyType;
  scopeType?: AnalyticsScopeType;
  pageName?: AnalyticsPageName;
  success?: boolean;
  errorCategory?: AnalyticsErrorCategory;
  deviceType?: AnalyticsDeviceType;
  platform?: "web";
  pageCountBucket?: "1" | "2_10" | "11_30" | "31_100" | "101_plus";
  fileSizeBucket?: "under_1mb" | "1_5mb" | "5_15mb" | "15mb_plus";
  durationBucket?: "under_5m" | "5_15m" | "15_30m" | "30_60m" | "60m_plus";
  latencyBucket?: "under_2s" | "2_5s" | "5_15s" | "15_60s" | "60s_plus";
  questionCountBucket?: "1_5" | "6_10" | "11_20" | "21_plus";
  scoreBucket?: "0_24" | "25_49" | "50_74" | "75_89" | "90_100";
  startingDifficulty?: "easy" | "medium" | "hard";
  daysUntilExamBucket?: "0_3" | "4_7" | "8_14" | "15_30" | "31_plus";
  dailyMinutesBucket?: "under_20" | "20_39" | "40_59" | "60_89" | "90_plus";
  eventContext?: AnalyticsEventContext;
  feature?: "lecture_recording" | "ask_buddy" | "spaced_repetition" | "study_plan" | "adaptive_practice" | "mistake_notebook" | "public_sharing";
  marketingPageKey?: string;
  marketingCta?: string;
  acquisitionSource?: "direct" | "search" | "referral" | "campaign";
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  experimentId?: string;
  variant?: string;
  experimentSurface?: AnalyticsExperimentSurface;
};

export type ProductEventMap = { [K in ProductAnalyticsEventName]: SafeAnalyticsProperties };

export const LEGACY_CLIENT_EVENT_NAMES = [
  "onboarding_started", "first_generation_started", "first_generation_completed", "first_study_session_started", "first_study_session_completed", "daily_review_started", "daily_review_completed", "mistake_review_started", "returning_user_opened",
] as const;
export type LegacyClientEventName = typeof LEGACY_CLIENT_EVENT_NAMES[number];
export type TrackableProductEventName = ProductAnalyticsEventName | LegacyClientEventName;

export type AnalyticsEventInput = {
  eventName: ProductAnalyticsEventName;
  properties: SafeAnalyticsProperties;
  eventId: string;
  occurredAt: number;
};

export type AnalyticsActor = { actorKey: string; userId: string | null; guestId: string | null; plan: PlanType | null };
