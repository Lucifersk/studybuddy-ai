# Buddy AI product analytics (Phase 4G)

## Purpose and north star

The product analytics system answers whether students reach useful learning outcomes and return to study. It never controls billing, referral rewards, entitlements, notification delivery, saved learning state, or AI generation.

Phase 4H experiments reuse this canonical store. `experiment_exposed` records only validated experiment ID, variant, enumerated surface, plan/device metadata, and time. Meaningful server-trusted outcomes receive experiment context only after a real prior exposure and only inside the experiment's declared attribution window. See `docs/experiments/README.md`; assignment is never authorization.

**North Star — Weekly Active Students Completing Meaningful Study (WAS-CMS):** distinct identity-stitched students with at least one trusted `generation_completed`, `transcription_completed`, `flashcard_session_completed`, `quiz_completed`, `review_completed`, `adaptive_practice_completed`, or `smart_review_completed` event during the trailing seven UTC days. A person counts once, regardless of event count or guest-to-account transition. AI calls are deliberately not a success metric.

Supporting KPIs are visitor-to-first-value activation, median and P75 time to first value, generation success rate, source-specific activation, WAU/MAU meaningful study, D1/D7/D30 meaningful-study retention, feature adoption, referral activation, reminder return, and free-to-Pro conversion.

## Architecture

- `productAnalyticsTypes.ts` is the canonical lowercase `snake_case` taxonomy and TypeScript contract.
- `productAnalyticsSchema.ts` is the runtime parser and per-event property allowlist.
- `productAnalyticsPersistence.ts` is the vendor-neutral `AnalyticsProvider` abstraction. The first provider is first-party Cloudflare D1.
- `/api/analytics/events` accepts safe UI events. It rejects unknown top-level keys, malformed IDs/timestamps, and trusted server-only outcomes.
- `analytics_events` is append-only, versioned, deduplicated, and tagged `development`, `preview`, or `production`.
- `analytics_identity_links` links the existing random `buddy_guest_id` to a signed-in internal user ID. Events are not destructively rewritten.
- Legacy `product_events` remains only as the Phase 4A onboarding milestone projection. `referral_analytics_events` remains the Phase 4F reward audit trail.

Analytics failures are caught and return `{ recorded: false }`; the user-facing operation remains successful. No vendor SDK, session replay, heatmap, fingerprint, custom admin authorization, or private-content pipeline is included.

## Identity

Guests use the existing first-party random UUID cookie (`buddy_guest_id`, one year, HttpOnly, SameSite=Lax). Signed-in events use the stable internal ChatGPT user ID. When a request contains both an authenticated user and prior guest cookie, one `analytics_identity_links` row is inserted and trusted `signup_completed` is deduplicated by user ID. There is no probabilistic matching or browser fingerprinting.

Reports should use this identity expression:

```sql
COALESCE(
  e.user_id,
  (SELECT l.user_id FROM analytics_identity_links l WHERE l.guest_id=e.guest_id),
  e.actor_key
)
```

## Privacy and consent

Allowed properties are coarse enums, booleans, buckets, route names, plan, source, generation/study type, and controlled context. The sanitizer drops every unknown or disallowed property.

Never send note text, PDF text, transcripts, questions, answers, Ask Buddy messages, mistake content, topic/title strings, filenames, emails, names, provider output, stack traces, tokens, or private/full URLs. Page events use controlled route names only. Error events use categories only.

Client tracking respects Do Not Track, Global Privacy Control, and the local opt-out key `buddy-ai:analytics-disabled=1`. Server-side trusted operational events remain minimal and legitimate-interest product telemetry; a full account privacy/export/delete UI is not introduced by this phase. Access to D1 and provider dashboards must remain least-privilege. Recommended policy is raw event deletion after 90 days and privacy-safe aggregate retention for 13 months; automated TTL deletion is a future operations task.

## Canonical event groups

| Funnel / feature | Canonical events | Source of truth |
|---|---|---|
| Acquisition and identity | `landing_viewed`, `page_viewed`, `guest_started`, `signup_started`, `signup_completed` | UI except trusted signup completion |
| Source and activation | `source_selected`, `source_added`, `first_source_added`, `generation_started`, `generation_completed`, `generation_failed`, `first_generation_completed`, `first_value_reached` | UI intent; server outcomes/milestones |
| PDF and OCR | `pdf_upload_started`, `pdf_upload_completed`, `pdf_extraction_completed`, `ocr_started`, `ocr_completed` | UI intent plus completion routes where available |
| Lecture | `lecture_recording_started`, `lecture_recording_completed`, `transcription_started`, `transcription_completed`, `transcription_failed`, `lecture_notes_generated`, `lecture_flashcards_generated`, `lecture_quiz_generated` | UI intent; server transcription/generation outcomes |
| Study | `study_session_started`, `study_session_completed`, `first_study_session_completed`, `flashcard_session_started`, `flashcard_session_completed`, `quiz_started`, `quiz_completed`, `review_started`, `review_completed` | UI start; server quiz and derived milestones |
| Learning loops | `returned_to_app`, `meaningful_study_return`, `today_viewed`, `start_studying_clicked`, `study_action_completed`, `done_for_today`, `continue_studying_clicked`, `weak_topic_review_started` | UI intent; meaningful return derived server-side |
| Ask Buddy | `ask_buddy_opened`, `ask_buddy_message_sent`, `ask_buddy_response_completed`, `ask_buddy_limit_reached` | UI intent; response completion server-side |
| Study Plan | `study_plan_created`, `study_plan_task_started`, `study_plan_task_completed`, `study_plan_rebalanced` | Server outcomes except task start |
| Adaptive Practice | `adaptive_practice_started`, `adaptive_hint_used`, `adaptive_practice_completed` | UI start/hint; completion server-side |
| Mistake Notebook | `mistake_notebook_opened`, `smart_review_started`, `smart_review_completed`, `mistake_resolved` | UI; saved review remains authoritative |
| Monetization | `pricing_viewed`, `plan_comparison_viewed`, `upgrade_clicked`, `checkout_started`, `checkout_returned`, `subscription_activated`, `subscription_canceled`, `subscription_expired`, `limit_warning_shown`, `limit_reached`, `upgrade_cta_clicked` | UI intent; Stripe-backed subscription outcome |
| Referral | `referral_link_copied`, `referral_link_shared`, `referral_visit`, `referral_signup`, `referral_first_value`, `referral_qualified`, `referral_reward_granted` | Phase 4F server audit mirrored into canonical analytics |
| Notification return | `reminder_eligible`, `reminder_sent`, `reminder_suppressed`, `reminder_opened`, `notification_settings_updated`, `email_reminders_enabled`, `email_reminders_disabled` | Scheduler outcome and UI open/settings |
| Experimentation | `experiment_exposed`; existing outcome events with validated experiment context | First actual UI exposure; server-trusted conversion attribution |
| Reliability | `page_load`, `app_error` | Coarse client buckets only |

`generation_started → generation_completed|generation_failed` is deduplicated per request. `first_generation_completed`, `first_study_session_completed`, and `first_value_reached` use actor-level milestone keys. `meaningful_study_return` uses one actor/day key. Client events use a UUID idempotency key.

## Funnel definitions

**Core activation:** production `landing_viewed` → `signup_completed` (optional for guest path) → `source_added|first_source_added` → `generation_completed` → `study_session_completed` → `first_value_reached`. The separate guest-first-value funnel is `guest_started|landing_viewed` → `first_value_reached` → `signup_prompt_shown` → `signup_completed_after_value|signup_completed`.

**First value:** the first trusted successful learning result, currently successful material generation or completed transcription, consistent with Phase 4A. It is an actor/person milestone and cannot be emitted by the browser.

**Time to first value:** milliseconds from a person's earliest production `landing_viewed` (or `signup_completed` when no landing event exists) to first `first_value_reached`. Report median and P75; exclude negative durations and label cohorts with fewer than 20 activations.

**Generation success:** distinct completed requests / distinct started requests; failure rate is distinct failed / started. Segment by safe `source_type`, `generation_type`, and trusted plan. PDF funnel is upload started → upload completed → extraction/OCR completed → generation completed. Lecture funnel is recording started → recording completed → transcription completed → notes/cards/quiz generation.

**Monetization:** pricing viewed → upgrade clicked → checkout started → checkout returned → trusted subscription activated. Upgrade source is the allowlisted `eventContext`, never a URL. Conversion denominators must be stated (pricing viewers, checkout starters, or free active users).

**Referral:** link copied/shared → visit → signup → referred first value → qualification → reward. Analytics observes Phase 4F; it does not grant rewards.

**Notification return:** reminder sent → reminder opened → meaningful study within 24 hours. Compare with eligible non-sent cohorts, do not infer causality without an experiment.

## Retention and adoption definitions

An activation cohort is the UTC calendar date of `first_value_reached`. D1, D7, and D30 retention are the percentage of activated people with a trusted meaningful completion on exactly UTC cohort day +1, +7, or +30. This is meaningful-study retention, not a page visit. Also report rolling return (at least one meaningful completion by day N) separately and label it clearly.

WAU and MAU are distinct stitched identities with meaningful study in trailing 7/30 days. Feature adoption for a period is distinct meaningful active people using the feature / all meaningful active people in the same period. Ask Buddy adoption uses trusted response completion; Study Plan uses task completion; Adaptive uses session completion; Mistake Notebook uses smart review completion. Learning quality metrics (mastery, accuracy, due cards, weak topics, mistakes) stay in the existing learning analytics domain and are never mixed into product conversion tables.

## Reporting queries

Run these against production-tagged D1 data or a read replica/export. They are intentionally documentation/SQL, not a new insecure admin page.

```sql
-- Daily canonical event health
SELECT date(occurred_at/1000,'unixepoch') day,event_name,event_source,COUNT(*) events,
       COUNT(DISTINCT actor_key) actors
FROM analytics_events
WHERE environment='production' AND occurred_at>=unixepoch('now','-30 days')*1000
GROUP BY day,event_name,event_source ORDER BY day DESC,event_name;

-- North Star: trailing seven-day meaningful students (apply identity expression above in production report)
SELECT COUNT(DISTINCT COALESCE(user_id,actor_key)) was_cms
FROM analytics_events
WHERE environment='production'
  AND occurred_at>=unixepoch('now','-7 days')*1000
  AND event_source='server'
  AND event_name IN ('generation_completed','transcription_completed','flashcard_session_completed','quiz_completed','review_completed','adaptive_practice_completed','smart_review_completed');

-- Generation success by source and generation type
SELECT source_type,generation_type,
  COUNT(DISTINCT CASE WHEN event_name='generation_started' THEN dedupe_key END) started,
  COUNT(DISTINCT CASE WHEN event_name='generation_completed' THEN dedupe_key END) completed,
  COUNT(DISTINCT CASE WHEN event_name='generation_failed' THEN dedupe_key END) failed
FROM analytics_events WHERE environment='production' AND occurred_at>=unixepoch('now','-30 days')*1000
GROUP BY source_type,generation_type;

-- Exact-day meaningful retention cohort input
WITH activated AS (
  SELECT actor_key,date(MIN(occurred_at)/1000,'unixepoch') cohort_day
  FROM analytics_events WHERE environment='production' AND event_name='first_value_reached' GROUP BY actor_key
), returns AS (
  SELECT DISTINCT actor_key,date(occurred_at/1000,'unixepoch') return_day
  FROM analytics_events WHERE environment='production' AND event_name='meaningful_study_return'
)
SELECT cohort_day,COUNT(*) activated,
  SUM(EXISTS(SELECT 1 FROM returns r WHERE r.actor_key=a.actor_key AND r.return_day=date(a.cohort_day,'+1 day'))) d1,
  SUM(EXISTS(SELECT 1 FROM returns r WHERE r.actor_key=a.actor_key AND r.return_day=date(a.cohort_day,'+7 days'))) d7,
  SUM(EXISTS(SELECT 1 FROM returns r WHERE r.actor_key=a.actor_key AND r.return_day=date(a.cohort_day,'+30 days'))) d30
FROM activated a GROUP BY cohort_day ORDER BY cohort_day DESC;
```

## Environment and operations

Set server-only `BUDDY_ANALYTICS_ENV=production|preview|development`. If omitted, local builds use `development` and production builds use `production`; preview environments must explicitly set `preview`. Never expose this or analytics internals as `NEXT_PUBLIC_*`. Local D1 is separate, and every query must still filter `environment='production'` for business reporting.

Monitor server/client event balance, unknown event rejections, daily volume, duplicate rate, generation failure rate, and the analytics endpoint's latency/error rate. A broken analytics migration should be alerted on but must not break study operations. Taxonomy changes require updating the type list, runtime allowlist, this document, tests, and `event_version` when semantics change.
