# Onboarding primary CTA v1

Status: Draft — implemented, not launched  
Owner: Product  
Experiment ID: `onboarding_primary_cta_v1`  
Surface: `onboarding_quick_start`

## Hypothesis

A more direct first-study CTA increases first value within 24 hours.

## Variants

- Control: “What do you want to study today?”
- Direct CTA: “Start Studying”

Upload PDF, Paste Notes, Record Lecture, Try Sample, helper copy, permissions, generation behavior, limits, and learning flows are identical.

## Measurement

- Primary: server-trusted `first_value_reached` within 24 hours of first exposure.
- Secondary: `first_source_added`, `signup_completed`, and Phase 4G time-to-first-value reporting.
- Guardrails: generation failure rate and onboarding abandonment. Also verify guest value-first access and signup completion are not harmed.
- Planned minimum: 7 full days and 200 exposed actors. Do not stop early because of a temporary lift.

## Launch checklist

- Capture and sign off the Phase 4G baseline in `baseline.md`.
- Manually verify both variants at 360px, 390px, 430px, and desktop.
- Verify guest, Free, authenticated, and Pro rendering; guest-to-signup keeps assignment.
- Verify keyboard order, semantic heading, focus behavior, contrast, no overflow, no hydration warning, and one exposure only.
- Begin with 90% control / 10% direct CTA. Confirm errors, failure rate, event balance, and exposure dedupe before 50/50.
- Record launch date and configuration here before enabling the server override.

## Result

Dates: Not launched  
Sample: Not available  
Primary metric: Not available  
Guardrails: Not available  
Decision: Keep control until the launch checklist and baseline are complete.

