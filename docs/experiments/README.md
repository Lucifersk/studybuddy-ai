# Buddy AI experiments (Phase 4H)

Experiments compare one truthful product change at a time. They never authorize Pro access, change prices or limits, alter checkout/webhook behavior, read private learning content, or override notification/referral rules. Phase 4G canonical analytics remains the measurement source of truth.

## Architecture

- `experimentRegistry.ts` owns typed keys, hypotheses, variants, allocation, surfaces, exclusion groups, metrics, attribution windows, minimum duration/sample, and lifecycle state.
- `experimentAssignment.ts` maps `experiment key + actor identity` to one of 10,000 deterministic buckets. Allocation can be 50/50 or a cautious 90/10 without `Math.random()`.
- `experimentPersistence.ts` stores one row per experiment version and actor, copies a guest assignment to the signed-in actor, records first actual exposure once, enforces active exclusion groups, and attributes only a matching server-trusted outcome inside its declared window.
- The home server resolves onboarding assignment before rendering, so there is no control-to-treatment layout flicker or hydration mismatch. A brand-new guest with no cookie sees control; their first validated exposure seeds that exact assignment after the existing random guest cookie is created.
- `experiment_exposed` is the only new client event. Existing meaningful outcomes, such as `first_value_reached` or server-trusted `subscription_activated`, receive the validated `experimentId` and `variant` only when a real prior exposure exists.

Normal users have no experiment metrics or controls. Reporting uses least-privilege D1/provider access and the documented queries below; no new admin surface was created.

## Launch and kill switch

Every registry entry is deliberately `draft`, so production receives control until baseline capture and manual variant QA are complete. An explicit server-only override can launch, ramp, pause, or return an experiment to draft:

```text
BUDDY_EXPERIMENT_OVERRIDES={"onboarding_primary_cta":{"status":"running","startedAt":"2026-09-01","allocation":{"control":9000,"direct_cta":1000}}}
```

After a clean 10% smoke window, an explicit decision may change the allocation to 50/50. To stop immediately, set its status to `paused`; all users receive control and no new exposures are recorded. Invalid JSON, unknown keys/fields, invalid variants, or an allocation not totaling 10,000 basis points fail closed to paused/control. Do not expose this variable as `NEXT_PUBLIC_*`.

Completed experiments must have a documented `winner` and `endedAt`. New users then receive that explicit winner without new experimental exposure. Winner promotion is never automatic.

## Exposure and privacy semantics

An exposure is recorded only when the quick-start choices are actually rendered. The server dedupe key is `experiment + actor`, so repeated React renders or refreshes cannot create dozens of exposure rows/events. DNT and Global Privacy Control receive control on server-rendered onboarding. The existing local analytics opt-out prevents client exposure events. Reporting counts exposed actors only; assignment alone never counts as participation.

Safe experiment fields are limited to experiment ID, variant, enumerated surface, server-derived plan, coarse device type, and timestamps. Notes, PDFs, filenames, transcripts, questions, answers, chats, URLs, email, and payment details are not accepted.

Analytics or experiment-store failure returns control and never blocks onboarding, studying, pricing, or checkout. If exposure measurement becomes unhealthy in production, pause the experiment rather than allowing an unmeasured treatment to run indefinitely.

## Mutual exclusion

Only one running experiment in an exclusion group can assign an actor. Current groups include `onboarding_entry`, `pricing`, `dashboard_primary`, `signup_after_value`, `upgrade_prompt`, and `lecture_primary_action`. Draft experiments do not exclude users. Do not launch onboarding CTA and sample visibility together.

## Result query

This query uses only canonical production events. The conversion event already contains server-validated attribution, so upgrades or first value reached without a matching exposure are excluded.

```sql
WITH stitched AS (
  SELECT e.*,
         COALESCE('user:'||e.user_id,
                  'user:'||(SELECT l.user_id FROM analytics_identity_links l WHERE l.guest_id=e.guest_id),
                  e.actor_key) person_key
  FROM analytics_events e
  WHERE environment='production'
), exposures AS (
  SELECT person_key,
         json_extract(properties_json, '$.experimentId') experiment_id,
         json_extract(properties_json, '$.variant') variant,
         MIN(occurred_at) exposed_at
  FROM stitched
  WHERE event_name='experiment_exposed'
    AND json_extract(properties_json, '$.experimentId')=?
  GROUP BY person_key, experiment_id, variant
), conversions AS (
  SELECT DISTINCT person_key,
         json_extract(properties_json, '$.experimentId') experiment_id,
         json_extract(properties_json, '$.variant') variant
  FROM stitched
  WHERE event_name=?
    AND json_extract(properties_json, '$.experimentId')=?
)
SELECT e.variant,
       COUNT(*) exposed_users,
       SUM(CASE WHEN c.actor_key IS NULL THEN 0 ELSE 1 END) primary_conversions,
       ROUND(1.0*SUM(CASE WHEN c.actor_key IS NULL THEN 0 ELSE 1 END)/COUNT(*),4) conversion_rate
FROM exposures e
LEFT JOIN conversions c ON c.person_key=e.person_key AND c.experiment_id=e.experiment_id AND c.variant=e.variant
GROUP BY e.variant;
```

Use `summarizeExperimentCounts` for conversion rate, absolute difference, relative lift, and a 95% Wilson interval. These are descriptive statistics, not permission to claim certainty. Respect minimum duration and sample, inspect guardrails, and document “no clear winner” when evidence is inconclusive.

## Initial queue

1. `onboarding_primary_cta`
2. `try_sample_visibility`
3. `signup_after_value_copy`
4. `dashboard_primary_cta`
5. `pricing_value_copy`
6. `limit_reached_copy`
7. `ask_buddy_discovery`

Run only one or a small non-confounding set at a time.
