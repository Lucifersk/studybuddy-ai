import { StudyPersistenceError } from "./studyPersistence.ts";
import { PRODUCT_ANALYTICS_EVENTS, type AnalyticsEventInput, type ProductAnalyticsEventName, type SafeAnalyticsProperties } from "./productAnalyticsTypes.ts";

const EVENT_SET = new Set<string>(PRODUCT_ANALYTICS_EVENTS);
const EVENT_ID = /^[A-Za-z0-9_-]{8,128}$/;
const PROPERTY_KEYS = ["plan","sourceType","generationType","studyType","scopeType","pageName","success","errorCategory","deviceType","platform","pageCountBucket","fileSizeBucket","durationBucket","latencyBucket","questionCountBucket","scoreBucket","startingDifficulty","daysUntilExamBucket","dailyMinutesBucket","eventContext","feature","experimentId","variant","experimentSurface","marketingPageKey","marketingCta","acquisitionSource","utmSource","utmMedium","utmCampaign"] as const;
type PropertyKey = typeof PROPERTY_KEYS[number];

const VALUES: Partial<Record<PropertyKey, ReadonlySet<unknown>>> = {
  plan: new Set(["guest","free","pro"]), sourceType: new Set(["manual_notes","pdf","ocr_pdf","lecture","sample"]), generationType: new Set(["flashcards","quiz","lecture_notes","lecture_chapters","study_tutor","transcription","adaptive_questions"]), studyType: new Set(["flashcards","quiz","review","adaptive_practice","smart_review"]), scopeType: new Set(["lecture","chapter","study_set","daily","topic","general"]), pageName: new Set(["landing","dashboard","new_study","lecture_workspace","review","progress","pricing","invite","settings","adaptive","mistakes","study_plan"]), success: new Set([true,false]), errorCategory: new Set(["provider_error","timeout","invalid_output","usage_limit","validation_error","pdf_error","ocr_error","transcription_error","db_error","billing_error","unknown"]), deviceType: new Set(["mobile","tablet","desktop"]), platform: new Set(["web"]), pageCountBucket: new Set(["1","2_10","11_30","31_100","101_plus"]), fileSizeBucket: new Set(["under_1mb","1_5mb","5_15mb","15mb_plus"]), durationBucket: new Set(["under_5m","5_15m","15_30m","30_60m","60m_plus"]), latencyBucket: new Set(["under_2s","2_5s","5_15s","15_60s","60s_plus"]), questionCountBucket: new Set(["1_5","6_10","11_20","21_plus"]), scoreBucket: new Set(["0_24","25_49","50_74","75_89","90_100"]), startingDifficulty: new Set(["easy","medium","hard"]), daysUntilExamBucket: new Set(["0_3","4_7","8_14","15_30","31_plus"]), dailyMinutesBucket: new Set(["under_20","20_39","40_59","60_89","90_plus"]), eventContext: new Set(["generation_limit","ask_buddy_limit","tutor_limit","transcription_limit","lecture_limit","pdf_limit","adaptive_limit","plans_page","pricing_page","account_page","checkout_return","billing_portal","dashboard","today_dashboard","due_reviews","study_plan","weak_topic","mistakes","unfinished_study","exam_preparation","caught_up","notification_settings","due_review_reminder","study_plan_reminder","exam_reminder","mistake_reminder","weak_topic_reminder","inactivity_reminder","weekly_summary","referral","none"]), feature: new Set(["lecture_recording","ask_buddy","spaced_repetition","study_plan","adaptive_practice","mistake_notebook","public_sharing"]), experimentSurface: new Set(["onboarding_quick_start","onboarding_sample","signup_after_value","dashboard_primary_action","pricing_value_proposition","limit_reached_prompt","lecture_ask_buddy"]), acquisitionSource: new Set(["direct","search","referral","campaign"]),
};

const COMMON = ["plan","deviceType","platform","eventContext"] as const;
const allow = (...keys: PropertyKey[]) => new Set<PropertyKey>([...COMMON, ...keys]);
const source = allow("sourceType"); const generation = allow("sourceType","generationType","success","errorCategory","latencyBucket"); const study = allow("sourceType","studyType","questionCountBucket","scoreBucket","feature");
export const EVENT_PROPERTY_ALLOWLIST: Record<ProductAnalyticsEventName, ReadonlySet<PropertyKey>> = Object.fromEntries(PRODUCT_ANALYTICS_EVENTS.map((name) => [name, allow()])) as unknown as Record<ProductAnalyticsEventName, ReadonlySet<PropertyKey>>;
for (const name of ["source_selected","source_added","first_source_added","first_value_reached","referral_first_value"] as const) EVENT_PROPERTY_ALLOWLIST[name] = source;
for (const name of ["generation_started","generation_completed","generation_failed","first_generation_completed","lecture_notes_generated","lecture_flashcards_generated","lecture_quiz_generated"] as const) EVENT_PROPERTY_ALLOWLIST[name] = generation;
for (const name of ["study_session_started","study_session_completed","first_study_session_completed","flashcard_session_started","flashcard_session_completed","quiz_started","quiz_completed","review_started","review_completed","meaningful_study_return","study_action_completed"] as const) EVENT_PROPERTY_ALLOWLIST[name] = study;
for (const name of ["pdf_upload_started","pdf_upload_completed","pdf_extraction_completed","ocr_started","ocr_completed"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("sourceType","pageCountBucket","fileSizeBucket","success","errorCategory");
for (const name of ["lecture_recording_started","lecture_recording_completed","transcription_started","transcription_completed","transcription_failed"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("sourceType","generationType","durationBucket","latencyBucket","success","errorCategory");
for (const name of ["adaptive_practice_started","adaptive_practice_completed","adaptive_hint_used"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("scopeType","questionCountBucket","startingDifficulty","feature");
for (const name of ["ask_buddy_opened","ask_buddy_message_sent","ask_buddy_response_completed","ask_buddy_limit_reached"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("scopeType","feature","success","errorCategory","latencyBucket");
for (const name of ["study_plan_created","study_plan_task_started","study_plan_task_completed","study_plan_rebalanced"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("daysUntilExamBucket","dailyMinutesBucket","feature");
for (const name of ["page_viewed","page_load"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("pageName","latencyBucket");
for (const name of ["mistake_notebook_opened","smart_review_started","smart_review_completed","mistake_resolved"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("studyType","feature");
for (const name of ["pricing_viewed","upgrade_clicked","checkout_started","checkout_returned","subscription_activated","subscription_canceled","subscription_expired","limit_warning_shown","limit_reached","upgrade_cta_clicked","plan_comparison_viewed"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("success","errorCategory");
for (const name of ["referral_link_copied","referral_link_shared","referral_visit","referral_signup","referral_qualified","referral_reward_granted"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow();
for (const name of ["marketing_page_viewed","marketing_cta_clicked","seo_tool_page_viewed","public_share_viewed","public_share_cta_clicked"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("marketingPageKey","marketingCta","acquisitionSource","utmSource","utmMedium","utmCampaign");
for (const name of ["share_created","share_revoked"] as const) EVENT_PROPERTY_ALLOWLIST[name] = allow("feature");
EVENT_PROPERTY_ALLOWLIST.app_error = allow("errorCategory","pageName");
EVENT_PROPERTY_ALLOWLIST.experiment_exposed = allow("experimentId","variant","experimentSurface");
for (const name of ["first_value_reached","signup_completed_after_value","study_action_completed","subscription_activated","meaningful_study_return","ask_buddy_response_completed"] as const) {
  EVENT_PROPERTY_ALLOWLIST[name] = new Set([...EVENT_PROPERTY_ALLOWLIST[name], "experimentId", "variant"]);
}

export const SERVER_ONLY_EVENTS = new Set<ProductAnalyticsEventName>(["signup_completed","generation_completed","generation_failed","first_generation_completed","first_value_reached","transcription_completed","transcription_failed","quiz_completed","adaptive_practice_completed","ask_buddy_response_completed","study_plan_created","study_plan_task_completed","subscription_activated","subscription_canceled","subscription_expired","referral_first_value","referral_qualified","referral_reward_granted","reminder_sent","reminder_suppressed","meaningful_study_return","share_created","share_revoked"]);

export function sanitizeAnalyticsProperties(eventName: ProductAnalyticsEventName, raw: unknown): SafeAnalyticsProperties {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new StudyPersistenceError("Analytics properties are invalid.", 400);
  const result: Record<string, unknown> = {};
  const allowed = EVENT_PROPERTY_ALLOWLIST[eventName];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!PROPERTY_KEYS.includes(key as PropertyKey) || !allowed.has(key as PropertyKey) || value === undefined || value === null) continue;
    if (key === "experimentId" || key === "variant") {
      if (typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value)) result[key] = value;
      continue;
    }
    if (["marketingPageKey","marketingCta","utmSource","utmMedium","utmCampaign"].includes(key)) {
      if (typeof value === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(value)) result[key] = value;
      continue;
    }
    if (VALUES[key as PropertyKey]?.has(value)) result[key] = value;
  }
  return result as SafeAnalyticsProperties;
}

export function parseAnalyticsEventInput(value: unknown, now = Date.now()): AnalyticsEventInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new StudyPersistenceError("Analytics event is invalid.", 400);
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some((key) => !["eventName","properties","eventId","occurredAt"].includes(key))) throw new StudyPersistenceError("Analytics accepts safe event metadata only.", 400);
  if (typeof row.eventName !== "string" || !EVENT_SET.has(row.eventName) || SERVER_ONLY_EVENTS.has(row.eventName as ProductAnalyticsEventName)) throw new StudyPersistenceError("Analytics event is invalid.", 400);
  if (typeof row.eventId !== "string" || !EVENT_ID.test(row.eventId)) throw new StudyPersistenceError("Analytics event ID is invalid.", 400);
  if (!Number.isInteger(row.occurredAt) || Number(row.occurredAt) < now - 86_400_000 || Number(row.occurredAt) > now + 60_000) throw new StudyPersistenceError("Analytics event time is invalid.", 400);
  const eventName = row.eventName as ProductAnalyticsEventName;
  const properties = sanitizeAnalyticsProperties(eventName, row.properties);
  if (eventName === "experiment_exposed" && (!properties.experimentId || !properties.variant || !properties.experimentSurface)) throw new StudyPersistenceError("Experiment exposure metadata is invalid.", 400);
  return { eventName, properties, eventId: row.eventId, occurredAt: Number(row.occurredAt) };
}

export function latencyBucket(milliseconds: number): NonNullable<SafeAnalyticsProperties["latencyBucket"]> { return milliseconds < 2_000 ? "under_2s" : milliseconds < 5_000 ? "2_5s" : milliseconds < 15_000 ? "5_15s" : milliseconds < 60_000 ? "15_60s" : "60s_plus"; }
export function durationBucket(seconds: number): NonNullable<SafeAnalyticsProperties["durationBucket"]> { return seconds < 300 ? "under_5m" : seconds < 900 ? "5_15m" : seconds < 1_800 ? "15_30m" : seconds < 3_600 ? "30_60m" : "60m_plus"; }
export function questionCountBucket(count: number): NonNullable<SafeAnalyticsProperties["questionCountBucket"]> { return count <= 5 ? "1_5" : count <= 10 ? "6_10" : count <= 20 ? "11_20" : "21_plus"; }
export function scoreBucket(percent: number): NonNullable<SafeAnalyticsProperties["scoreBucket"]> { return percent < 25 ? "0_24" : percent < 50 ? "25_49" : percent < 75 ? "50_74" : percent < 90 ? "75_89" : "90_100"; }
