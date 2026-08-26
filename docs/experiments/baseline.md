# Phase 4G experiment baseline

Baseline status: Definition preserved; production values must be captured and signed off before treatment launch.

Use the established production-only Phase 4G definitions and save the query date/range, environment, counts, and rates below. Do not combine development or preview traffic.

| Metric | Required window | Baseline value | Captured at | Notes |
|---|---:|---:|---|---|
| First value rate | trailing 28 days | Pending | Pending | `first_value_reached` / eligible landing actors |
| Median time to first value | trailing 28 days | Pending | Pending | Also record P75; minimum 20 activations |
| Generation failure rate | trailing 28 days | Pending | Pending | `generation_failed` / terminal generation outcomes |
| Signup completion after value | trailing 28 days | Pending | Pending | Guest first value cohort |
| D7 meaningful-study retention | mature cohorts only | Pending | Pending | Exact UTC cohort day +7 |

The append-only canonical events preserve pre-treatment history. A baseline is not “captured” until an authorized operator fills this table (or an equivalent private analytics record) from production data and records the dates. The code intentionally keeps all experiments draft before that step.

