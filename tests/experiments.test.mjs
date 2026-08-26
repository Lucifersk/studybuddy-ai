import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { allocatedVariant, assignmentForDefinition, configuredExperimentAssignment, hasMutualExclusionConflict, stableExperimentBucket } from "../app/services/experimentAssignment.ts";
import { summarizeExperimentCounts } from "../app/services/experimentAnalysis.ts";
import { effectiveExperiment, EXPERIMENTS, validateExperimentDefinition, validateExperimentRegistry } from "../app/services/experimentRegistry.ts";
import { experimentContextForOutcome, resolveExperimentAssignment } from "../app/services/experimentPersistence.ts";
import { parseAnalyticsEventInput, sanitizeAnalyticsProperties } from "../app/services/productAnalyticsSchema.ts";
import { ingestClientEvent, linkGuestToUser, trackServerEvent } from "../app/services/productAnalyticsPersistence.ts";
import { actorForGuest, actorForUser } from "../app/services/usagePersistence.ts";

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(column) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return column && row ? row[column] ?? null : row; }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  async run() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
}
class LocalD1 {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys=ON"); }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); }
}
async function database() {
  const db = new LocalD1(); const directory = new URL("../drizzle/", import.meta.url);
  for (const name of (await readdir(directory)).filter((value) => /^\d{4}_.+\.sql$/.test(value)).sort()) {
    const migration = await readFile(new URL(name, directory), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(statement);
  }
  return db;
}

const RUNNING_OVERRIDE = JSON.stringify({ onboarding_primary_cta: { status: "running", startedAt: "2026-08-26", allocation: { control: 5000, direct_cta: 5000 } } });

test("registry is typed, valid, control-safe, and invalid override fails closed", () => {
  assert.equal(validateExperimentRegistry(), true);
  assert.equal(EXPERIMENTS.onboarding_primary_cta.status, "draft");
  assert.equal(effectiveExperiment("onboarding_primary_cta", RUNNING_OVERRIDE).status, "running");
  assert.equal(effectiveExperiment("onboarding_primary_cta", JSON.stringify({ onboarding_primary_cta: { status: "running" } })).status, "paused");
  const failed = effectiveExperiment("onboarding_primary_cta", JSON.stringify({ onboarding_primary_cta: { status: "running", allocation: { control: 1, direct_cta: 1 } } }));
  assert.equal(failed.status, "paused");
  assert.equal(failed.allocation.control, 10_000);
  assert.throws(() => validateExperimentDefinition({ ...EXPERIMENTS.onboarding_primary_cta, variants: ["control", "control"] }), /unique variants/);
});

test("hash assignment is deterministic, stable across refreshes, and follows allocation", () => {
  const running = effectiveExperiment("onboarding_primary_cta", RUNNING_OVERRIDE);
  const identity = "guest:stable-person";
  const first = allocatedVariant(running, identity);
  for (let refresh = 0; refresh < 20; refresh += 1) assert.equal(allocatedVariant(running, identity), first);
  assert.equal(stableExperimentBucket(running.key, identity), stableExperimentBucket(running.key, identity));
  const counts = { control: 0, direct_cta: 0 };
  for (let index = 0; index < 10_000; index += 1) counts[allocatedVariant(running, `actor:${index}`)] += 1;
  assert.ok(counts.control > 4_500 && counts.control < 5_500, JSON.stringify(counts));
});

test("draft, paused, missing identity, and completed states have explicit fallbacks", () => {
  assert.deepEqual(configuredExperimentAssignment("onboarding_primary_cta", "actor"), {
    experimentId: "onboarding_primary_cta_v1", experimentKey: "onboarding_primary_cta", variant: "control", surface: "onboarding_quick_start", status: "draft", shouldExpose: false, excluded: false,
  });
  const noIdentity = configuredExperimentAssignment("onboarding_primary_cta", null, RUNNING_OVERRIDE);
  assert.equal(noIdentity.variant, "control"); assert.equal(noIdentity.shouldExpose, true);
  const completed = assignmentForDefinition({ ...effectiveExperiment("onboarding_primary_cta", RUNNING_OVERRIDE), status: "completed", endedAt: "2026-09-30", winner: "direct_cta" }, "new-user");
  assert.equal(completed.variant, "direct_cta"); assert.equal(completed.shouldExpose, false);
});

test("D1 assignment is sticky and a guest keeps the variant after signup", async () => {
  const previous = process.env.BUDDY_EXPERIMENT_OVERRIDES; process.env.BUDDY_EXPERIMENT_OVERRIDES = RUNNING_OVERRIDE;
  try {
    const db = await database(); const guestId = "123e4567-e89b-12d3-a456-426614174111"; const guest = actorForGuest(guestId);
    const first = await resolveExperimentAssignment(db, guest, "onboarding_primary_cta");
    for (let refresh = 0; refresh < 20; refresh += 1) assert.equal((await resolveExperimentAssignment(db, guest, "onboarding_primary_cta")).variant, first.variant);
    const user = actorForUser("experiment-user", "free");
    await linkGuestToUser(db, user, guestId, 100);
    const signedIn = await resolveExperimentAssignment(db, user, "onboarding_primary_cta", { priorGuestId: guestId, now: 101 });
    assert.equal(signedIn.variant, first.variant);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM experiment_assignments WHERE experiment_id=?").get(first.experimentId).count, 2);
  } finally { if (previous === undefined) delete process.env.BUDDY_EXPERIMENT_OVERRIDES; else process.env.BUDDY_EXPERIMENT_OVERRIDES = previous; }
});

test("exposure is validated, deduplicated, privacy-safe, and attributes only an exposed conversion", async () => {
  const previous = process.env.BUDDY_EXPERIMENT_OVERRIDES; process.env.BUDDY_EXPERIMENT_OVERRIDES = RUNNING_OVERRIDE;
  try {
    const db = await database(); const guest = actorForGuest("123e4567-e89b-12d3-a456-426614174222"); const now = Date.now();
    const assignment = await resolveExperimentAssignment(db, guest, "onboarding_primary_cta", { now });
    const properties = { experimentId: assignment.experimentId, variant: assignment.variant, experimentSurface: assignment.surface, notes: "private notes", transcript: "private transcript" };
    const event = parseAnalyticsEventInput({ eventName: "experiment_exposed", properties, eventId: "exposure_event_001", occurredAt: now }, now);
    assert.deepEqual(event.properties, { experimentId: assignment.experimentId, variant: assignment.variant, experimentSurface: assignment.surface });
    assert.deepEqual(await ingestClientEvent(db, guest, event), { recorded: true });
    assert.deepEqual(await ingestClientEvent(db, guest, { ...event, eventId: "exposure_event_002", occurredAt: now + 1 }), { recorded: false });
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM analytics_events WHERE event_name='experiment_exposed'").get().count, 1);

    await trackServerEvent(db, guest, "generation_completed", { sourceType: "manual_notes", generationType: "flashcards", success: true }, { dedupeKey: "experiment-generation", occurredAt: now + 100 });
    const attributed = JSON.parse(db.sqlite.prepare("SELECT properties_json FROM analytics_events WHERE event_name='first_value_reached'").get().properties_json);
    assert.equal(attributed.experimentId, assignment.experimentId); assert.equal(attributed.variant, assignment.variant);
    assert.doesNotMatch(JSON.stringify(attributed), /private notes|private transcript/);

    const unexposed = actorForGuest("123e4567-e89b-12d3-a456-426614174333");
    await resolveExperimentAssignment(db, unexposed, "onboarding_primary_cta", { now });
    assert.deepEqual(await experimentContextForOutcome(db, unexposed, "first_value_reached", now + 100), {});
  } finally { if (previous === undefined) delete process.env.BUDDY_EXPERIMENT_OVERRIDES; else process.env.BUDDY_EXPERIMENT_OVERRIDES = previous; }
});

test("mutual exclusion and statistics helpers avoid confounded or overstated results", () => {
  assert.equal(hasMutualExclusionConflict(EXPERIMENTS.onboarding_primary_cta, [EXPERIMENTS.try_sample_visibility.id], [EXPERIMENTS.try_sample_visibility.id]), true);
  assert.equal(hasMutualExclusionConflict(EXPERIMENTS.pricing_value_copy, [EXPERIMENTS.onboarding_primary_cta.id], []), false);
  const summary = summarizeExperimentCounts([{ variant: "control", exposedUsers: 100, primaryConversions: 20 }, { variant: "direct_cta", exposedUsers: 100, primaryConversions: 25 }]);
  assert.equal(summary[0].conversionRate, 0.2); assert.ok(Math.abs(summary[1].absoluteDifferenceFromControl - 0.05) < 1e-12); assert.ok(Math.abs(summary[1].relativeLiftFromControl - 0.25) < 1e-12);
  assert.ok(summary[1].confidenceInterval95.low < 0.25 && summary[1].confidenceInterval95.high > 0.25);
});

test("experiment analytics rejects incomplete exposure and does not allow context on unrelated events", () => {
  const now = Date.now();
  assert.throws(() => parseAnalyticsEventInput({ eventName: "experiment_exposed", properties: { experimentId: "onboarding_primary_cta_v1" }, eventId: "exposure_event_003", occurredAt: now }, now), /metadata is invalid/);
  assert.deepEqual(sanitizeAnalyticsProperties("generation_started", { experimentId: "onboarding_primary_cta_v1", variant: "direct_cta", notes: "secret" }), {});
});

test("migration, UI, and documentation preserve a draft-gated initial launch", async () => {
  const [migration, input, page, docs, baseline] = await Promise.all([
    readFile(new URL("../drizzle/0022_naive_umar.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/components/InputScreen.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/start/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../docs/experiments/README.md", import.meta.url), "utf8"),
    readFile(new URL("../docs/experiments/baseline.md", import.meta.url), "utf8"),
  ]);
  assert.match(migration, /experiment_assignments_identity_unique/); assert.match(migration, /experiment_assignments_exposure_idx/);
  assert.match(input, /Start Studying/); assert.match(input, /What do you want to study today/); assert.match(input, /trackExperimentExposure/);
  assert.match(page, /resolveExperimentAssignment/); assert.match(page, /sec-gpc/);
  for (const phrase of ["BUDDY_EXPERIMENT_OVERRIDES", "Mutual exclusion", "Wilson", "server-trusted", "before treatment launch"]) assert.match(`${docs}\n${baseline}`, new RegExp(phrase, "i"));
});
