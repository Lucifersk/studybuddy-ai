import type { D1DatabaseLike } from "./studyPersistence.ts";
import { StudyPersistenceError } from "./studyPersistence.ts";
import type { LectureConversationDetail, LectureConversationSummary, LectureTutorIndexStatus, LectureTutorMessage, LectureTutorMode, LectureTutorScope, LectureTutorSourceRef, RetrievedLectureChunk, TutorProviderResponse } from "./lectureTutorTypes.ts";
import { transcriptFingerprint } from "../utils/lectureChapters.ts";
import { buildLectureRetrievalChunks, rankLectureChunks } from "../utils/lectureRetrieval.ts";
import { mistakeFailureStatement, mistakeSuccessStatement } from "./mistakeCapture.ts";

const ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const DEFAULT_CONVERSATION_TITLE = "New tutor chat";

type LectureRow = { id: string; title: string; raw_transcript: string; edited_transcript: string; updated_at: number };
type ConversationRow = { id: string; lecture_id: string; user_id: string; title: string; scope: LectureTutorScope; chapter_id: string | null; chapter_title: string | null; created_at: number; updated_at: number };
type MessageRow = { id: string; role: "user" | "assistant"; content: string; source_refs_json: string | null; tutor_mode: LectureTutorMode | null; created_at: number };
type ChunkRow = { id: string; position: number; chapter_id: string | null; chapter_title: string | null; start_text_offset: number; end_text_offset: number; start_time_seconds: number | null; end_time_seconds: number | null; embedding_json: string };

async function ownedLecture(db: D1DatabaseLike, userId: string, lectureId: string) {
  if (!ID_PATTERN.test(lectureId)) throw new StudyPersistenceError("Lecture not found.", 404);
  const lecture = await db.prepare("SELECT id, title, raw_transcript, edited_transcript, updated_at FROM lectures WHERE id = ? AND user_id = ? LIMIT 1")
    .bind(lectureId, userId).first<LectureRow>();
  if (!lecture) throw new StudyPersistenceError("Lecture not found.", 404);
  return lecture;
}

function transcriptOf(lecture: LectureRow) { return (lecture.edited_transcript || lecture.raw_transcript).trim(); }

function parseStringList(value: string) {
  try { const parsed = JSON.parse(value) as unknown; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 8) : []; }
  catch { return []; }
}

export async function getLectureTutorIndexStatus(db: D1DatabaseLike, userId: string, lectureId: string): Promise<LectureTutorIndexStatus> {
  const lecture = await ownedLecture(db, userId, lectureId);
  const [version, chapterStats, indexStats] = await Promise.all([
    db.prepare("SELECT source_transcript_hash, chunk_count, updated_at FROM lecture_retrieval_versions WHERE lecture_id = ? AND user_id = ? LIMIT 1")
      .bind(lectureId, userId).first<{ source_transcript_hash: string; chunk_count: number; updated_at: number }>(),
    db.prepare("SELECT COUNT(*) AS count, COALESCE(MAX(updated_at), 0) AS latest_update FROM lecture_chapters WHERE lecture_id = ? AND user_id = ?")
      .bind(lectureId, userId).first<{ count: number; latest_update: number }>(),
    db.prepare("SELECT COUNT(DISTINCT chapter_id) AS chapter_count FROM lecture_retrieval_chunks WHERE lecture_id = ? AND user_id = ? AND chapter_id IS NOT NULL")
      .bind(lectureId, userId).first<{ chapter_count: number }>(),
  ]);
  if (!version) return { status: "missing", chunkCount: 0, updatedAt: null };
  const chapterIndexCurrent = Number(chapterStats?.count || 0) === Number(indexStats?.chapter_count || 0) && Number(chapterStats?.latest_update || 0) <= Number(version.updated_at);
  return { status: version.source_transcript_hash === transcriptFingerprint(transcriptOf(lecture)) && chapterIndexCurrent ? "ready" : "stale", chunkCount: Number(version.chunk_count), updatedAt: new Date(version.updated_at).toISOString() };
}

export async function ensureLectureTutorIndex(db: D1DatabaseLike, userId: string, lectureId: string) {
  const lecture = await ownedLecture(db, userId, lectureId);
  const transcript = transcriptOf(lecture);
  if (transcript.length < 80) throw new StudyPersistenceError("Add a readable lecture transcript before using Ask Buddy.", 400);
  const hash = transcriptFingerprint(transcript);
  const currentStatus = await getLectureTutorIndexStatus(db, userId, lectureId);
  if (currentStatus.status === "ready") return currentStatus;
  const [chapterRows, segmentRows] = await Promise.all([
    db.prepare("SELECT id, title, key_concepts_json, start_text_offset, end_text_offset FROM lecture_chapters WHERE lecture_id = ? AND user_id = ? ORDER BY position ASC")
      .bind(lectureId, userId).all<{ id: string; title: string; key_concepts_json: string; start_text_offset: number; end_text_offset: number }>(),
    lecture.edited_transcript === lecture.raw_transcript
      ? db.prepare("SELECT start_text_offset, end_text_offset, start_time_seconds, end_time_seconds FROM lecture_transcript_segments WHERE lecture_id = ? AND user_id = ? ORDER BY position ASC")
        .bind(lectureId, userId).all<{ start_text_offset: number; end_text_offset: number; start_time_seconds: number; end_time_seconds: number }>()
      : Promise.resolve({ results: [] as Array<{ start_text_offset: number; end_text_offset: number; start_time_seconds: number; end_time_seconds: number }> }),
  ]);
  const chapters = chapterRows.results.map((row) => ({ id: row.id, title: row.title, keyConcepts: parseStringList(row.key_concepts_json), startTextOffset: Number(row.start_text_offset), endTextOffset: Number(row.end_text_offset) }));
  const chunks = buildLectureRetrievalChunks(transcript, chapters, segmentRows.results);
  if (!chunks.length) throw new StudyPersistenceError("This transcript could not be prepared for Ask Buddy.", 400);
  const now = Date.now();
  const statements = [
    db.prepare("DELETE FROM lecture_retrieval_chunks WHERE lecture_id = ? AND user_id = ?").bind(lectureId, userId),
    db.prepare(`INSERT INTO lecture_retrieval_versions (lecture_id, user_id, source_transcript_hash, chunk_count, embedding_method, embedding_model, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'local-private', 'buddy-hash-256-v1', ?, ?)
      ON CONFLICT (lecture_id) DO UPDATE SET source_transcript_hash = excluded.source_transcript_hash, chunk_count = excluded.chunk_count, embedding_method = excluded.embedding_method, embedding_model = excluded.embedding_model, updated_at = excluded.updated_at`)
      .bind(lectureId, userId, hash, chunks.length, now, now),
    ...chunks.map((chunk) => db.prepare(`INSERT INTO lecture_retrieval_chunks (id, lecture_id, user_id, chapter_id, position, start_text_offset, end_text_offset, start_time_seconds, end_time_seconds, word_count, embedding_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), lectureId, userId, chunk.chapterId, chunk.position, chunk.startTextOffset, chunk.endTextOffset, chunk.startTimeSeconds, chunk.endTimeSeconds, chunk.wordCount, JSON.stringify(chunk.embedding), now)),
  ];
  await db.batch(statements);
  return { status: "ready" as const, chunkCount: chunks.length, updatedAt: new Date(now).toISOString() };
}

async function validateChapterScope(db: D1DatabaseLike, userId: string, lectureId: string, chapterId: string, transcriptHash: string) {
  if (!ID_PATTERN.test(chapterId)) throw new StudyPersistenceError("Chapter not found.", 404);
  const chapter = await db.prepare(`SELECT c.id, c.title, v.source_transcript_hash FROM lecture_chapters c
    INNER JOIN lecture_chapter_versions v ON v.lecture_id = c.lecture_id AND v.user_id = c.user_id
    WHERE c.id = ? AND c.lecture_id = ? AND c.user_id = ? LIMIT 1`).bind(chapterId, lectureId, userId).first<{ id: string; title: string; source_transcript_hash: string }>();
  if (!chapter) throw new StudyPersistenceError("Chapter not found.", 404);
  if (chapter.source_transcript_hash !== transcriptHash) throw new StudyPersistenceError("Update Smart Chapters before using chapter-scoped Ask Buddy.", 409);
  return chapter;
}

export async function retrieveLectureContext(db: D1DatabaseLike, userId: string, lectureId: string, question: string, scope: LectureTutorScope, chapterId: string | null, recentUserContext = "", topK = 5): Promise<{ chunks: RetrievedLectureChunk[]; index: LectureTutorIndexStatus }> {
  const index = await ensureLectureTutorIndex(db, userId, lectureId);
  const lecture = await ownedLecture(db, userId, lectureId);
  const transcript = transcriptOf(lecture);
  if (scope === "chapter") {
    if (!chapterId) throw new StudyPersistenceError("Choose a chapter for chapter-scoped chat.", 400);
    await validateChapterScope(db, userId, lectureId, chapterId, transcriptFingerprint(transcript));
  }
  const result = await db.prepare(`SELECT r.id, r.position, r.chapter_id, c.title AS chapter_title, r.start_text_offset, r.end_text_offset, r.start_time_seconds, r.end_time_seconds, r.embedding_json
    FROM lecture_retrieval_chunks r LEFT JOIN lecture_chapters c ON c.id = r.chapter_id AND c.user_id = r.user_id
    WHERE r.lecture_id = ? AND r.user_id = ? ${scope === "chapter" ? "AND r.chapter_id = ?" : ""} ORDER BY r.position ASC`)
    .bind(...(scope === "chapter" ? [lectureId, userId, chapterId] : [lectureId, userId])).all<ChunkRow>();
  const indexed = result.results.flatMap((row) => {
    try {
      const embedding = JSON.parse(row.embedding_json) as unknown;
      if (!Array.isArray(embedding) || !embedding.every((value) => typeof value === "number")) return [];
      return [{ chunkId: row.id, position: Number(row.position), chapterId: row.chapter_id, chapterTitle: row.chapter_title, startTextOffset: Number(row.start_text_offset), endTextOffset: Number(row.end_text_offset), startTimeSeconds: row.start_time_seconds === null ? null : Number(row.start_time_seconds), endTimeSeconds: row.end_time_seconds === null ? null : Number(row.end_time_seconds), embedding }];
    } catch { return []; }
  });
  const query = recentUserContext ? `${recentUserContext}\nCurrent question: ${question}` : question;
  return { chunks: rankLectureChunks(query, indexed, transcript, Math.max(3, Math.min(8, topK))), index };
}

function conversationFromRow(row: ConversationRow): LectureConversationSummary {
  return { id: row.id, title: row.title, scope: row.scope, chapterId: row.chapter_id, chapterTitle: row.chapter_title, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString() };
}

function sourceRefs(raw: string | null): LectureTutorSourceRef[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      const value = item as Record<string, unknown>;
      if (typeof value.label !== "string" || !Number.isInteger(value.startTextOffset) || !Number.isInteger(value.endTextOffset)) return [];
      return [{ label: value.label.slice(0, 160), chapterTitle: typeof value.chapterTitle === "string" ? value.chapterTitle.slice(0, 100) : null, startTimeSeconds: typeof value.startTimeSeconds === "number" ? value.startTimeSeconds : null, startTextOffset: Number(value.startTextOffset), endTextOffset: Number(value.endTextOffset) }];
    }).slice(0, 8);
  } catch { return []; }
}

function messageFromRow(row: MessageRow): LectureTutorMessage {
  return { id: row.id, role: row.role, content: row.content, sources: sourceRefs(row.source_refs_json), mode: row.tutor_mode, createdAt: new Date(row.created_at).toISOString() };
}

async function conversationRow(db: D1DatabaseLike, userId: string, lectureId: string, conversationId: string) {
  if (!ID_PATTERN.test(conversationId)) throw new StudyPersistenceError("Conversation not found.", 404);
  const row = await db.prepare(`SELECT v.id, v.lecture_id, v.user_id, v.title, v.scope, v.chapter_id, c.title AS chapter_title, v.created_at, v.updated_at
    FROM lecture_conversations v LEFT JOIN lecture_chapters c ON c.id = v.chapter_id AND c.user_id = v.user_id
    WHERE v.id = ? AND v.lecture_id = ? AND v.user_id = ? LIMIT 1`).bind(conversationId, lectureId, userId).first<ConversationRow>();
  if (!row) throw new StudyPersistenceError("Conversation not found.", 404);
  return row;
}

export async function listLectureConversations(db: D1DatabaseLike, userId: string, lectureId: string) {
  await ownedLecture(db, userId, lectureId);
  const rows = await db.prepare(`SELECT v.id, v.lecture_id, v.user_id, v.title, v.scope, v.chapter_id, c.title AS chapter_title, v.created_at, v.updated_at
    FROM lecture_conversations v LEFT JOIN lecture_chapters c ON c.id = v.chapter_id AND c.user_id = v.user_id
    WHERE v.lecture_id = ? AND v.user_id = ? ORDER BY v.updated_at DESC LIMIT 30`).bind(lectureId, userId).all<ConversationRow>();
  return rows.results.map(conversationFromRow);
}

export async function createLectureConversation(db: D1DatabaseLike, userId: string, lectureId: string, scope: LectureTutorScope, chapterId: string | null) {
  const lecture = await ownedLecture(db, userId, lectureId);
  if (scope === "chapter") {
    if (!chapterId) throw new StudyPersistenceError("Choose a chapter.", 400);
    await validateChapterScope(db, userId, lectureId, chapterId, transcriptFingerprint(transcriptOf(lecture)));
  }
  const id = crypto.randomUUID(); const now = Date.now();
  await db.prepare("INSERT INTO lecture_conversations (id, lecture_id, user_id, title, scope, chapter_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, lectureId, userId, DEFAULT_CONVERSATION_TITLE, scope, scope === "chapter" ? chapterId : null, now, now).run();
  return conversationFromRow(await conversationRow(db, userId, lectureId, id));
}

export async function getLectureConversation(db: D1DatabaseLike, userId: string, lectureId: string, conversationId: string): Promise<LectureConversationDetail> {
  const conversation = conversationFromRow(await conversationRow(db, userId, lectureId, conversationId));
  const messages = await db.prepare("SELECT id, role, content, source_refs_json, tutor_mode, created_at FROM lecture_chat_messages WHERE conversation_id = ? AND lecture_id = ? AND user_id = ? ORDER BY created_at ASC, id ASC")
    .bind(conversationId, lectureId, userId).all<MessageRow>();
  return { ...conversation, messages: messages.results.map(messageFromRow) };
}

export async function recentLectureConversationMessages(db: D1DatabaseLike, userId: string, lectureId: string, conversationId: string, limit = 16) {
  await conversationRow(db, userId, lectureId, conversationId);
  const safeLimit = Math.max(2, Math.min(20, limit));
  const rows = await db.prepare(`SELECT id, role, content, source_refs_json, tutor_mode, created_at FROM (
      SELECT id, role, content, source_refs_json, tutor_mode, created_at FROM lecture_chat_messages
      WHERE conversation_id = ? AND lecture_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?
    ) ORDER BY created_at ASC, id ASC`).bind(conversationId, lectureId, userId, safeLimit).all<MessageRow>();
  return rows.results.map(messageFromRow);
}

function conversationTitle(question: string) {
  const cleaned = question.replace(/[\r\n]+/g, " ").replace(/[^\p{L}\p{N}\s'_-]/gu, " ").replace(/\s+/g, " ").trim();
  const title = cleaned.split(" ").slice(0, 7).join(" ");
  return (title || "Lecture question").slice(0, 80);
}

export async function saveLectureTutorTurn(db: D1DatabaseLike, userId: string, lectureId: string, conversationId: string, question: string, response: TutorProviderResponse, sources: LectureTutorSourceRef[]) {
  const [current, lecture] = await Promise.all([conversationRow(db, userId, lectureId, conversationId), ownedLecture(db, userId, lectureId)]);
  const cleanQuestion = question.trim().slice(0, 3_000);
  const cleanAnswer = response.answer.trim().slice(0, 12_000);
  if (!cleanQuestion || !cleanAnswer) throw new StudyPersistenceError("Tutor response could not be saved.", 500);
  const userMessageId = crypto.randomUUID(); const assistantMessageId = crypto.randomUUID(); const now = Date.now();
  const title = current.title === DEFAULT_CONVERSATION_TITLE ? conversationTitle(cleanQuestion) : current.title;
  const statements = [
    db.prepare("INSERT INTO lecture_chat_messages (id, conversation_id, lecture_id, user_id, role, content, source_refs_json, tutor_mode, created_at) VALUES (?, ?, ?, ?, 'user', ?, NULL, NULL, ?)")
      .bind(userMessageId, conversationId, lectureId, userId, cleanQuestion, now),
    db.prepare("INSERT INTO lecture_chat_messages (id, conversation_id, lecture_id, user_id, role, content, source_refs_json, tutor_mode, created_at) VALUES (?, ?, ?, ?, 'assistant', ?, ?, ?, ?)")
      .bind(assistantMessageId, conversationId, lectureId, userId, cleanAnswer, JSON.stringify(sources.slice(0, 8)), response.mode, now + 1),
    db.prepare("UPDATE lecture_conversations SET title = ?, updated_at = ? WHERE id = ? AND lecture_id = ? AND user_id = ?")
      .bind(title, now + 1, conversationId, lectureId, userId),
  ];
  if (response.diagnosticOutcome === "misconception" || response.diagnosticOutcome === "correct_teach_back") {
    statements.push(db.prepare("INSERT INTO topic_learning_signals (id, user_id, study_set_id, lecture_id, chapter_id, source_type, outcome, weight, created_at) VALUES (?, ?, NULL, ?, ?, 'tutor', ?, 1, ?)")
      .bind(crypto.randomUUID(), userId, lectureId, current.scope === "chapter" ? current.chapter_id : null, response.diagnosticOutcome, now + 1));
  }
  const topicKey = current.scope === "chapter" && current.chapter_id ? `chapter:${current.chapter_id}` : `lecture:${lectureId}`;
  const mistakeKey = `tutor:${topicKey}`;
  if (response.diagnosticOutcome === "misconception") statements.push(mistakeFailureStatement(db, userId, { dedupeKey: mistakeKey, lectureId, chapterId: current.scope === "chapter" ? current.chapter_id : null, sourceConversationId: conversationId, topicKey, topicTitle: current.chapter_title || lecture.title, sourceType: response.mode === "teach-back" || response.mode === "evaluation" ? "teach_back_gap" : "misconception", prompt: cleanQuestion, userAnswer: cleanQuestion, correctAnswer: cleanAnswer, explanation: cleanAnswer }, now + 1));
  if (response.diagnosticOutcome === "correct_teach_back") statements.push(mistakeSuccessStatement(db, userId, mistakeKey, now + 1));
  await db.batch(statements);
  const detail = await getLectureConversation(db, userId, lectureId, conversationId);
  return { conversation: { id: detail.id, title: detail.title, scope: detail.scope, chapterId: detail.chapterId, chapterTitle: detail.chapterTitle, createdAt: detail.createdAt, updatedAt: detail.updatedAt }, userMessage: detail.messages.at(-2)!, assistantMessage: detail.messages.at(-1)!, assistantMessageId };
}

export async function deleteLectureConversation(db: D1DatabaseLike, userId: string, lectureId: string, conversationId: string) {
  await conversationRow(db, userId, lectureId, conversationId);
  await db.prepare("DELETE FROM lecture_conversations WHERE id = ? AND lecture_id = ? AND user_id = ?").bind(conversationId, lectureId, userId).run();
}
