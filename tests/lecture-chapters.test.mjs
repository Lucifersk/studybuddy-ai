import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { deleteLecture, getDashboardLectures, getLecture, getLectureChapterSource, renameLectureChapter, saveDetectedLectureChapters, saveLecture, updateLecture } from "../app/services/lecturePersistence.ts";
import { saveLectureChapterStudyContent } from "../app/services/studyPersistence.ts";
import { buildTranscriptUnits, chunkTranscriptUnits, finalizeChapterCandidates, localChapterCandidates, transcriptFingerprint } from "../app/utils/lectureChapters.ts";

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
  async batch(statements) { this.sqlite.exec("BEGIN IMMEDIATE"); try { const results = statements.map((statement) => statement.runSync()); this.sqlite.exec("COMMIT"); return results; } catch (error) { this.sqlite.exec("ROLLBACK"); throw error; } }
}
async function database() {
  const db = new Database();
  const names = ["0000_strong_pride.sql", "0001_lonely_molly_hayes.sql", "0002_perpetual_ghost_rider.sql", "0003_equal_captain_marvel.sql", "0004_amused_the_leader.sql", "0005_brave_morph.sql", "0006_safe_titania.sql", "0007_concerned_dexter_bennett.sql", "0008_tricky_gateway.sql", "0009_pale_darwin.sql", "0010_bizarre_trish_tilby.sql", "0011_faithful_diamondback.sql", "0012_vengeful_romulus.sql", "0013_tranquil_gargoyle.sql", "0014_flimsy_calypso.sql", "0025_study_source_page_spans.sql"];
  for (const name of names) {
    const migration = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(statement);
  }
  return db;
}

const cards = Array.from({ length: 5 }, (_, index) => ({ question: `What does process concept ${index + 1} mean?`, answer: `The process answer ${index + 1}.` }));
const settings = { difficulty: "medium", subject: "computer-science", customSubject: "", examType: "university-exam", flashcardCount: 5, quizQuestionCount: 5 };

test("semantic transitions form grounded chapters while one narrow topic stays one chapter", () => {
  const transcript = "A process is a running program. It owns resources. Now let's move to process states. Ready processes wait for CPU time. Running processes use the CPU. Next we'll discuss CPU scheduling. The scheduler selects runnable work. Scheduling policies compare waiting time.";
  const units = buildTranscriptUnits(transcript);
  const chapters = finalizeChapterCandidates(localChapterCandidates(units), units);
  assert.equal(chapters.length, 3);
  assert.deepEqual(chapters.map((chapter) => chapter.startUnit), [0, 2, 5]);
  assert.equal(chapters[0].startUnit, 0);
  assert.equal(chapters.at(-1).endUnit, units.length - 1);
  for (const chapter of chapters) assert.ok(transcript.includes(units[chapter.startUnit].text));

  const narrow = buildTranscriptUnits("A semaphore controls access to a shared resource. Its counter tracks permits. Wait decreases the counter. Signal increases the counter. Blocking occurs when no permit is available.");
  assert.equal(localChapterCandidates(narrow).length, 1);
});

test("long transcripts use map chunks without truncating late content or turning every chunk into a final chapter", () => {
  const sections = Array.from({ length: 9 }, (_, section) => `Now let's move to semantic topic ${section + 1}. ${Array.from({ length: 950 }, (_, index) => `concept${section}-${index}${index % 30 === 0 ? "." : ""}`).join(" ")}`);
  const transcript = sections.join(" ");
  const units = buildTranscriptUnits(transcript);
  const chunks = chunkTranscriptUnits(units);
  const chapters = finalizeChapterCandidates(localChapterCandidates(units), units);
  assert.ok(chunks.length > 3);
  assert.ok(chapters.length >= 6 && chapters.length <= 15);
  assert.notEqual(chapters.length, chunks.length);
  assert.equal(chapters[0].startUnit, 0);
  assert.equal(chapters.at(-1).endUnit, units.length - 1);
  assert.match(units.slice(chapters.at(-1).startUnit, chapters.at(-1).endUnit + 1).map((unit) => unit.text).join(" "), /topic 9/i);
});

test("chapters persist with reliable timestamps, protect ownership and stale edits, and scope study material", async () => {
  const db = await database();
  const segments = [
    { text: "A process is a running program. It owns memory and resources.", durationSeconds: 120 },
    { text: "Now let's move to process states. Ready, running, and blocked describe execution status.", durationSeconds: 180 },
    { text: "Next we'll discuss CPU scheduling. The scheduler selects runnable processes using supported policies.", durationSeconds: 240 },
  ];
  const transcript = segments.map((segment) => segment.text).join("\n\n");
  const lecture = (await saveLecture(db, "chapter-owner-a", { clientSaveKey: "chapter-lecture-save", title: "Operating Systems", rawTranscript: transcript, editedTranscript: transcript, durationSeconds: 540, transcriptSegments: segments })).lecture;
  const units = buildTranscriptUnits(transcript);
  const candidates = finalizeChapterCandidates(localChapterCandidates(units), units);
  const collection = await saveDetectedLectureChapters(db, "chapter-owner-a", lecture.id, { chapters: candidates, units, sourceTranscriptHash: transcriptFingerprint(transcript), provider: "smart-fallback", model: null, replaceConfirmed: false });
  assert.equal(collection.chapters.length, 3);
  assert.equal(collection.stale, false);
  assert.equal(collection.chapters[0].startTimeSeconds, 0);
  assert.ok(collection.chapters[1].startTimeSeconds >= 120);
  assert.ok(collection.chapters[2].endTimeSeconds <= 540);
  await assert.rejects(getLectureChapterSource(db, "chapter-owner-b", lecture.id, collection.chapters[0].id), (error) => error.status === 404);
  await assert.rejects(renameLectureChapter(db, "chapter-owner-b", lecture.id, collection.chapters[0].id, { title: "Stolen" }), (error) => error.status === 404);

  const selected = collection.chapters[1];
  const source = await getLectureChapterSource(db, "chapter-owner-a", lecture.id, selected.id);
  assert.match(source.sourceText, /process states/i);
  assert.doesNotMatch(source.sourceText, /CPU scheduling/i);
  const saved = await saveLectureChapterStudyContent(db, "chapter-owner-a", lecture.id, selected.id, { clientSaveKey: "chapter-cards-save", contentType: "flashcards", focus: "balanced", flashcards: cards, quiz: [], generationSettings: settings, replaceConfirmed: false });
  assert.equal(saved.studySet.studySet.sourceChapterId, selected.id);
  assert.equal(saved.studySet.studySet.lectureId, lecture.id);
  assert.match(saved.studySet.studySet.sourceText, /process states/i);
  assert.doesNotMatch(saved.studySet.studySet.sourceText, /CPU scheduling/i);
  assert.equal(saved.studySet.review.newCount, 5);
  assert.equal((await getDashboardLectures(db, "chapter-owner-a"))[0].chapterCount, 3);

  const edited = `${transcript}\n\nA new final section explains starvation prevention.`;
  await updateLecture(db, "chapter-owner-a", lecture.id, { editedTranscript: edited });
  assert.equal((await getLecture(db, "chapter-owner-a", lecture.id)).chapterCollection.stale, true);
  await assert.rejects(getLectureChapterSource(db, "chapter-owner-a", lecture.id, selected.id), /Update these chapters/i);
  const editedUnits = buildTranscriptUnits(edited);
  const replacement = finalizeChapterCandidates(localChapterCandidates(editedUnits), editedUnits);
  await assert.rejects(saveDetectedLectureChapters(db, "chapter-owner-a", lecture.id, { chapters: replacement, units: editedUnits, sourceTranscriptHash: transcriptFingerprint(edited), provider: "smart-fallback", model: null, replaceConfirmed: false }), /remove study material/i);
  const updated = await saveDetectedLectureChapters(db, "chapter-owner-a", lecture.id, { chapters: replacement, units: editedUnits, sourceTranscriptHash: transcriptFingerprint(edited), provider: "smart-fallback", model: null, replaceConfirmed: true });
  assert.equal(updated.stale, false);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM study_sets WHERE user_id = ?").get("chapter-owner-a").count, 0);

  await deleteLecture(db, "chapter-owner-a", lecture.id);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM lecture_chapters").get().count, 0);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM lecture_transcript_segments").get().count, 0);
});

test("old lectures create text chapters without fabricated timestamps", async () => {
  const db = await database();
  const transcript = "Trees contain nodes and edges. A root has no parent. Now let's move to traversal. Breadth-first traversal uses a queue. Depth-first traversal uses a stack or recursion.";
  const lecture = (await saveLecture(db, "old-lecture-owner", { clientSaveKey: "old-lecture-save", title: "Trees", rawTranscript: transcript, editedTranscript: transcript, durationSeconds: 420 })).lecture;
  const units = buildTranscriptUnits(transcript);
  const chapters = finalizeChapterCandidates(localChapterCandidates(units), units);
  const saved = await saveDetectedLectureChapters(db, "old-lecture-owner", lecture.id, { chapters, units, sourceTranscriptHash: transcriptFingerprint(transcript), provider: "smart-fallback", model: null, replaceConfirmed: false });
  assert.ok(saved.chapters.length >= 2);
  assert.ok(saved.chapters.every((chapter) => chapter.startTimeSeconds === null && chapter.endTimeSeconds === null));
});
