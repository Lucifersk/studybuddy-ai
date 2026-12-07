import type { DashboardLecture } from "./dashboardTypes.ts";
import type { LectureNotesDepth, LectureNotesDocument, SavedLectureNotes } from "./lectureNotesTypes.ts";
import type { LectureStudyFocus, LectureStudyMaterialSummary } from "./lectureStudyTypes.ts";
import type { ChapterCandidate, LectureChapter, LectureChapterCollection, LectureTranscriptSegmentInput, TranscriptUnit } from "./lectureChapterTypes.ts";
import { EMPTY_CHAPTER_COLLECTION } from "./lectureChapterTypes.ts";
import { StudyPersistenceError, type D1DatabaseLike } from "./studyPersistence.ts";
import { countTranscriptWords, MAX_LECTURE_SECONDS } from "../utils/lectureRecording.ts";
import { validateLectureNotesDocument } from "../utils/lectureNotes.ts";
import { transcriptFingerprint } from "../utils/lectureChapters.ts";

export type SavedLecture = {
  id: string;
  title: string;
  rawTranscript: string;
  editedTranscript: string;
  durationSeconds: number;
  wordCount: number;
  transcriptionStatus: "complete" | "failed";
  createdAt: string;
  updatedAt: string;
};

export type SavedLectureDetail = SavedLecture & { studyNotes: SavedLectureNotes | null; studyMaterial: LectureStudyMaterialSummary; chapterCollection: LectureChapterCollection };

type LectureRow = {
  id: string;
  user_id: string;
  client_save_key: string;
  title: string;
  raw_transcript: string;
  edited_transcript: string;
  duration_seconds: number;
  word_count: number;
  transcription_status: "complete" | "failed";
  created_at: number;
  updated_at: number;
};

type LectureNotesRow = {
  id: string; lecture_id: string; user_id: string; notes_depth: LectureNotesDepth; subject: string; exam_type: string;
  include_buddy_examples: number; notes_json: string; provider: string; model: string | null; created_at: number; updated_at: number;
};

type LectureSegmentRow = { position: number; text: string; start_time_seconds: number; end_time_seconds: number; start_text_offset: number; end_text_offset: number };
type LectureChapterRow = {
  id: string; lecture_id: string; position: number; title: string; summary: string; start_time_seconds: number | null; end_time_seconds: number | null;
  start_text_offset: number; end_text_offset: number; key_concepts_json: string; study_relevant: number; created_at: number; updated_at: number;
  study_set_id: string | null; focus: LectureStudyFocus | null; flashcard_count: number; quiz_question_count: number; reviewed_count: number; attempt_count: number;
};

const ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const MAX_TRANSCRIPT_CHARS = 2_000_000;

function objectValue(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new StudyPersistenceError("The lecture request is invalid.", 400);
  if ("userId" in value) throw new StudyPersistenceError("User identity must come from the authenticated session.", 400);
  return value as Record<string, unknown>;
}

function textValue(value: unknown, label: string, max: number) {
  if (typeof value !== "string") throw new StudyPersistenceError(`${label} is required.`, 400);
  const clean = value.trim();
  if (!clean || clean.length > max) throw new StudyPersistenceError(`${label} is invalid.`, 400);
  return clean;
}

function transcriptSegments(value: unknown, rawTranscript: string, durationSeconds: number): LectureTranscriptSegmentInput[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 200) throw new StudyPersistenceError("Transcript segments are invalid.", 400);
  const segments = value.map((item) => {
    const row = objectValue(item);
    return { text: textValue(row.text, "Transcript segment", MAX_TRANSCRIPT_CHARS), durationSeconds: Number(row.durationSeconds) };
  });
  if (segments.some((item) => !Number.isInteger(item.durationSeconds) || item.durationSeconds < 1 || item.durationSeconds > MAX_LECTURE_SECONDS)) throw new StudyPersistenceError("Transcript segment timing is invalid.", 400);
  if (segments.reduce((sum, item) => sum + item.durationSeconds, 0) > durationSeconds + segments.length) throw new StudyPersistenceError("Transcript segment timing is invalid.", 400);
  if (segments.map((item) => item.text).join("\n\n").trim() !== rawTranscript.trim()) throw new StudyPersistenceError("Transcript segments do not match the saved transcript.", 400);
  return segments;
}

function segmentStatements(db: D1DatabaseLike, lectureId: string, userId: string, segments: LectureTranscriptSegmentInput[], now: number) {
  let time = 0;
  let offset = 0;
  return segments.map((segment, position) => {
    const startTime = time;
    const startOffset = offset;
    time += segment.durationSeconds;
    offset += segment.text.length;
    const statement = db.prepare("INSERT INTO lecture_transcript_segments (id, lecture_id, user_id, position, text, start_time_seconds, end_time_seconds, start_text_offset, end_text_offset, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), lectureId, userId, position, segment.text, startTime, time, startOffset, offset, now);
    offset += 2;
    return statement;
  });
}

function lectureFromRow(row: LectureRow): SavedLecture {
  return {
    id: row.id,
    title: row.title,
    rawTranscript: row.raw_transcript,
    editedTranscript: row.edited_transcript,
    durationSeconds: Number(row.duration_seconds),
    wordCount: Number(row.word_count),
    transcriptionStatus: row.transcription_status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

async function ownedLecture(db: D1DatabaseLike, userId: string, id: string) {
  if (!ID_PATTERN.test(id)) throw new StudyPersistenceError("Lecture not found.", 404);
  const row = await db.prepare("SELECT * FROM lectures WHERE id = ? AND user_id = ? LIMIT 1").bind(id, userId).first<LectureRow>();
  if (!row) throw new StudyPersistenceError("Lecture not found.", 404);
  return row;
}

function notesFromRow(row: LectureNotesRow): SavedLectureNotes {
  let parsed: unknown;
  try { parsed = JSON.parse(row.notes_json); } catch { throw new StudyPersistenceError("Saved lecture notes are corrupted.", 500); }
  return {
    id: row.id, lectureId: row.lecture_id, notesDepth: row.notes_depth, subject: row.subject, examType: row.exam_type,
    includeBuddyExamples: Boolean(row.include_buddy_examples), notes: validateLectureNotesDocument(parsed), provider: row.provider,
    model: row.model, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
  };
}

async function lectureNotesRow(db: D1DatabaseLike, userId: string, lectureId: string) {
  return db.prepare("SELECT * FROM lecture_notes WHERE lecture_id = ? AND user_id = ? LIMIT 1").bind(lectureId, userId).first<LectureNotesRow>();
}

async function lectureStudySummary(db: D1DatabaseLike, userId: string, lectureId: string): Promise<LectureStudyMaterialSummary> {
  const row = await db.prepare(`SELECT ls.study_set_id, ls.focus,
      (SELECT COUNT(*) FROM flashcards f WHERE f.study_set_id = ls.study_set_id) AS flashcard_count,
      (SELECT COUNT(*) FROM quiz_questions q WHERE q.study_set_id = ls.study_set_id) AS quiz_question_count,
      (SELECT COUNT(*) FROM flashcard_review_states rs INNER JOIN flashcards f ON f.id = rs.flashcard_id WHERE f.study_set_id = ls.study_set_id AND rs.user_id = ls.user_id AND rs.total_reviews > 0) AS reviewed_count,
      (SELECT COUNT(*) FROM quiz_attempts a WHERE a.study_set_id = ls.study_set_id AND a.user_id = ls.user_id) AS attempt_count
    FROM lecture_study_sets ls WHERE ls.lecture_id = ? AND ls.user_id = ? LIMIT 1`)
    .bind(lectureId, userId).first<{ study_set_id: string; focus: LectureStudyFocus; flashcard_count: number; quiz_question_count: number; reviewed_count: number; attempt_count: number }>();
  return row ? { studySetId: row.study_set_id, flashcardCount: Number(row.flashcard_count), quizQuestionCount: Number(row.quiz_question_count), hasReviewHistory: Number(row.reviewed_count) > 0, quizAttemptCount: Number(row.attempt_count), focus: row.focus }
    : { studySetId: null, flashcardCount: 0, quizQuestionCount: 0, hasReviewHistory: false, quizAttemptCount: 0, focus: "balanced" };
}

function keyConceptList(raw: string) {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) throw new Error();
    return parsed.filter((item): item is string => typeof item === "string").slice(0, 8);
  } catch { throw new StudyPersistenceError("Saved lecture chapters are corrupted.", 500); }
}

function chapterSummaryFromRow(row: LectureChapterRow): LectureStudyMaterialSummary {
  return row.study_set_id ? {
    studySetId: row.study_set_id, flashcardCount: Number(row.flashcard_count), quizQuestionCount: Number(row.quiz_question_count),
    hasReviewHistory: Number(row.reviewed_count) > 0, quizAttemptCount: Number(row.attempt_count), focus: row.focus || "balanced",
  } : { studySetId: null, flashcardCount: 0, quizQuestionCount: 0, hasReviewHistory: false, quizAttemptCount: 0, focus: "balanced" };
}

function chapterFromRow(row: LectureChapterRow): LectureChapter {
  return {
    id: row.id, lectureId: row.lecture_id, position: Number(row.position), title: row.title, summary: row.summary,
    startTimeSeconds: row.start_time_seconds === null ? null : Number(row.start_time_seconds), endTimeSeconds: row.end_time_seconds === null ? null : Number(row.end_time_seconds),
    startTextOffset: Number(row.start_text_offset), endTextOffset: Number(row.end_text_offset), keyConcepts: keyConceptList(row.key_concepts_json),
    studyRelevant: Boolean(row.study_relevant), studyMaterial: chapterSummaryFromRow(row), createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function getLectureChapters(db: D1DatabaseLike, userId: string, lectureId: string): Promise<LectureChapterCollection> {
  const lecture = await ownedLecture(db, userId, lectureId);
  const [version, result] = await Promise.all([
    db.prepare("SELECT source_transcript_hash, source_transcript_updated_at, provider, model FROM lecture_chapter_versions WHERE lecture_id = ? AND user_id = ? LIMIT 1").bind(lectureId, userId).first<{ source_transcript_hash: string; source_transcript_updated_at: number; provider: string; model: string | null }>(),
    db.prepare(`SELECT c.*, cs.study_set_id, cs.focus,
        COALESCE((SELECT COUNT(*) FROM flashcards f WHERE f.study_set_id = cs.study_set_id), 0) AS flashcard_count,
        COALESCE((SELECT COUNT(*) FROM quiz_questions q WHERE q.study_set_id = cs.study_set_id), 0) AS quiz_question_count,
        COALESCE((SELECT SUM(rs.total_reviews) FROM flashcard_review_states rs INNER JOIN flashcards f ON f.id = rs.flashcard_id WHERE f.study_set_id = cs.study_set_id AND rs.user_id = c.user_id), 0) AS reviewed_count,
        COALESCE((SELECT COUNT(*) FROM quiz_attempts a WHERE a.study_set_id = cs.study_set_id AND a.user_id = c.user_id), 0) AS attempt_count
      FROM lecture_chapters c LEFT JOIN chapter_study_sets cs ON cs.chapter_id = c.id AND cs.user_id = c.user_id
      WHERE c.lecture_id = ? AND c.user_id = ? ORDER BY c.position ASC`).bind(lectureId, userId).all<LectureChapterRow>(),
  ]);
  if (!version) return { ...EMPTY_CHAPTER_COLLECTION };
  const chapters = result.results.map(chapterFromRow);
  return {
    chapters, sourceTranscriptHash: version.source_transcript_hash, sourceTranscriptUpdatedAt: new Date(version.source_transcript_updated_at).toISOString(),
    stale: version.source_transcript_hash !== transcriptFingerprint((lecture.edited_transcript || lecture.raw_transcript).trim()), provider: version.provider, model: version.model,
    hasStudyMaterial: chapters.some((chapter) => Boolean(chapter.studyMaterial.studySetId)),
  };
}

async function lectureSegments(db: D1DatabaseLike, userId: string, lectureId: string) {
  return (await db.prepare("SELECT position, text, start_time_seconds, end_time_seconds, start_text_offset, end_text_offset FROM lecture_transcript_segments WHERE lecture_id = ? AND user_id = ? ORDER BY position ASC").bind(lectureId, userId).all<LectureSegmentRow>()).results;
}

function timeAtOffset(segments: LectureSegmentRow[], offset: number, end = false) {
  const segment = segments.find((item) => end ? offset === item.end_text_offset : offset === item.start_text_offset);
  return segment ? end ? Number(segment.end_time_seconds) : Number(segment.start_time_seconds) : null;
}

export async function saveDetectedLectureChapters(db: D1DatabaseLike, userId: string, lectureId: string, input: { chapters: ChapterCandidate[]; units: TranscriptUnit[]; sourceTranscriptHash: string; provider: string; model: string | null; replaceConfirmed: boolean }) {
  const lecture = await ownedLecture(db, userId, lectureId);
  const transcript = (lecture.edited_transcript || lecture.raw_transcript).trim();
  if (input.sourceTranscriptHash !== transcriptFingerprint(transcript)) throw new StudyPersistenceError("The transcript changed while chapters were being created. Try again.", 409);
  if (!input.chapters.length || input.chapters.length > 15) throw new StudyPersistenceError("Generated chapters are invalid.", 400);
  const existingStudy = await db.prepare("SELECT COUNT(*) AS count FROM chapter_study_sets WHERE lecture_id = ? AND user_id = ?").bind(lectureId, userId).first<{ count: number }>();
  if (Number(existingStudy?.count || 0) > 0 && input.replaceConfirmed !== true) throw new StudyPersistenceError("Updating chapters will remove study material linked to the current chapter boundaries. Confirm to continue.", 409);
  const segments = lecture.edited_transcript === lecture.raw_transcript ? await lectureSegments(db, userId, lectureId) : [];
  const now = Date.now();
  const statements = [
    db.prepare("DELETE FROM study_sets WHERE id IN (SELECT study_set_id FROM chapter_study_sets WHERE lecture_id = ? AND user_id = ?)").bind(lectureId, userId),
    db.prepare("DELETE FROM lecture_chapters WHERE lecture_id = ? AND user_id = ?").bind(lectureId, userId),
    db.prepare(`INSERT INTO lecture_chapter_versions (lecture_id, user_id, source_transcript_hash, source_transcript_updated_at, provider, model, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (lecture_id) DO UPDATE SET source_transcript_hash = excluded.source_transcript_hash, source_transcript_updated_at = excluded.source_transcript_updated_at, provider = excluded.provider, model = excluded.model, updated_at = excluded.updated_at`)
      .bind(lectureId, userId, input.sourceTranscriptHash, lecture.updated_at, input.provider.slice(0, 40), input.model?.slice(0, 120) || null, now, now),
  ];
  input.chapters.forEach((chapter, position) => {
    const startUnit = input.units[chapter.startUnit];
    const endUnit = input.units[chapter.endUnit];
    if (!startUnit || !endUnit || endUnit.endOffset <= startUnit.startOffset) throw new StudyPersistenceError("Generated chapter boundaries are invalid.", 400);
    const startTime = segments.length ? timeAtOffset(segments, startUnit.startOffset) : null;
    const endTime = segments.length ? timeAtOffset(segments, endUnit.endOffset, true) : null;
    statements.push(db.prepare("INSERT INTO lecture_chapters (id, lecture_id, user_id, position, title, summary, start_time_seconds, end_time_seconds, start_text_offset, end_text_offset, key_concepts_json, study_relevant, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), lectureId, userId, position, chapter.title.slice(0, 100), chapter.summary.slice(0, 700), startTime, endTime, startUnit.startOffset, endUnit.endOffset, JSON.stringify(chapter.keyConcepts.slice(0, 8)), chapter.studyRelevant ? 1 : 0, now, now));
  });
  await db.batch(statements);
  return getLectureChapters(db, userId, lectureId);
}

export async function renameLectureChapter(db: D1DatabaseLike, userId: string, lectureId: string, chapterId: string, rawInput: unknown) {
  const lecture = await ownedLecture(db, userId, lectureId);
  if (!ID_PATTERN.test(chapterId)) throw new StudyPersistenceError("Chapter not found.", 404);
  const input = objectValue(rawInput);
  const title = textValue(input.title, "Chapter title", 100);
  const updatedAt = Date.now();
  await db.batch([
    db.prepare("UPDATE lecture_chapters SET title = ?, updated_at = ? WHERE id = ? AND lecture_id = ? AND user_id = ?").bind(title, updatedAt, chapterId, lectureId, userId),
    db.prepare("UPDATE study_sets SET title = ?, updated_at = ? WHERE id IN (SELECT study_set_id FROM chapter_study_sets WHERE chapter_id = ? AND lecture_id = ? AND user_id = ?)").bind(`${lecture.title} — ${title}`.slice(0, 120), updatedAt, chapterId, lectureId, userId),
  ]);
  const found = await db.prepare("SELECT id FROM lecture_chapters WHERE id = ? AND lecture_id = ? AND user_id = ? LIMIT 1").bind(chapterId, lectureId, userId).first<{ id: string }>();
  if (!found) throw new StudyPersistenceError("Chapter not found.", 404);
  return { chapterId, title, updatedAt };
}

export async function getLectureChapterSource(db: D1DatabaseLike, userId: string, lectureId: string, chapterId: string) {
  const lecture = await ownedLecture(db, userId, lectureId);
  if (!ID_PATTERN.test(chapterId)) throw new StudyPersistenceError("Chapter not found.", 404);
  const row = await db.prepare(`SELECT c.id, c.title, c.start_text_offset, c.end_text_offset, c.study_relevant, v.source_transcript_hash
    FROM lecture_chapters c INNER JOIN lecture_chapter_versions v ON v.lecture_id = c.lecture_id AND v.user_id = c.user_id
    WHERE c.id = ? AND c.lecture_id = ? AND c.user_id = ? LIMIT 1`).bind(chapterId, lectureId, userId).first<{ id: string; title: string; start_text_offset: number; end_text_offset: number; study_relevant: number; source_transcript_hash: string }>();
  if (!row) throw new StudyPersistenceError("Chapter not found.", 404);
  const transcript = (lecture.edited_transcript || lecture.raw_transcript).trim();
  if (row.source_transcript_hash !== transcriptFingerprint(transcript)) throw new StudyPersistenceError("Update these chapters before studying because the transcript has changed.", 409);
  const sourceText = transcript.slice(row.start_text_offset, row.end_text_offset).trim();
  if (!sourceText) throw new StudyPersistenceError("This chapter does not contain readable transcript text.", 400);
  return { lectureId, chapterId, lectureTitle: lecture.title, chapterTitle: row.title, sourceText, studyRelevant: Boolean(row.study_relevant) };
}

export async function saveLecture(db: D1DatabaseLike, userId: string, rawInput: unknown) {
  const input = objectValue(rawInput);
  const clientSaveKey = textValue(input.clientSaveKey, "Save key", 128);
  if (!ID_PATTERN.test(clientSaveKey)) throw new StudyPersistenceError("Save key is invalid.", 400);
  const title = textValue(input.title, "Title", 100);
  const rawTranscript = textValue(input.rawTranscript, "Transcript", MAX_TRANSCRIPT_CHARS);
  const editedTranscript = textValue(input.editedTranscript ?? input.rawTranscript, "Edited transcript", MAX_TRANSCRIPT_CHARS);
  const durationSeconds = input.durationSeconds;
  if (!Number.isInteger(durationSeconds) || (durationSeconds as number) < 1 || (durationSeconds as number) > MAX_LECTURE_SECONDS) throw new StudyPersistenceError("Lecture duration is invalid.", 400);
  const segments = transcriptSegments(input.transcriptSegments, rawTranscript, durationSeconds as number);
  const existing = await db.prepare("SELECT * FROM lectures WHERE user_id = ? AND client_save_key = ? LIMIT 1").bind(userId, clientSaveKey).first<LectureRow>();
  if (existing) return { lecture: lectureFromRow(existing), duplicate: true };
  const id = crypto.randomUUID();
  const now = Date.now();
  try {
    await db.batch([
      db.prepare(`INSERT INTO lectures (id, user_id, client_save_key, title, raw_transcript, edited_transcript, duration_seconds, word_count, transcription_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'complete', ?, ?)`)
        .bind(id, userId, clientSaveKey, title, rawTranscript, editedTranscript, durationSeconds, countTranscriptWords(editedTranscript), now, now),
      ...segmentStatements(db, id, userId, segments, now),
    ]);
  } catch (error) {
    const duplicate = await db.prepare("SELECT * FROM lectures WHERE user_id = ? AND client_save_key = ? LIMIT 1").bind(userId, clientSaveKey).first<LectureRow>();
    if (duplicate) return { lecture: lectureFromRow(duplicate), duplicate: true };
    throw error;
  }
  return { lecture: lectureFromRow((await ownedLecture(db, userId, id))), duplicate: false };
}

export async function getLecture(db: D1DatabaseLike, userId: string, id: string) {
  const lecture = lectureFromRow(await ownedLecture(db, userId, id));
  const [notes, studyMaterial, chapterCollection] = await Promise.all([lectureNotesRow(db, userId, id), lectureStudySummary(db, userId, id), getLectureChapters(db, userId, id)]);
  return { ...lecture, studyNotes: notes ? notesFromRow(notes) : null, studyMaterial, chapterCollection } satisfies SavedLectureDetail;
}

export async function saveLectureNotes(db: D1DatabaseLike, userId: string, lectureId: string, rawInput: unknown) {
  await ownedLecture(db, userId, lectureId);
  const input = objectValue(rawInput);
  const depth = input.notesDepth;
  if (depth !== "concise" && depth !== "standard" && depth !== "detailed") throw new StudyPersistenceError("Notes depth is invalid.", 400);
  const subject = textValue(input.subject, "Subject", 80);
  const examType = textValue(input.examType, "Study context", 80);
  let notes: LectureNotesDocument;
  try { notes = validateLectureNotesDocument(input.notes); } catch (error) { throw new StudyPersistenceError(error instanceof Error ? error.message : "Lecture notes are invalid.", 400); }
  const provider = typeof input.provider === "string" && ["openai", "gemini", "groq", "smart-fallback"].includes(input.provider) ? input.provider : "smart-fallback";
  const model = typeof input.model === "string" && input.model.trim() ? input.model.trim().slice(0, 120) : null;
  const existing = await lectureNotesRow(db, userId, lectureId);
  const now = Date.now();
  if (existing) {
    await db.prepare("UPDATE lecture_notes SET notes_depth = ?, subject = ?, exam_type = ?, include_buddy_examples = ?, notes_json = ?, provider = ?, model = ?, updated_at = ? WHERE lecture_id = ? AND user_id = ?")
      .bind(depth, subject, examType, input.includeBuddyExamples === true ? 1 : 0, JSON.stringify(notes), provider, model, now, lectureId, userId).run();
  } else {
    await db.prepare("INSERT INTO lecture_notes (id, lecture_id, user_id, notes_depth, subject, exam_type, include_buddy_examples, notes_json, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), lectureId, userId, depth, subject, examType, input.includeBuddyExamples === true ? 1 : 0, JSON.stringify(notes), provider, model, now, now).run();
  }
  const saved = await lectureNotesRow(db, userId, lectureId);
  if (!saved) throw new StudyPersistenceError("We couldn't save these lecture notes.", 500);
  return notesFromRow(saved);
}

export async function updateLecture(db: D1DatabaseLike, userId: string, id: string, rawInput: unknown) {
  const current = await ownedLecture(db, userId, id);
  const input = objectValue(rawInput);
  const title = input.title === undefined ? current.title : textValue(input.title, "Title", 100);
  const rawTranscript = input.rawTranscript === undefined ? current.raw_transcript : textValue(input.rawTranscript, "Transcript", MAX_TRANSCRIPT_CHARS);
  const editedTranscript = input.editedTranscript === undefined ? current.edited_transcript : textValue(input.editedTranscript, "Transcript", MAX_TRANSCRIPT_CHARS);
  const durationSeconds = input.durationSeconds === undefined ? Number(current.duration_seconds) : input.durationSeconds;
  if (!Number.isInteger(durationSeconds) || (durationSeconds as number) < 1 || (durationSeconds as number) > MAX_LECTURE_SECONDS) throw new StudyPersistenceError("Lecture duration is invalid.", 400);
  const replaceSegments = input.rawTranscript !== undefined || input.durationSeconds !== undefined || input.transcriptSegments !== undefined;
  const segments = replaceSegments ? transcriptSegments(input.transcriptSegments, rawTranscript, durationSeconds as number) : [];
  const updatedAt = Date.now();
  await db.batch([
    db.prepare("UPDATE lectures SET title = ?, raw_transcript = ?, edited_transcript = ?, duration_seconds = ?, word_count = ?, updated_at = ? WHERE id = ? AND user_id = ?")
      .bind(title, rawTranscript, editedTranscript, durationSeconds, countTranscriptWords(editedTranscript), updatedAt, id, userId),
    ...(replaceSegments ? [db.prepare("DELETE FROM lecture_transcript_segments WHERE lecture_id = ? AND user_id = ?").bind(id, userId), ...segmentStatements(db, id, userId, segments, updatedAt)] : []),
    db.prepare("UPDATE study_sets SET title = ?, source_text = ?, source_word_count = ?, studied_word_count = ?, updated_at = ? WHERE id IN (SELECT study_set_id FROM lecture_study_sets WHERE lecture_id = ? AND user_id = ?)")
      .bind(title, editedTranscript, countTranscriptWords(editedTranscript), countTranscriptWords(editedTranscript), updatedAt, id, userId),
  ]);
  return lectureFromRow(await ownedLecture(db, userId, id));
}

export async function deleteLecture(db: D1DatabaseLike, userId: string, id: string) {
  await ownedLecture(db, userId, id);
  await db.batch([
    db.prepare("UPDATE study_plan_tasks SET status = 'unavailable', updated_at = ? WHERE user_id = ? AND status = 'pending' AND (lecture_id = ? OR study_set_id IN (SELECT study_set_id FROM lecture_study_sets WHERE lecture_id = ? AND user_id = ?) OR study_set_id IN (SELECT study_set_id FROM chapter_study_sets WHERE lecture_id = ? AND user_id = ?))").bind(Date.now(), userId, id, id, userId, id, userId),
    db.prepare("DELETE FROM study_sets WHERE id IN (SELECT study_set_id FROM lecture_study_sets WHERE lecture_id = ? AND user_id = ?)").bind(id, userId),
    db.prepare("DELETE FROM study_sets WHERE id IN (SELECT study_set_id FROM chapter_study_sets WHERE lecture_id = ? AND user_id = ?)").bind(id, userId),
    db.prepare("DELETE FROM lectures WHERE id = ? AND user_id = ?").bind(id, userId),
  ]);
}

export async function getDashboardLectures(db: D1DatabaseLike, userId: string, limit = 100): Promise<DashboardLecture[]> {
  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(100, limit)) : 100;
  const result = await db.prepare(`SELECT l.id, l.title, l.duration_seconds, l.word_count, l.created_at, l.updated_at,
      CASE WHEN n.lecture_id IS NULL THEN 0 ELSE 1 END AS has_ai_notes,
      COALESCE((SELECT COUNT(*) FROM flashcards f WHERE f.study_set_id = ls.study_set_id), 0) AS flashcard_count,
      COALESCE((SELECT COUNT(*) FROM quiz_questions q WHERE q.study_set_id = ls.study_set_id), 0) AS quiz_question_count,
      COALESCE((SELECT COUNT(*) FROM lecture_chapters c WHERE c.lecture_id = l.id AND c.user_id = l.user_id), 0) AS chapter_count
    FROM lectures l LEFT JOIN lecture_notes n ON n.lecture_id = l.id AND n.user_id = l.user_id
    LEFT JOIN lecture_study_sets ls ON ls.lecture_id = l.id AND ls.user_id = l.user_id
    WHERE l.user_id = ? ORDER BY l.updated_at DESC, l.id DESC LIMIT ?`)
    .bind(userId, safeLimit).all<Pick<LectureRow, "id" | "title" | "duration_seconds" | "word_count" | "created_at" | "updated_at"> & { has_ai_notes: number; flashcard_count: number; quiz_question_count: number; chapter_count: number }>();
  return result.results.map((row) => ({
    id: row.id,
    title: row.title,
    sourceType: "lecture",
    sourceFileName: null,
    durationSeconds: Number(row.duration_seconds),
    wordCount: Number(row.word_count),
    hasAiNotes: Boolean(row.has_ai_notes),
    flashcardCount: Number(row.flashcard_count),
    quizQuestionCount: Number(row.quiz_question_count),
    chapterCount: Number(row.chapter_count),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    lastStudiedAt: new Date(row.updated_at).toISOString(),
  }));
}
