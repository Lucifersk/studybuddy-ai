import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  appendTranscriptText,
  audioExtension,
  countTranscriptWords,
  formatRecordingTime,
  negotiateRecordingMimeType,
} from "../app/utils/lectureRecording.ts";
import {
  deleteLecture,
  getDashboardLectures,
  getLecture,
  saveLecture,
  updateLecture,
} from "../app/services/lecturePersistence.ts";
import {
  claimTranscriptionSegment,
  completeTranscriptionRequest,
  failTranscriptionRequest,
  getTranscriptionUsageSummary,
  recordTranscriptionSegment,
  reserveTranscriptionRequest,
} from "../app/services/transcriptionUsagePersistence.ts";
import { UsagePersistenceError, actorForGuest, actorForUser, getUsageSummary } from "../app/services/usagePersistence.ts";

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(columnName) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return columnName && row ? row[columnName] ?? null : row; }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  runSync() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
  async run() { return this.runSync(); }
}

class Database {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys = ON"); }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try { const results = statements.map((statement) => statement.runSync()); this.sqlite.exec("COMMIT"); return results; }
    catch (error) { this.sqlite.exec("ROLLBACK"); throw error; }
  }
}

async function database() {
  const db = new Database();
  const directory = new URL("../drizzle/", import.meta.url);
  const names = (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  for (const name of names) {
    const migration = await readFile(new URL(name, directory), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(statement);
  }
  return db;
}

function metadata(id, index = 0, count = 1) {
  return { transcriptionRequestId: id, segmentCount: count, segmentIndex: index, durationSeconds: 60, totalDurationSeconds: count * 60, audioBytes: 1000, mimeType: "audio/webm;codecs=opus" };
}

async function successfulTranscription(db, actor, id, count, now) {
  let request;
  for (let index = 0; index < count; index += 1) {
    const details = metadata(id, index, count);
    request = await reserveTranscriptionRequest(db, actor, details, now + index * 10);
    await claimTranscriptionSegment(db, actor, details, now + index * 10 + 1);
    await recordTranscriptionSegment(db, request.id, details, "openai", "test-transcribe", now + index * 10 + 2);
  }
  return completeTranscriptionRequest(db, actor, id, now + 100);
}

test("lecture recording helpers negotiate formats and do not impose a transcript word cap", () => {
  assert.equal(negotiateRecordingMimeType((type) => type === "audio/mp4"), "audio/mp4");
  assert.equal(negotiateRecordingMimeType(() => false), "");
  assert.equal(formatRecordingTime(5), "00:05");
  assert.equal(formatRecordingTime(3661), "01:01:01");
  assert.equal(audioExtension("audio/ogg;codecs=opus"), "ogg");
  assert.equal(countTranscriptWords(" hello   mixed भाषा world "), 4);
  assert.equal(appendTranscriptText("First part.  ", "  Second part."), "First part.\n\nSecond part.");
});

test("continuing a saved lecture persists the new transcript and duration", async () => {
  const db = await database();
  const first = await saveLecture(db, "lecture_owner", {
    clientSaveKey: "lecture_continue_key", title: "Java lecture", rawTranscript: "First part.", editedTranscript: "First part corrected.", durationSeconds: 30,
    transcriptSegments: [{ text: "First part.", durationSeconds: 30 }],
  });
  const rawTranscript = appendTranscriptText("First part.", "Second part.");
  const editedTranscript = appendTranscriptText("First part corrected.", "Second part.");
  const updated = await updateLecture(db, "lecture_owner", first.lecture.id, {
    rawTranscript, editedTranscript, durationSeconds: 55,
    transcriptSegments: [{ text: "First part.", durationSeconds: 30 }, { text: "Second part.", durationSeconds: 25 }],
  });
  assert.equal(updated.rawTranscript, rawTranscript);
  assert.equal(updated.editedTranscript, editedTranscript);
  assert.equal(updated.durationSeconds, 55);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM lecture_transcript_segments WHERE lecture_id = ?").get(first.lecture.id).count, 2);
  assert.equal((await getLecture(db, "lecture_owner", first.lecture.id)).editedTranscript, editedTranscript);
});

test("long lecture transcripts persist privately, remain editable, list in the dashboard, and delete safely", async () => {
  const db = await database();
  const transcript = Array.from({ length: 2505 }, (_, index) => `word${index}`).join(" ");
  const created = await saveLecture(db, "lecture_owner", { clientSaveKey: "lecture_save_key_123", title: "Physics lecture", rawTranscript: transcript, editedTranscript: transcript, durationSeconds: 3600 });
  assert.equal(created.duplicate, false);
  assert.equal(created.lecture.wordCount, 2505);
  assert.equal((await saveLecture(db, "lecture_owner", { clientSaveKey: "lecture_save_key_123", title: "Duplicate", rawTranscript: transcript, editedTranscript: transcript, durationSeconds: 3600 })).duplicate, true);
  await assert.rejects(getLecture(db, "different_owner", created.lecture.id), (error) => error.status === 404);

  const edited = await updateLecture(db, "lecture_owner", created.lecture.id, { title: "Renamed lecture", editedTranscript: `${transcript} correction` });
  assert.equal(edited.wordCount, 2506);
  assert.equal(edited.rawTranscript, transcript);
  assert.equal((await getDashboardLectures(db, "lecture_owner"))[0].sourceType, "lecture");
  await deleteLecture(db, "lecture_owner", created.lecture.id);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM lectures").get().count, 0);
});

test("transcription usage is separate, success-based, segmented once, and safe", async () => {
  const db = await database();
  const actor = actorForGuest("lecture-guest-quota");
  const now = Date.UTC(2026, 7, 23, 12);
  await successfulTranscription(db, actor, "transcription_success_123", 2, now);
  assert.deepEqual({ ...(await getTranscriptionUsageSummary(db, actor, now + 101)) }, {
    plan: "guest", planLabel: "Guest", used: 1, limit: 1, remaining: 0, reserved: 0,
    resetAt: "2026-08-24T00:00:00.000Z", nearLimit: false, limitReached: true,
    monthlyUsedSeconds: 120, monthlyReservedSeconds: 0, monthlyLimitSeconds: 900,
    monthlyRemainingSeconds: 780, monthlyResetAt: "2026-09-01T00:00:00.000Z", maxDurationSeconds: 900,
  });
  assert.equal((await getUsageSummary(db, actor, now + 101)).used, 0);
  await assert.rejects(reserveTranscriptionRequest(db, actor, metadata("transcription_blocked_123"), now + 61_000), (error) => error instanceof UsagePersistenceError && error.code === "transcription_usage_limit_reached");
  const eventColumns = db.sqlite.prepare("PRAGMA table_info(transcription_usage_events)").all().map((row) => row.name);
  assert.equal(eventColumns.some((name) => /transcript|audio_content|text|prompt/i.test(name)), false);
  assert.deepEqual({ ...db.sqlite.prepare("SELECT segment_count, duration_seconds, audio_bytes, provider, model FROM transcription_usage_events").get() }, { segment_count: 2, duration_seconds: 120, audio_bytes: 2000, provider: "openai", model: "test-transcribe" });
});

test("failed transcription releases reservation and can retry from its completed segment", async () => {
  const db = await database();
  const actor = actorForUser("lecture-free-user", "free");
  const now = Date.UTC(2026, 7, 23, 14);
  const first = metadata("transcription_retry_123", 0, 2);
  const request = await reserveTranscriptionRequest(db, actor, first, now);
  await claimTranscriptionSegment(db, actor, first, now + 1);
  await recordTranscriptionSegment(db, request.id, first, "openai", "test-transcribe", now + 2);
  await failTranscriptionRequest(db, actor, first.transcriptionRequestId, now + 3);
  assert.deepEqual({ used: (await getTranscriptionUsageSummary(db, actor, now + 4)).used, reserved: (await getTranscriptionUsageSummary(db, actor, now + 4)).reserved }, { used: 0, reserved: 0 });
  const second = metadata(first.transcriptionRequestId, 1, 2);
  await reserveTranscriptionRequest(db, actor, second, now + 61_000);
  await claimTranscriptionSegment(db, actor, second, now + 61_001);
  await recordTranscriptionSegment(db, request.id, second, "openai", "test-transcribe", now + 61_002);
  await completeTranscriptionRequest(db, actor, first.transcriptionRequestId, now + 61_003);
  assert.equal((await getTranscriptionUsageSummary(db, actor, now + 61_004)).used, 1);
});
