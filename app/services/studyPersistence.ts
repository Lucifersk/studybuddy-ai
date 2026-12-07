import type { Flashcard, FlashcardReviewState, GenerationSettings, PdfExtractionMethod, PdfStudyMode, QuizQuestion, ReviewRating, ReviewStatus, StudySetSource } from "../types";
import type { DashboardData, ReviewFlashcard, ReviewSession, SavedQuizAttempt } from "./dashboardTypes";
import type { LectureStudyFocus } from "./lectureStudyTypes.ts";
import { createDefaultGenerationSettings, parseStoredGenerationSettings } from "../utils/generationSettings.ts";
import { calculateNextReview, DAILY_NEW_CARD_LIMIT, localDayBounds, REVIEW_SESSION_LIMIT } from "../utils/spacedRepetition.ts";
import { transcriptFingerprint } from "../utils/lectureChapters.ts";
import { mistakeFailureStatement, mistakeSuccessStatement } from "./mistakeCapture.ts";

export type D1PreparedStatementLike = {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(columnName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
};

export type D1DatabaseLike = {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
};

async function tryQualifyReferral(db: D1DatabaseLike, userId: string, now: number) {
  try {
    const { qualifyReferralAfterFirstValue } = await import("./referralPersistence.ts");
    await qualifyReferralAfterFirstValue(db, userId, now);
  } catch {
    // Saving study material must remain successful; a later authenticated referral read retries qualification.
  }
}

export type StudySourceInput = {
  title: string;
  sourceType: StudySetSource;
  sourceText: string;
  sourcePageSpans?: StudySourcePageSpan[] | null;
  sourceFileName: string | null;
  sourcePageCount: number | null;
  sourceWordCount: number;
  extractionMethod: PdfExtractionMethod | null;
  pdfStudyMode: PdfStudyMode | null;
  selectedPageStart: number | null;
  selectedPageEnd: number | null;
  studiedWordCount: number;
  lectureId?: string | null;
  sourceChapterId?: string | null;
  lectureFocus?: LectureStudyFocus;
};

export type StudySourcePageSpan = { pageNumber: number; start: number; end: number };

export type SaveStudySetInput = StudySourceInput & {
  clientSaveKey: string;
  studySetId: string | null;
  contentType: "flashcards" | "quiz";
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
  generationSettings: GenerationSettings;
};

export type SaveQuizAttemptInput = {
  studySetId: string;
  clientAttemptKey: string;
  answers: number[];
};

type StudySetRow = {
  id: string;
  user_id: string;
  title: string;
  source_type: StudySetSource;
  source_text: string;
  source_page_spans_json: string | null;
  source_file_name: string | null;
  source_page_count: number | null;
  source_word_count: number;
  extraction_method: PdfExtractionMethod | null;
  pdf_study_mode: PdfStudyMode | null;
  selected_page_start: number | null;
  selected_page_end: number | null;
  studied_word_count: number;
  generation_settings_json: string | null;
  created_at: number;
  updated_at: number;
};

type LectureStudyLinkRow = { lecture_id: string; study_set_id: string; user_id: string; focus: LectureStudyFocus; created_at: number; updated_at: number };
type ChapterStudyLinkRow = { chapter_id: string; lecture_id: string; study_set_id: string; user_id: string; focus: LectureStudyFocus; created_at: number; updated_at: number };

type QuizRow = {
  id: string;
  question: string;
  options_json: string;
  correct_index: number;
  position: number;
  created_at?: number;
};

type AttemptRow = {
  id: string;
  study_set_id: string;
  score: number;
  total_questions: number;
  percentage: number;
  completed_at: number;
};

type DashboardStudySetRow = {
  id: string;
  title: string;
  source_type: Exclude<StudySetSource, "lecture">;
  source_file_name: string | null;
  flashcard_count: number;
  quiz_question_count: number;
  latest_score: number | null;
  review_due_count: number;
  review_new_count: number;
  created_at: number;
  updated_at: number;
  last_studied_at: number;
};

type ReviewStateRow = {
  flashcard_id: string;
  user_id: string;
  status: ReviewStatus;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  last_reviewed_at: number | null;
  next_review_at: number | null;
  total_reviews: number;
  correct_reviews: number;
  incorrect_reviews: number;
  created_at: number;
  updated_at: number;
  question?: string;
  answer?: string;
  study_set_id?: string;
  study_set_title?: string;
  lecture_id?: string | null;
  chapter_id?: string | null;
  hard_count?: number;
};

type ReviewCardRow = ReviewStateRow & {
  study_set_id: string;
  study_set_title: string;
  question: string;
  answer: string;
  position: number;
};

type ReviewEventRow = {
  id: string;
  flashcard_id: string;
  rating: ReviewRating;
  previous_interval_days: number;
  new_interval_days: number;
  reviewed_at: number;
};

type DashboardAttemptRow = AttemptRow & {
  study_set_title: string;
};

export class StudyPersistenceError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = "StudyPersistenceError";
  }
}

const ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const MAX_SOURCE_CHARS = 2_000_000;

function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new StudyPersistenceError("The save request is invalid.", 400);
  }
  if ("userId" in value) {
    throw new StudyPersistenceError("User identity must come from the authenticated session.", 400);
  }
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") throw new StudyPersistenceError(`${label} is required.`, 400);
  const clean = value.trim();
  if (!clean || clean.length > max) throw new StudyPersistenceError(`${label} is invalid.`, 400);
  return clean;
}

function nullableString(value: unknown, label: string, max: number): string | null {
  if (value === null || value === undefined || value === "") return null;
  return requiredString(value, label, max);
}

function integerValue(value: unknown, label: string, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new StudyPersistenceError(`${label} is invalid.`, 400);
  }
  return value as number;
}

function nullableInteger(value: unknown, label: string, min: number, max: number): number | null {
  if (value === null || value === undefined) return null;
  return integerValue(value, label, min, max);
}

function identifier(value: unknown, label: string, nullable = false): string | null {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    throw new StudyPersistenceError(`${label} is invalid.`, 400);
  }
  return value;
}

function parseFlashcards(value: unknown): Flashcard[] {
  if (!Array.isArray(value) || value.length < 4 || value.length > 100) {
    throw new StudyPersistenceError("Save between 4 and 100 flashcards.", 400);
  }
  return value.map((item) => {
    const row = objectValue(item);
    return {
      question: requiredString(row.question, "Flashcard question", 4_000),
      answer: requiredString(row.answer, "Flashcard answer", 8_000),
    };
  });
}

function parseQuiz(value: unknown): QuizQuestion[] {
  if (!Array.isArray(value) || value.length < 4 || value.length > 100) {
    throw new StudyPersistenceError("Save between 4 and 100 quiz questions.", 400);
  }
  return value.map((item) => {
    const row = objectValue(item);
    if (!Array.isArray(row.options) || row.options.length !== 4) {
      throw new StudyPersistenceError("Every quiz question must have exactly 4 options.", 400);
    }
    return {
      question: requiredString(row.question, "Quiz question", 4_000),
      options: row.options.map((option) => requiredString(option, "Quiz option", 2_000)),
      correctIndex: integerValue(row.correctIndex, "Correct answer", 0, 3),
    };
  });
}

export function parseSaveStudySetInput(value: unknown): SaveStudySetInput {
  const row = objectValue(value);
  const sourceType = row.sourceType;
  if (sourceType !== "manual" && sourceType !== "pdf" && sourceType !== "lecture") {
    throw new StudyPersistenceError("Source type is invalid.", 400);
  }
  const contentType = row.contentType;
  if (contentType !== "flashcards" && contentType !== "quiz") {
    throw new StudyPersistenceError("Study content type is invalid.", 400);
  }
  const pdfStudyMode = row.pdfStudyMode;
  if (pdfStudyMode !== null && pdfStudyMode !== undefined && pdfStudyMode !== "complete" && pdfStudyMode !== "selected" && pdfStudyMode !== "first-2000") {
    throw new StudyPersistenceError("PDF study mode is invalid.", 400);
  }

  const generationSettings = row.generationSettings === undefined
    ? createDefaultGenerationSettings()
    : parseStoredGenerationSettings(row.generationSettings);
  if (!generationSettings) throw new StudyPersistenceError("Generation settings are invalid.", 400);
  const extractionMethod = row.extractionMethod;
  if (extractionMethod !== null && extractionMethod !== undefined && extractionMethod !== "digital" && extractionMethod !== "ocr" && extractionMethod !== "hybrid") {
    throw new StudyPersistenceError("PDF extraction method is invalid.", 400);
  }

  const parsed: SaveStudySetInput = {
    clientSaveKey: identifier(row.clientSaveKey, "Save key")!,
    studySetId: identifier(row.studySetId, "Study set", true),
    title: requiredString(row.title, "Title", 120),
    sourceType,
    sourceText: requiredString(row.sourceText, "Source text", MAX_SOURCE_CHARS),
    sourcePageSpans: parseSourcePageSpans(row.sourcePageSpans, String(row.sourceText).length, sourceType, Number(row.sourcePageCount) || null),
    sourceFileName: nullableString(row.sourceFileName, "Source filename", 255),
    sourcePageCount: nullableInteger(row.sourcePageCount, "Source page count", 1, 100),
    sourceWordCount: integerValue(row.sourceWordCount, "Source word count", 1, 500_000),
    extractionMethod: extractionMethod ?? null,
    pdfStudyMode: pdfStudyMode ?? null,
    selectedPageStart: nullableInteger(row.selectedPageStart, "Selected page start", 1, 100),
    selectedPageEnd: nullableInteger(row.selectedPageEnd, "Selected page end", 1, 100),
    studiedWordCount: integerValue(row.studiedWordCount, "Studied word count", 1, 500_000),
    contentType,
    flashcards: contentType === "flashcards" ? parseFlashcards(row.flashcards) : [],
    quiz: contentType === "quiz" ? parseQuiz(row.quiz) : [],
    generationSettings,
    lectureId: identifier(row.lectureId, "Lecture", true),
    sourceChapterId: identifier(row.sourceChapterId, "Lecture chapter", true),
    lectureFocus: row.lectureFocus === "key-concepts" || row.lectureFocus === "exam-focus" || row.lectureFocus === "definitions" || row.lectureFocus === "difficult-concepts" ? row.lectureFocus : "balanced",
  };

  if ((sourceType === "manual" || sourceType === "lecture") && (parsed.sourceFileName || parsed.sourcePageCount || parsed.pdfStudyMode || parsed.selectedPageStart || parsed.selectedPageEnd || parsed.extractionMethod)) {
    throw new StudyPersistenceError("This source cannot include PDF metadata.", 400);
  }
  if (sourceType === "pdf" && (!parsed.sourceFileName || !parsed.sourcePageCount || !parsed.pdfStudyMode || !parsed.extractionMethod)) {
    throw new StudyPersistenceError("PDF metadata is incomplete.", 400);
  }
  if (parsed.pdfStudyMode === "selected") {
    if (!parsed.selectedPageStart || !parsed.selectedPageEnd || parsed.selectedPageEnd < parsed.selectedPageStart || parsed.selectedPageEnd > (parsed.sourcePageCount ?? 0)) {
      throw new StudyPersistenceError("Selected PDF page range is invalid.", 400);
    }
  } else if (parsed.selectedPageStart || parsed.selectedPageEnd) {
    throw new StudyPersistenceError("Page range is only valid for selected-page PDF study.", 400);
  }
  if (sourceType === "lecture" && !parsed.lectureId) throw new StudyPersistenceError("Lecture source is incomplete.", 400);
  if (sourceType !== "lecture" && parsed.lectureId) throw new StudyPersistenceError("Lecture metadata is invalid for this source.", 400);
  if (sourceType !== "lecture" && parsed.sourceChapterId) throw new StudyPersistenceError("Lecture chapter metadata is invalid for this source.", 400);
  return parsed;
}

function parseSourcePageSpans(value: unknown, sourceLength: number, sourceType: StudySetSource, pageCount: number | null): StudySourcePageSpan[] | null {
  if (value === null || value === undefined) return null;
  if (sourceType !== "pdf" || !Array.isArray(value) || value.length > 100) throw new StudyPersistenceError("PDF source page map is invalid.", 400);
  let previousEnd = 0;
  let previousPage = 0;
  const spans = value.map((candidate): StudySourcePageSpan => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) throw new StudyPersistenceError("PDF source page map is invalid.", 400);
    const row = candidate as Record<string, unknown>;
    const pageNumber = integerValue(row.pageNumber, "PDF page number", 1, pageCount || 100);
    const start = integerValue(row.start, "PDF page start", 0, sourceLength);
    const end = integerValue(row.end, "PDF page end", 1, sourceLength);
    if (start < previousEnd || end <= start || pageNumber <= previousPage) throw new StudyPersistenceError("PDF source page map is invalid.", 400);
    previousEnd = end;
    previousPage = pageNumber;
    return { pageNumber, start, end };
  });
  return spans;
}

function parseStoredSourcePageSpans(value: string | null, sourceLength: number): StudySourcePageSpan[] | null {
  if (!value) return null;
  try {
    return parseSourcePageSpans(JSON.parse(value), sourceLength, "pdf", 100);
  } catch {
    return null;
  }
}

export function parseQuizAttemptInput(value: unknown): SaveQuizAttemptInput {
  const row = objectValue(value);
  if (!Array.isArray(row.answers) || row.answers.length < 4 || row.answers.length > 100) {
    throw new StudyPersistenceError("Quiz answers are invalid.", 400);
  }
  return {
    studySetId: identifier(row.studySetId, "Study set")!,
    clientAttemptKey: identifier(row.clientAttemptKey, "Attempt key")!,
    answers: row.answers.map((answer) => integerValue(answer, "Selected answer", 0, 3)),
  };
}

async function ownedStudySet(db: D1DatabaseLike, userId: string, id: string): Promise<StudySetRow> {
  const row = await db.prepare("SELECT * FROM study_sets WHERE id = ? AND user_id = ? LIMIT 1").bind(id, userId).first<StudySetRow>();
  if (!row) throw new StudyPersistenceError("Study set not found.", 404);
  return row;
}

async function studySetBySaveKey(db: D1DatabaseLike, userId: string, key: string): Promise<{ id: string; updated_at: number } | null> {
  return db.prepare("SELECT id, updated_at FROM study_sets WHERE user_id = ? AND client_save_key = ? LIMIT 1").bind(userId, key).first<{ id: string; updated_at: number }>();
}

async function linkedLectureStudySet(db: D1DatabaseLike, userId: string, lectureId: string) {
  return db.prepare("SELECT lecture_id, study_set_id, user_id, focus, created_at, updated_at FROM lecture_study_sets WHERE lecture_id = ? AND user_id = ? LIMIT 1").bind(lectureId, userId).first<LectureStudyLinkRow>();
}

async function linkedChapterStudySet(db: D1DatabaseLike, userId: string, chapterId: string) {
  return db.prepare("SELECT chapter_id, lecture_id, study_set_id, user_id, focus, created_at, updated_at FROM chapter_study_sets WHERE chapter_id = ? AND user_id = ? LIMIT 1").bind(chapterId, userId).first<ChapterStudyLinkRow>();
}

function sourceValues(input: SaveStudySetInput): unknown[] {
  return [
    input.title,
    input.sourceType,
    input.sourceText,
    input.sourcePageSpans ? JSON.stringify(input.sourcePageSpans) : null,
    input.sourceFileName,
    input.sourcePageCount,
    input.sourceWordCount,
    input.extractionMethod,
    input.pdfStudyMode,
    input.selectedPageStart,
    input.selectedPageEnd,
    input.studiedWordCount,
    JSON.stringify(input.generationSettings),
  ];
}

function contentStatements(db: D1DatabaseLike, input: SaveStudySetInput, studySetId: string, userId: string, now: number, replace: boolean): D1PreparedStatementLike[] {
  const statements: D1PreparedStatementLike[] = [];
  if (input.contentType === "flashcards") {
    if (replace) statements.push(db.prepare("DELETE FROM flashcards WHERE study_set_id = ?").bind(studySetId));
    input.flashcards.forEach((card, position) => {
      const flashcardId = crypto.randomUUID();
      statements.push(db.prepare("INSERT INTO flashcards (id, study_set_id, question, answer, position, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(flashcardId, studySetId, card.question, card.answer, position, now));
      statements.push(db.prepare("INSERT INTO flashcard_review_states (flashcard_id, user_id, status, ease_factor, interval_days, repetitions, last_reviewed_at, next_review_at, total_reviews, correct_reviews, incorrect_reviews, created_at, updated_at) VALUES (?, ?, 'new', 2.5, 0, 0, NULL, NULL, 0, 0, 0, ?, ?)")
        .bind(flashcardId, userId, now, now));
    });
  } else {
    if (replace) statements.push(db.prepare("DELETE FROM quiz_questions WHERE study_set_id = ?").bind(studySetId));
    input.quiz.forEach((question, position) => {
      statements.push(db.prepare("INSERT INTO quiz_questions (id, study_set_id, question, options_json, correct_index, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), studySetId, question.question, JSON.stringify(question.options), question.correctIndex, position, now));
    });
  }
  return statements;
}

export async function saveStudySet(db: D1DatabaseLike, userId: string, rawInput: unknown) {
  const input = parseSaveStudySetInput(rawInput);
  let studySetId = input.studySetId;
  let lectureLink: LectureStudyLinkRow | null = null;
  let chapterLink: ChapterStudyLinkRow | null = null;
  if (input.sourceType === "lecture" && input.lectureId) {
    const lecture = await db.prepare("SELECT id FROM lectures WHERE id = ? AND user_id = ? LIMIT 1").bind(input.lectureId, userId).first<{ id: string }>();
    if (!lecture) throw new StudyPersistenceError("Lecture not found.", 404);
    if (input.sourceChapterId) {
      const chapter = await db.prepare("SELECT id FROM lecture_chapters WHERE id = ? AND lecture_id = ? AND user_id = ? LIMIT 1").bind(input.sourceChapterId, input.lectureId, userId).first<{ id: string }>();
      if (!chapter) throw new StudyPersistenceError("Chapter not found.", 404);
      chapterLink = await linkedChapterStudySet(db, userId, input.sourceChapterId);
      if (chapterLink && studySetId && chapterLink.study_set_id !== studySetId) throw new StudyPersistenceError("Chapter study set does not match.", 409);
      if (chapterLink) studySetId = chapterLink.study_set_id;
    } else {
      lectureLink = await linkedLectureStudySet(db, userId, input.lectureId);
      if (lectureLink && studySetId && lectureLink.study_set_id !== studySetId) throw new StudyPersistenceError("Lecture study set does not match.", 409);
      if (lectureLink) studySetId = lectureLink.study_set_id;
    }
  }
  if (studySetId) {
    await ownedStudySet(db, userId, studySetId);
  } else {
    const existing = await studySetBySaveKey(db, userId, input.clientSaveKey);
    if (existing) return { studySetId: existing.id, savedAt: existing.updated_at, duplicate: true };
  }

  const now = Date.now();
  if (studySetId) {
    const statements = [
      db.prepare("UPDATE study_sets SET title = ?, source_type = ?, source_text = ?, source_page_spans_json = ?, source_file_name = ?, source_page_count = ?, source_word_count = ?, extraction_method = ?, pdf_study_mode = ?, selected_page_start = ?, selected_page_end = ?, studied_word_count = ?, generation_settings_json = ?, updated_at = ? WHERE id = ? AND user_id = ?")
        .bind(...sourceValues(input), now, studySetId, userId),
      ...contentStatements(db, input, studySetId, userId, now, true),
    ];
    if (input.sourceType === "lecture" && input.lectureId && input.sourceChapterId) statements.push(db.prepare("UPDATE chapter_study_sets SET focus = ?, updated_at = ? WHERE chapter_id = ? AND study_set_id = ? AND user_id = ?").bind(input.lectureFocus || "balanced", now, input.sourceChapterId, studySetId, userId));
    else if (input.sourceType === "lecture" && input.lectureId) statements.push(db.prepare("UPDATE lecture_study_sets SET focus = ?, updated_at = ? WHERE lecture_id = ? AND study_set_id = ? AND user_id = ?").bind(input.lectureFocus || "balanced", now, input.lectureId, studySetId, userId));
    await db.batch(statements);
    await tryQualifyReferral(db, userId, now);
    return { studySetId, savedAt: now, duplicate: false };
  }

  studySetId = crypto.randomUUID();
  const insert = db.prepare("INSERT INTO study_sets (id, user_id, client_save_key, title, source_type, source_text, source_page_spans_json, source_file_name, source_page_count, source_word_count, extraction_method, pdf_study_mode, selected_page_start, selected_page_end, studied_word_count, generation_settings_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(studySetId, userId, input.clientSaveKey, ...sourceValues(input), now, now);
  const link = input.sourceType === "lecture" && input.lectureId && input.sourceChapterId
    ? db.prepare("INSERT INTO chapter_study_sets (chapter_id, study_set_id, lecture_id, user_id, focus, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(input.sourceChapterId, studySetId, input.lectureId, userId, input.lectureFocus || "balanced", now, now)
    : input.sourceType === "lecture" && input.lectureId
      ? db.prepare("INSERT INTO lecture_study_sets (lecture_id, study_set_id, user_id, focus, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(input.lectureId, studySetId, userId, input.lectureFocus || "balanced", now, now)
      : null;
  try {
    await db.batch([insert, ...contentStatements(db, input, studySetId, userId, now, false), ...(link ? [link] : [])]);
    await tryQualifyReferral(db, userId, now);
    return { studySetId, savedAt: now, duplicate: false };
  } catch (error) {
    const existing = await studySetBySaveKey(db, userId, input.clientSaveKey);
    if (existing) return { studySetId: existing.id, savedAt: now, duplicate: true };
    throw error;
  }
}

export async function saveLectureStudyContent(db: D1DatabaseLike, userId: string, lectureId: string, rawInput: unknown) {
  if (!ID_PATTERN.test(lectureId)) throw new StudyPersistenceError("Lecture not found.", 404);
  const lecture = await db.prepare("SELECT id, title, edited_transcript, raw_transcript, word_count FROM lectures WHERE id = ? AND user_id = ? LIMIT 1").bind(lectureId, userId).first<{ id: string; title: string; edited_transcript: string; raw_transcript: string; word_count: number }>();
  if (!lecture) throw new StudyPersistenceError("Lecture not found.", 404);
  const input = objectValue(rawInput);
  const contentType = input.contentType;
  if (contentType !== "flashcards" && contentType !== "quiz") throw new StudyPersistenceError("Study content type is invalid.", 400);
  const focus = input.focus === "key-concepts" || input.focus === "exam-focus" || input.focus === "definitions" || input.focus === "difficult-concepts" ? input.focus : "balanced";
  const link = await linkedLectureStudySet(db, userId, lectureId);
  if (link) {
    const counts = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM flashcards WHERE study_set_id = ?) AS flashcard_count,
      (SELECT COALESCE(SUM(rs.total_reviews), 0) FROM flashcard_review_states rs INNER JOIN flashcards f ON f.id = rs.flashcard_id WHERE f.study_set_id = ? AND rs.user_id = ?) AS reviewed_count,
      (SELECT COUNT(*) FROM quiz_questions WHERE study_set_id = ?) AS quiz_count,
      (SELECT COUNT(*) FROM quiz_attempts WHERE study_set_id = ? AND user_id = ?) AS attempt_count`)
      .bind(link.study_set_id, link.study_set_id, userId, link.study_set_id, link.study_set_id, userId).first<{ flashcard_count: number; reviewed_count: number; quiz_count: number; attempt_count: number }>();
    const replacing = contentType === "flashcards" ? Number(counts?.flashcard_count || 0) > 0 : Number(counts?.quiz_count || 0) > 0;
    if (replacing && input.replaceConfirmed !== true) {
      const history = contentType === "flashcards" && Number(counts?.reviewed_count || 0) > 0 ? " Review progress will reset." : contentType === "quiz" && Number(counts?.attempt_count || 0) > 0 ? " Existing quiz history may be reset." : "";
      throw new StudyPersistenceError(`Confirm before replacing existing lecture ${contentType}.${history}`, 409);
    }
    if (contentType === "quiz" && Number(counts?.attempt_count || 0) > 0 && input.replaceConfirmed === true) {
      await db.prepare("DELETE FROM quiz_attempts WHERE study_set_id = ? AND user_id = ?").bind(link.study_set_id, userId).run();
    }
  }
  const transcript = (lecture.edited_transcript || lecture.raw_transcript).trim();
  const saved = await saveStudySet(db, userId, {
    clientSaveKey: typeof input.clientSaveKey === "string" ? input.clientSaveKey : crypto.randomUUID(),
    studySetId: link?.study_set_id || null, title: lecture.title, sourceType: "lecture", sourceText: transcript,
    sourceFileName: null, sourcePageCount: null, sourceWordCount: Number(lecture.word_count), extractionMethod: null,
    pdfStudyMode: null, selectedPageStart: null, selectedPageEnd: null, studiedWordCount: transcript.split(/\s+/).filter(Boolean).length,
    lectureId, lectureFocus: focus, contentType, flashcards: contentType === "flashcards" ? input.flashcards : [], quiz: contentType === "quiz" ? input.quiz : [], generationSettings: input.generationSettings,
  });
  return { ...saved, studySet: await getStudySet(db, userId, saved.studySetId) };
}

export async function saveLectureChapterStudyContent(db: D1DatabaseLike, userId: string, lectureId: string, chapterId: string, rawInput: unknown) {
  if (!ID_PATTERN.test(lectureId) || !ID_PATTERN.test(chapterId)) throw new StudyPersistenceError("Chapter not found.", 404);
  const source = await db.prepare(`SELECT l.title AS lecture_title, l.edited_transcript, l.raw_transcript, c.title AS chapter_title, c.start_text_offset, c.end_text_offset, v.source_transcript_hash
    FROM lecture_chapters c INNER JOIN lectures l ON l.id = c.lecture_id AND l.user_id = c.user_id
    INNER JOIN lecture_chapter_versions v ON v.lecture_id = c.lecture_id AND v.user_id = c.user_id
    WHERE c.id = ? AND c.lecture_id = ? AND c.user_id = ? LIMIT 1`).bind(chapterId, lectureId, userId).first<{ lecture_title: string; edited_transcript: string; raw_transcript: string; chapter_title: string; start_text_offset: number; end_text_offset: number; source_transcript_hash: string }>();
  if (!source) throw new StudyPersistenceError("Chapter not found.", 404);
  const transcript = (source.edited_transcript || source.raw_transcript).trim();
  if (source.source_transcript_hash !== transcriptFingerprint(transcript)) throw new StudyPersistenceError("Update these chapters before saving study material because the transcript changed.", 409);
  const chapterText = transcript.slice(source.start_text_offset, source.end_text_offset).trim();
  if (!chapterText) throw new StudyPersistenceError("This chapter does not contain readable transcript text.", 400);
  const input = objectValue(rawInput);
  const contentType = input.contentType;
  if (contentType !== "flashcards" && contentType !== "quiz") throw new StudyPersistenceError("Study content type is invalid.", 400);
  const focus = input.focus === "key-concepts" || input.focus === "exam-focus" || input.focus === "definitions" || input.focus === "difficult-concepts" ? input.focus : "balanced";
  const link = await linkedChapterStudySet(db, userId, chapterId);
  if (link) {
    const counts = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM flashcards WHERE study_set_id = ?) AS flashcard_count,
      (SELECT COALESCE(SUM(rs.total_reviews), 0) FROM flashcard_review_states rs INNER JOIN flashcards f ON f.id = rs.flashcard_id WHERE f.study_set_id = ? AND rs.user_id = ?) AS reviewed_count,
      (SELECT COUNT(*) FROM quiz_questions WHERE study_set_id = ?) AS quiz_count,
      (SELECT COUNT(*) FROM quiz_attempts WHERE study_set_id = ? AND user_id = ?) AS attempt_count`)
      .bind(link.study_set_id, link.study_set_id, userId, link.study_set_id, link.study_set_id, userId).first<{ flashcard_count: number; reviewed_count: number; quiz_count: number; attempt_count: number }>();
    const replacing = contentType === "flashcards" ? Number(counts?.flashcard_count || 0) > 0 : Number(counts?.quiz_count || 0) > 0;
    if (replacing && input.replaceConfirmed !== true) {
      const history = contentType === "flashcards" && Number(counts?.reviewed_count || 0) > 0 ? " Review progress will reset." : contentType === "quiz" && Number(counts?.attempt_count || 0) > 0 ? " Existing quiz history may be reset." : "";
      throw new StudyPersistenceError(`Confirm before replacing existing chapter ${contentType}.${history}`, 409);
    }
    if (contentType === "quiz" && Number(counts?.attempt_count || 0) > 0 && input.replaceConfirmed === true) await db.prepare("DELETE FROM quiz_attempts WHERE study_set_id = ? AND user_id = ?").bind(link.study_set_id, userId).run();
  }
  const wordCount = chapterText.split(/\s+/).filter(Boolean).length;
  const saved = await saveStudySet(db, userId, {
    clientSaveKey: typeof input.clientSaveKey === "string" ? input.clientSaveKey : crypto.randomUUID(), studySetId: link?.study_set_id || null,
    title: `${source.lecture_title} — ${source.chapter_title}`.slice(0, 120), sourceType: "lecture", sourceText: chapterText,
    sourceFileName: null, sourcePageCount: null, sourceWordCount: wordCount, extractionMethod: null, pdfStudyMode: null, selectedPageStart: null, selectedPageEnd: null,
    studiedWordCount: wordCount, lectureId, sourceChapterId: chapterId, lectureFocus: focus, contentType,
    flashcards: contentType === "flashcards" ? input.flashcards : [], quiz: contentType === "quiz" ? input.quiz : [], generationSettings: input.generationSettings,
  });
  return { ...saved, studySet: await getStudySet(db, userId, saved.studySetId) };
}

function parseOptions(raw: string): string[] {
  try {
    const options = JSON.parse(raw) as unknown;
    if (!Array.isArray(options) || options.length !== 4 || options.some((option) => typeof option !== "string")) throw new Error();
    return options;
  } catch {
    throw new StudyPersistenceError("Saved quiz data is invalid.", 500);
  }
}

function parseGenerationSettingsJson(raw: string | null): GenerationSettings | null {
  if (!raw) return null;
  try {
    return parseStoredGenerationSettings(JSON.parse(raw));
  } catch {
    return null;
  }
}

function reviewAvailability(dueCount: number, newCount: number) {
  const scheduledInSession = Math.min(dueCount, REVIEW_SESSION_LIMIT);
  const newAvailableCount = Math.min(newCount, DAILY_NEW_CARD_LIMIT, Math.max(0, REVIEW_SESSION_LIMIT - scheduledInSession));
  return {
    dueCount,
    newCount,
    newAvailableCount,
    sessionCardCount: scheduledInSession + newAvailableCount,
    remainingDueCount: Math.max(0, dueCount - scheduledInSession),
  };
}

export async function getStudySet(db: D1DatabaseLike, userId: string, id: string) {
  if (!ID_PATTERN.test(id)) throw new StudyPersistenceError("Study set not found.", 404);
  const studySet = await ownedStudySet(db, userId, id);
  const now = Date.now();
  const [cardsResult, quizResult, latestAttempt, reviewCounts, lectureLink, chapterLink, attemptCount] = await Promise.all([
    db.prepare("SELECT id, question, answer, position, created_at FROM flashcards WHERE study_set_id = ? ORDER BY position ASC").bind(id).all<Record<string, unknown>>(),
    db.prepare("SELECT id, question, options_json, correct_index, position, created_at FROM quiz_questions WHERE study_set_id = ? ORDER BY position ASC").bind(id).all<QuizRow>(),
    db.prepare("SELECT id, study_set_id, score, total_questions, percentage, completed_at FROM quiz_attempts WHERE study_set_id = ? AND user_id = ? ORDER BY completed_at DESC, id DESC LIMIT 1").bind(id, userId).first<AttemptRow>(),
    db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN rs.next_review_at IS NOT NULL AND rs.next_review_at <= ? THEN 1 ELSE 0 END), 0) AS due_count,
        COALESCE(SUM(CASE WHEN rs.status = 'new' THEN 1 ELSE 0 END), 0) AS new_count,
        COALESCE(SUM(rs.total_reviews), 0) AS total_reviewed
      FROM flashcard_review_states rs
      INNER JOIN flashcards f ON f.id = rs.flashcard_id
      INNER JOIN study_sets s ON s.id = f.study_set_id
      WHERE f.study_set_id = ? AND rs.user_id = ? AND s.user_id = ?
    `).bind(now, id, userId, userId).first<{ due_count: number; new_count: number; total_reviewed: number }>(),
    db.prepare("SELECT lecture_id, focus FROM lecture_study_sets WHERE study_set_id = ? AND user_id = ? LIMIT 1").bind(id, userId).first<{ lecture_id: string; focus: LectureStudyFocus }>(),
    db.prepare("SELECT lecture_id, chapter_id, focus FROM chapter_study_sets WHERE study_set_id = ? AND user_id = ? LIMIT 1").bind(id, userId).first<{ lecture_id: string; chapter_id: string; focus: LectureStudyFocus }>(),
    db.prepare("SELECT COUNT(*) AS count FROM quiz_attempts WHERE study_set_id = ? AND user_id = ?").bind(id, userId).first<{ count: number }>(),
  ]);
  const availability = reviewAvailability(Number(reviewCounts?.due_count ?? 0), Number(reviewCounts?.new_count ?? 0));
  return {
    studySet: {
      id: studySet.id,
      title: studySet.title,
      sourceType: studySet.source_type,
      sourceText: studySet.source_text,
      sourcePageSpans: parseStoredSourcePageSpans(studySet.source_page_spans_json, studySet.source_text.length),
      sourceFileName: studySet.source_file_name,
      sourcePageCount: studySet.source_page_count,
      sourceWordCount: studySet.source_word_count,
      extractionMethod: studySet.extraction_method,
      pdfStudyMode: studySet.pdf_study_mode,
      selectedPageStart: studySet.selected_page_start,
      selectedPageEnd: studySet.selected_page_end,
      studiedWordCount: studySet.studied_word_count,
      generationSettings: parseGenerationSettingsJson(studySet.generation_settings_json),
      lectureId: lectureLink?.lecture_id || chapterLink?.lecture_id || null,
      sourceChapterId: chapterLink?.chapter_id || null,
      createdAt: new Date(studySet.created_at).toISOString(),
      updatedAt: new Date(studySet.updated_at).toISOString(),
    },
    flashcards: cardsResult.results,
    quiz: quizResult.results.map((question) => ({
      id: question.id,
      question: question.question,
      options: parseOptions(question.options_json),
      correctIndex: integerValue(question.correct_index, "Saved correct answer", 0, 3),
      position: question.position,
    })),
    latestAttempt: latestAttempt ? {
      id: latestAttempt.id,
      studySetId: id,
      studySetTitle: studySet.title,
      score: latestAttempt.score,
      totalQuestions: latestAttempt.total_questions,
      percentage: latestAttempt.percentage,
      completedAt: new Date(latestAttempt.completed_at).toISOString(),
    } : null,
    review: {
      dueCount: availability.dueCount,
      newCount: availability.newCount,
      readyCount: availability.sessionCardCount,
      totalReviewed: Number(reviewCounts?.total_reviewed ?? 0),
    },
    quizAttemptCount: Number(attemptCount?.count ?? 0),
  };
}

export async function getDashboardSummary(db: D1DatabaseLike, userId: string, studySetLimit = 6, attemptLimit = 5, timezoneOffsetMinutes = 0, now = Date.now()): Promise<DashboardData> {
  const safeStudySetLimit = integerValue(studySetLimit, "Study set limit", 1, 100);
  const safeAttemptLimit = integerValue(attemptLimit, "Attempt limit", 1, 10);
  const safeTimezoneOffset = Number.isFinite(timezoneOffsetMinutes) ? Math.max(-840, Math.min(840, Math.trunc(timezoneOffsetMinutes))) : 0;
  const day = localDayBounds(now, safeTimezoneOffset);
  const [sets, attempts, progress, reviewCounts] = await Promise.all([
    db.prepare(`
      SELECT
        s.id,
        s.title,
        s.source_type,
        s.source_file_name,
        s.created_at,
        s.updated_at,
        (SELECT COUNT(*) FROM flashcards f WHERE f.study_set_id = s.id) AS flashcard_count,
        (SELECT COUNT(*) FROM quiz_questions q WHERE q.study_set_id = s.id) AS quiz_question_count,
        (SELECT COUNT(*) FROM flashcard_review_states rs INNER JOIN flashcards rf ON rf.id = rs.flashcard_id WHERE rf.study_set_id = s.id AND rs.user_id = s.user_id AND rs.next_review_at IS NOT NULL AND rs.next_review_at <= ?) AS review_due_count,
        (SELECT COUNT(*) FROM flashcard_review_states rs INNER JOIN flashcards rf ON rf.id = rs.flashcard_id WHERE rf.study_set_id = s.id AND rs.user_id = s.user_id AND rs.status = 'new') AS review_new_count,
        latest.percentage AS latest_score,
        COALESCE(latest.completed_at, s.updated_at) AS last_studied_at
      FROM study_sets s
      LEFT JOIN quiz_attempts latest ON latest.id = (
        SELECT a.id FROM quiz_attempts a
        WHERE a.study_set_id = s.id AND a.user_id = s.user_id
        ORDER BY a.completed_at DESC, a.id DESC
        LIMIT 1
      )
      WHERE s.user_id = ? AND s.source_type != 'lecture'
      ORDER BY s.updated_at DESC, s.id DESC
      LIMIT ?
    `).bind(now, userId, safeStudySetLimit).all<DashboardStudySetRow>(),
    db.prepare(`
      SELECT
        a.id,
        a.study_set_id,
        s.title AS study_set_title,
        a.score,
        a.total_questions,
        a.percentage,
        a.completed_at
      FROM quiz_attempts a
      INNER JOIN study_sets s ON s.id = a.study_set_id
      WHERE a.user_id = ? AND s.user_id = ?
      ORDER BY a.completed_at DESC, a.id DESC
      LIMIT ?
    `).bind(userId, userId, safeAttemptLimit).all<DashboardAttemptRow>(),
    db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM study_sets s WHERE s.user_id = ? AND s.source_type != 'lecture') AS total_study_sets,
        (SELECT COUNT(*) FROM quiz_attempts a WHERE a.user_id = ?) AS total_attempts,
        (SELECT ROUND(AVG(a.percentage)) FROM quiz_attempts a WHERE a.user_id = ?) AS average_score
    `).bind(userId, userId, userId).first<{ total_study_sets: number; total_attempts: number; average_score: number | null }>(),
    db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM flashcard_review_states rs WHERE rs.user_id = ? AND rs.next_review_at IS NOT NULL AND rs.next_review_at <= ?) AS due_count,
        (SELECT COUNT(*) FROM flashcard_review_states rs WHERE rs.user_id = ? AND rs.status = 'new') AS new_count,
        (SELECT COUNT(*) FROM flashcard_review_events re WHERE re.user_id = ? AND re.reviewed_at >= ? AND re.reviewed_at < ?) AS reviewed_today
    `).bind(userId, now, userId, userId, day.start, day.end).first<{ due_count: number; new_count: number; reviewed_today: number }>(),
  ]);
  const review = reviewAvailability(Number(reviewCounts?.due_count ?? 0), Number(reviewCounts?.new_count ?? 0));

  return {
    studySets: sets.results.map((set) => ({
      id: set.id,
      title: set.title,
      sourceType: set.source_type,
      sourceFileName: set.source_file_name,
      flashcardCount: Number(set.flashcard_count),
      quizQuestionCount: Number(set.quiz_question_count),
      latestScore: set.latest_score === null ? null : Number(set.latest_score),
      reviewDueCount: Number(set.review_due_count),
      reviewNewCount: Number(set.review_new_count),
      createdAt: new Date(set.created_at).toISOString(),
      updatedAt: new Date(set.updated_at).toISOString(),
      lastStudiedAt: new Date(set.last_studied_at).toISOString(),
    })),
    lectures: [],
    recentAttempts: attempts.results.map((attempt) => ({
      id: attempt.id,
      studySetId: attempt.study_set_id,
      studySetTitle: attempt.study_set_title,
      score: attempt.score,
      totalQuestions: attempt.total_questions,
      percentage: attempt.percentage,
      completedAt: new Date(attempt.completed_at).toISOString(),
    })),
    progress: {
      totalStudySets: Number(progress?.total_study_sets ?? 0),
      totalLectures: 0,
      totalAttempts: Number(progress?.total_attempts ?? 0),
      averageScore: progress?.average_score === null || progress?.average_score === undefined ? null : Number(progress.average_score),
    },
    review: {
      ...review,
      reviewedToday: Number(reviewCounts?.reviewed_today ?? 0),
    },
  };
}

function reviewStateFromRow(row: ReviewStateRow): FlashcardReviewState {
  return {
    flashcardId: row.flashcard_id,
    status: row.status,
    easeFactor: Number(row.ease_factor),
    intervalDays: Number(row.interval_days),
    repetitions: Number(row.repetitions),
    lastReviewedAt: row.last_reviewed_at === null ? null : new Date(row.last_reviewed_at).toISOString(),
    nextReviewAt: row.next_review_at === null ? null : new Date(row.next_review_at).toISOString(),
    totalReviews: Number(row.total_reviews),
    correctReviews: Number(row.correct_reviews),
    incorrectReviews: Number(row.incorrect_reviews),
  };
}

function reviewCardFromRow(row: ReviewCardRow): ReviewFlashcard {
  return {
    id: row.flashcard_id,
    studySetId: row.study_set_id,
    studySetTitle: row.study_set_title,
    question: row.question,
    answer: row.answer,
    position: Number(row.position),
    reviewState: reviewStateFromRow(row),
  };
}

async function reviewCountsForScope(db: D1DatabaseLike, userId: string, studySetId: string | null, now: number) {
  const setFilter = studySetId ? " AND f.study_set_id = ?" : "";
  const values = studySetId ? [now, userId, userId, studySetId] : [now, userId, userId];
  return db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN rs.next_review_at IS NOT NULL AND rs.next_review_at <= ? THEN 1 ELSE 0 END), 0) AS due_count,
      COALESCE(SUM(CASE WHEN rs.status = 'new' THEN 1 ELSE 0 END), 0) AS new_count
    FROM flashcard_review_states rs
    INNER JOIN flashcards f ON f.id = rs.flashcard_id
    INNER JOIN study_sets s ON s.id = f.study_set_id
    WHERE rs.user_id = ? AND s.user_id = ?${setFilter}
  `).bind(...values).first<{ due_count: number; new_count: number }>();
}

export async function getReviewSession(db: D1DatabaseLike, userId: string, studySetId: string | null, timezoneOffsetMinutes = 0, now = Date.now(), sessionLimit = REVIEW_SESSION_LIMIT): Promise<ReviewSession> {
  if (studySetId) {
    if (!ID_PATTERN.test(studySetId)) throw new StudyPersistenceError("Study set not found.", 404);
    await ownedStudySet(db, userId, studySetId);
  }
  const setFilter = studySetId ? " AND f.study_set_id = ?" : "";
  const scheduledValues: unknown[] = [userId, userId, now];
  if (studySetId) scheduledValues.push(studySetId);
  const safeSessionLimit = Number.isInteger(sessionLimit) ? Math.max(1, Math.min(REVIEW_SESSION_LIMIT, sessionLimit)) : REVIEW_SESSION_LIMIT;
  scheduledValues.push(safeSessionLimit);
  const scheduled = await db.prepare(`
    SELECT rs.*, f.study_set_id, s.title AS study_set_title, f.question, f.answer, f.position
    FROM flashcard_review_states rs
    INNER JOIN flashcards f ON f.id = rs.flashcard_id
    INNER JOIN study_sets s ON s.id = f.study_set_id
    WHERE rs.user_id = ? AND s.user_id = ? AND rs.next_review_at IS NOT NULL AND rs.next_review_at <= ?${setFilter}
    ORDER BY CASE rs.status WHEN 'learning' THEN 0 WHEN 'review' THEN 1 ELSE 2 END, rs.next_review_at ASC, rs.flashcard_id ASC
    LIMIT ?
  `).bind(...scheduledValues).all<ReviewCardRow>();

  const newLimit = Math.min(DAILY_NEW_CARD_LIMIT, Math.max(0, safeSessionLimit - scheduled.results.length));
  let newCards: ReviewCardRow[] = [];
  if (newLimit > 0) {
    const newValues: unknown[] = [userId, userId];
    if (studySetId) newValues.push(studySetId);
    newValues.push(newLimit);
    newCards = (await db.prepare(`
      SELECT rs.*, f.study_set_id, s.title AS study_set_title, f.question, f.answer, f.position
      FROM flashcard_review_states rs
      INNER JOIN flashcards f ON f.id = rs.flashcard_id
      INNER JOIN study_sets s ON s.id = f.study_set_id
      WHERE rs.user_id = ? AND s.user_id = ? AND rs.status = 'new'${setFilter}
      ORDER BY rs.created_at ASC, f.position ASC, rs.flashcard_id ASC
      LIMIT ?
    `).bind(...newValues).all<ReviewCardRow>()).results;
  }

  const [counts, reviewedToday] = await Promise.all([
    reviewCountsForScope(db, userId, studySetId, now),
    (() => {
      const day = localDayBounds(now, timezoneOffsetMinutes);
      const values: unknown[] = [userId, userId, day.start, day.end];
      const filter = studySetId ? " AND f.study_set_id = ?" : "";
      if (studySetId) values.push(studySetId);
      return db.prepare(`
        SELECT COUNT(*) AS count
        FROM flashcard_review_events re
        INNER JOIN flashcards f ON f.id = re.flashcard_id
        INNER JOIN study_sets s ON s.id = f.study_set_id
        WHERE re.user_id = ? AND s.user_id = ? AND re.reviewed_at >= ? AND re.reviewed_at < ?${filter}
      `).bind(...values).first<{ count: number }>();
    })(),
  ]);
  const availability = reviewAvailability(Number(counts?.due_count ?? 0), Number(counts?.new_count ?? 0));
  const cards = [...scheduled.results, ...newCards].map(reviewCardFromRow);
  return {
    cards,
    summary: {
      ...availability,
      sessionCardCount: cards.length,
      newAvailableCount: newCards.length,
      remainingDueCount: Math.max(Number(counts?.due_count ?? 0) - scheduled.results.length, 0),
      reviewedToday: Number(reviewedToday?.count ?? 0),
      studySetId,
    },
  };
}

export type SaveFlashcardReviewInput = {
  flashcardId: string;
  clientReviewKey: string;
  rating: ReviewRating;
};

export function parseFlashcardReviewInput(value: unknown): SaveFlashcardReviewInput {
  const row = objectValue(value);
  const rating = row.rating;
  if (rating !== "again" && rating !== "hard" && rating !== "good" && rating !== "easy") {
    throw new StudyPersistenceError("Review rating is invalid.", 400);
  }
  return {
    flashcardId: identifier(row.flashcardId, "Flashcard")!,
    clientReviewKey: identifier(row.clientReviewKey, "Review key")!,
    rating,
  };
}

export async function saveFlashcardReview(db: D1DatabaseLike, userId: string, rawInput: unknown, reviewedAt = Date.now()) {
  const input = parseFlashcardReviewInput(rawInput);
  const existingEvent = await db.prepare("SELECT id, flashcard_id, rating, previous_interval_days, new_interval_days, reviewed_at FROM flashcard_review_events WHERE user_id = ? AND client_review_key = ? LIMIT 1")
    .bind(userId, input.clientReviewKey).first<ReviewEventRow>();
  if (existingEvent) {
    if (existingEvent.flashcard_id !== input.flashcardId || existingEvent.rating !== input.rating) {
      throw new StudyPersistenceError("Review key has already been used.", 409);
    }
    return { eventId: existingEvent.id, flashcardId: existingEvent.flashcard_id, rating: existingEvent.rating, previousIntervalDays: existingEvent.previous_interval_days, newIntervalDays: existingEvent.new_interval_days, reviewedAt: existingEvent.reviewed_at, duplicate: true };
  }

  const current = await db.prepare(`
    SELECT rs.*, f.question, f.answer, s.id study_set_id, s.title study_set_title,
      COALESCE(cs.lecture_id,ls.lecture_id) lecture_id, cs.chapter_id,
      (SELECT COUNT(*) FROM flashcard_review_events prior WHERE prior.user_id=rs.user_id AND prior.flashcard_id=rs.flashcard_id AND prior.rating='hard') hard_count
    FROM flashcard_review_states rs
    INNER JOIN flashcards f ON f.id = rs.flashcard_id
    INNER JOIN study_sets s ON s.id = f.study_set_id
    LEFT JOIN chapter_study_sets cs ON cs.study_set_id=s.id AND cs.user_id=s.user_id
    LEFT JOIN lecture_study_sets ls ON ls.study_set_id=s.id AND ls.user_id=s.user_id
    WHERE rs.flashcard_id = ? AND rs.user_id = ? AND s.user_id = ?
    LIMIT 1
  `).bind(input.flashcardId, userId, userId).first<ReviewStateRow>();
  if (!current) throw new StudyPersistenceError("Flashcard not found.", 404);

  const next = calculateNextReview({
    status: current.status,
    easeFactor: Number(current.ease_factor),
    intervalDays: Number(current.interval_days),
    repetitions: Number(current.repetitions),
    totalReviews: Number(current.total_reviews),
    correctReviews: Number(current.correct_reviews),
    incorrectReviews: Number(current.incorrect_reviews),
  }, input.rating, reviewedAt);
  const eventId = crypto.randomUUID();
  const statements = [
    db.prepare("INSERT INTO flashcard_review_events (id, flashcard_id, user_id, client_review_key, rating, previous_interval_days, new_interval_days, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(eventId, input.flashcardId, userId, input.clientReviewKey, input.rating, current.interval_days, next.intervalDays, reviewedAt),
    db.prepare("UPDATE flashcard_review_states SET status = ?, ease_factor = ?, interval_days = ?, repetitions = ?, last_reviewed_at = ?, next_review_at = ?, total_reviews = ?, correct_reviews = ?, incorrect_reviews = ?, updated_at = ? WHERE flashcard_id = ? AND user_id = ?")
      .bind(next.status, next.easeFactor, next.intervalDays, next.repetitions, next.lastReviewedAt, next.nextReviewAt, next.totalReviews, next.correctReviews, next.incorrectReviews, reviewedAt, input.flashcardId, userId),
  ];
  const topicKey = current.chapter_id ? `chapter:${current.chapter_id}` : current.lecture_id ? `lecture:${current.lecture_id}` : `study-set:${current.study_set_id}`;
  if (input.rating === "again" || (input.rating === "hard" && Number(current.hard_count || 0) >= 1)) statements.push(mistakeFailureStatement(db, userId, { dedupeKey: `flashcard:${input.flashcardId}`, studySetId: current.study_set_id, lectureId: current.lecture_id, chapterId: current.chapter_id, sourceFlashcardId: input.flashcardId, topicKey, topicTitle: current.study_set_title || "Flashcard", sourceType: input.rating === "again" ? "flashcard_again" : "flashcard_repeated_hard", prompt: current.question || "Flashcard", userAnswer: input.rating === "again" ? "Rated Again" : "Rated Hard repeatedly", correctAnswer: current.answer || null }, reviewedAt));
  if (input.rating === "good" || input.rating === "easy") statements.push(mistakeSuccessStatement(db, userId, `flashcard:${input.flashcardId}`, reviewedAt));
  try {
    await db.batch(statements);
    return { eventId, flashcardId: input.flashcardId, rating: input.rating, previousIntervalDays: Number(current.interval_days), newIntervalDays: next.intervalDays, reviewedAt, nextReviewAt: next.nextReviewAt, duplicate: false };
  } catch (error) {
    const duplicate = await db.prepare("SELECT id, flashcard_id, rating, previous_interval_days, new_interval_days, reviewed_at FROM flashcard_review_events WHERE user_id = ? AND client_review_key = ? LIMIT 1")
      .bind(userId, input.clientReviewKey).first<ReviewEventRow>();
    if (duplicate && duplicate.flashcard_id === input.flashcardId && duplicate.rating === input.rating) {
      return { eventId: duplicate.id, flashcardId: duplicate.flashcard_id, rating: duplicate.rating, previousIntervalDays: duplicate.previous_interval_days, newIntervalDays: duplicate.new_interval_days, reviewedAt: duplicate.reviewed_at, duplicate: true };
    }
    throw error;
  }
}

export async function getQuizAttemptDetails(db: D1DatabaseLike, userId: string, id: string): Promise<SavedQuizAttempt> {
  if (!ID_PATTERN.test(id)) throw new StudyPersistenceError("Quiz attempt not found.", 404);
  const attempt = await db.prepare(`
    SELECT a.id, a.study_set_id, s.title AS study_set_title, a.score, a.total_questions, a.percentage, a.completed_at
    FROM quiz_attempts a
    INNER JOIN study_sets s ON s.id = a.study_set_id
    WHERE a.id = ? AND a.user_id = ? AND s.user_id = ?
    LIMIT 1
  `).bind(id, userId, userId).first<DashboardAttemptRow>();
  if (!attempt) throw new StudyPersistenceError("Quiz attempt not found.", 404);

  const [questions, answers] = await Promise.all([
    db.prepare("SELECT id, question, options_json, correct_index, position FROM quiz_questions WHERE study_set_id = ? ORDER BY position ASC").bind(attempt.study_set_id).all<QuizRow>(),
    db.prepare("SELECT qa.question_id, qa.selected_index FROM quiz_answers qa INNER JOIN quiz_attempts a ON a.id = qa.attempt_id WHERE qa.attempt_id = ? AND a.user_id = ?").bind(id, userId).all<{ question_id: string; selected_index: number }>(),
  ]);
  const selectedByQuestion = new Map(answers.results.map((answer) => [answer.question_id, answer.selected_index]));
  const savedQuestions = questions.results.map((question) => ({
    id: question.id,
    question: question.question,
    options: parseOptions(question.options_json),
    correctIndex: integerValue(question.correct_index, "Saved correct answer", 0, 3),
    position: question.position,
  }));
  const savedAnswers = savedQuestions.map((question) => selectedByQuestion.get(question.id) ?? -1);
  const computedScore = savedQuestions.reduce((score, question, index) => score + (question.correctIndex === savedAnswers[index] ? 1 : 0), 0);
  if (savedQuestions.length !== attempt.total_questions || computedScore !== attempt.score) {
    throw new StudyPersistenceError("Saved quiz attempt data is incomplete.", 500);
  }

  return {
    attempt: {
      id: attempt.id,
      studySetId: attempt.study_set_id,
      studySetTitle: attempt.study_set_title,
      score: attempt.score,
      totalQuestions: attempt.total_questions,
      percentage: attempt.percentage,
      completedAt: new Date(attempt.completed_at).toISOString(),
    },
    questions: savedQuestions,
    answers: savedAnswers,
  };
}

export async function renameStudySet(db: D1DatabaseLike, userId: string, id: string, rawInput: unknown) {
  if (!ID_PATTERN.test(id)) throw new StudyPersistenceError("Study set not found.", 404);
  const row = objectValue(rawInput);
  const title = requiredString(row.title, "Title", 100);
  await ownedStudySet(db, userId, id);
  const updatedAt = Date.now();
  await db.prepare("UPDATE study_sets SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(title, updatedAt, id, userId).run();
  return { studySetId: id, title, updatedAt };
}

export async function deleteStudySet(db: D1DatabaseLike, userId: string, id: string) {
  if (!ID_PATTERN.test(id)) throw new StudyPersistenceError("Study set not found.", 404);
  await ownedStudySet(db, userId, id);
  await db.batch([
    db.prepare("UPDATE study_plan_tasks SET status = 'unavailable', updated_at = ? WHERE user_id = ? AND study_set_id = ? AND status = 'pending'").bind(Date.now(), userId, id),
    db.prepare("DELETE FROM study_sets WHERE id = ? AND user_id = ?").bind(id, userId),
  ]);
}

export async function saveQuizAttempt(db: D1DatabaseLike, userId: string, rawInput: unknown) {
  const input = parseQuizAttemptInput(rawInput);
  const existing = await db.prepare("SELECT id, study_set_id, score, total_questions, percentage, completed_at FROM quiz_attempts WHERE user_id = ? AND client_attempt_key = ? LIMIT 1")
    .bind(userId, input.clientAttemptKey).first<AttemptRow>();
  if (existing) return { attemptId: existing.id, score: existing.score, totalQuestions: existing.total_questions, percentage: existing.percentage, completedAt: existing.completed_at, duplicate: true };

  const questions = await db.prepare(`SELECT q.id,q.question,q.options_json,q.correct_index,q.position,s.title,
      COALESCE(cs.lecture_id,ls.lecture_id) lecture_id,cs.chapter_id
    FROM quiz_questions q INNER JOIN study_sets s ON s.id=q.study_set_id
    LEFT JOIN chapter_study_sets cs ON cs.study_set_id=s.id AND cs.user_id=s.user_id
    LEFT JOIN lecture_study_sets ls ON ls.study_set_id=s.id AND ls.user_id=s.user_id
    WHERE q.study_set_id=? AND s.user_id=? ORDER BY q.position ASC`)
    .bind(input.studySetId, userId).all<{ id: string; question: string; options_json: string; correct_index: number; position: number; title: string; lecture_id: string | null; chapter_id: string | null }>();
  if (!questions.results.length) {
    await ownedStudySet(db, userId, input.studySetId);
    throw new StudyPersistenceError("This study set does not contain a saved quiz.", 400);
  }
  if (input.answers.length !== questions.results.length) {
    throw new StudyPersistenceError("The number of answers does not match this quiz.", 400);
  }

  const score = questions.results.reduce((total, question, index) => total + (question.correct_index === input.answers[index] ? 1 : 0), 0);
  const totalQuestions = questions.results.length;
  const percentage = Math.round((score / totalQuestions) * 100);
  const attemptId = crypto.randomUUID();
  const completedAt = Date.now();
  const statements = [
    db.prepare("INSERT INTO quiz_attempts (id, study_set_id, user_id, client_attempt_key, score, total_questions, percentage, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(attemptId, input.studySetId, userId, input.clientAttemptKey, score, totalQuestions, percentage, completedAt),
    ...questions.results.map((question, index) => db.prepare("INSERT INTO quiz_answers (id, attempt_id, question_id, selected_index, was_correct) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), attemptId, question.id, input.answers[index], input.answers[index] === question.correct_index ? 1 : 0)),
  ];
  for (const [index, question] of questions.results.entries()) {
    const selected = input.answers[index];
    if (selected === question.correct_index) { statements.push(mistakeSuccessStatement(db, userId, `quiz:${question.id}`, completedAt)); continue; }
    const choices = parseOptions(question.options_json); const topicKey = question.chapter_id ? `chapter:${question.chapter_id}` : question.lecture_id ? `lecture:${question.lecture_id}` : `study-set:${input.studySetId}`;
    statements.push(mistakeFailureStatement(db, userId, { dedupeKey: `quiz:${question.id}`, studySetId: input.studySetId, lectureId: question.lecture_id, chapterId: question.chapter_id, sourceQuestionId: question.id, topicKey, topicTitle: question.title, sourceType: "quiz_incorrect", prompt: question.question, userAnswer: choices[selected] || "No answer", correctAnswer: choices[question.correct_index] || null }, completedAt));
  }
  try {
    await db.batch(statements);
    return { attemptId, score, totalQuestions, percentage, completedAt, duplicate: false };
  } catch (error) {
    const duplicate = await db.prepare("SELECT id, study_set_id, score, total_questions, percentage, completed_at FROM quiz_attempts WHERE user_id = ? AND client_attempt_key = ? LIMIT 1")
      .bind(userId, input.clientAttemptKey).first<AttemptRow>();
    if (duplicate) return { attemptId: duplicate.id, score: duplicate.score, totalQuestions: duplicate.total_questions, percentage: duplicate.percentage, completedAt: duplicate.completed_at, duplicate: true };
    throw error;
  }
}
