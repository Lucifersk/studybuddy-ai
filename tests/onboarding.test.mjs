import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  getOnboardingSummary,
  parseOnboardingPreferences,
  parseProductEventInput,
  recordProductEvent,
  saveOnboardingPreferences,
} from "../app/services/onboardingPersistence.ts";
import { actorForGuest, actorForUser } from "../app/services/usagePersistence.ts";

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(column) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return column && row ? row[column] ?? null : row; }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  async run() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
}
class LocalD1 {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys = ON"); }
  prepare(sql) { return new Statement(this, sql); }
}

async function database() {
  const db = new LocalD1();
  const directory = new URL("../drizzle/", import.meta.url);
  const migrations = (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  for (const name of migrations) {
    const migration = await readFile(new URL(name, directory), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) db.sqlite.exec(statement);
  }
  return db;
}

test("product events accept safe funnel metadata only", () => {
  assert.deepEqual(parseProductEventInput({ eventName: "first_value_reached", sourceType: "sample", studyMode: "flashcards" }), { eventName: "first_value_reached", sourceType: "sample", studyMode: "flashcards" });
  assert.throws(() => parseProductEventInput({ eventName: "first_value_reached", notes: "private source text" }), /safe metadata only/);
  assert.throws(() => parseProductEventInput({ eventName: "unknown" }), /invalid/);
});

test("guest onboarding progress is idempotent and sample use does not consume quota", async () => {
  const db = await database();
  const actor = actorForGuest("onboarding-sample-guest");
  assert.equal((await getOnboardingSummary(db, actor)).hasAddedSource, false);
  assert.deepEqual(await recordProductEvent(db, actor, { eventName: "first_source_added", sourceType: "sample", studyMode: null }, 1), { recorded: true });
  assert.deepEqual(await recordProductEvent(db, actor, { eventName: "first_source_added", sourceType: "sample", studyMode: null }, 2), { recorded: false });
  await recordProductEvent(db, actor, { eventName: "first_generation_completed", sourceType: "sample", studyMode: "flashcards" }, 3);
  await recordProductEvent(db, actor, { eventName: "first_value_reached", sourceType: "sample", studyMode: "flashcards" }, 4);
  const summary = await getOnboardingSummary(db, actor);
  assert.equal(summary.hasAddedSource, true);
  assert.equal(summary.hasGeneratedStudyMaterial, true);
  assert.equal(summary.firstValueReached, true);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM usage_events").get().count, 0);
});

test("authenticated onboarding preferences and dismissal persist", async () => {
  const db = await database();
  const actor = actorForUser("new-onboarding-user", "free");
  assert.equal((await getOnboardingSummary(db, actor)).isFirstTime, true);
  const preferences = parseOnboardingPreferences({ studyLevel: "university", subject: "Biology", dismissed: false });
  await saveOnboardingPreferences(db, actor.userId, preferences, 10);
  let summary = await getOnboardingSummary(db, actor);
  assert.equal(summary.studyLevel, "university");
  assert.equal(summary.subject, "Biology");
  assert.equal(summary.isFirstTime, true);
  await saveOnboardingPreferences(db, actor.userId, { ...preferences, dismissed: true }, 11);
  summary = await getOnboardingSummary(db, actor);
  assert.equal(summary.onboardingDismissed, true);
  assert.equal(summary.isFirstTime, false);
});

test("onboarding UI exposes all source paths, a copyright-safe sample, and progressive dashboard loading", async () => {
  const [dashboard, input, sample, save, lecture] = await Promise.all([
    readFile(new URL("../app/components/DashboardApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/InputScreen.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/onboardingContent.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/SaveStudySetPanel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LectureRecorderApp.tsx", import.meta.url), "utf8"),
  ]);
  for (const action of ["Upload PDF", "Paste Notes", "Record Lecture", "Try Sample"]) assert.match(input, new RegExp(action));
  assert.match(sample, /Photosynthesis/);
  assert.match(dashboard, /if \(summary\.isFirstTime\) return/);
  assert.match(save, /Sign up to save/);
  assert.match(save, /Continue as guest/);
  assert.match(lecture, /No microphone\?/);
  assert.match(lecture, /Recommended next step/);
});
