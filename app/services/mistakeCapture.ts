import type { Difficulty } from "../types";
import type { MistakeSourceType } from "./mistakeTypes";
import type { D1DatabaseLike, D1PreparedStatementLike } from "./studyPersistence";

export type MistakeFailureInput = {
  dedupeKey: string; studySetId?: string | null; lectureId?: string | null; chapterId?: string | null;
  sourceQuestionId?: string | null; sourceFlashcardId?: string | null; sourceConversationId?: string | null;
  topicKey: string; topicTitle: string; sourceType: MistakeSourceType; prompt: string;
  userAnswer?: string | null; correctAnswer?: string | null; explanation?: string | null; difficulty?: Difficulty | null;
};

function trim(value: string | null | undefined, max: number) { return value?.trim().slice(0, max) || null; }

export function mistakeFailureStatement(db: D1DatabaseLike, userId: string, input: MistakeFailureInput, now = Date.now()): D1PreparedStatementLike {
  return db.prepare(`INSERT INTO mistake_records (id,user_id,dedupe_key,study_set_id,lecture_id,chapter_id,source_question_id,source_flashcard_id,source_conversation_id,topic_key,topic_title,source_type,prompt,user_answer,correct_answer,explanation,difficulty,status,mistake_count,successful_review_count,successful_streak,confused_review_count,first_seen_at,last_seen_at,next_review_at,resolved_at,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'unresolved',1,0,0,0,?,?,?,NULL,?,?)
    ON CONFLICT(user_id,dedupe_key) DO UPDATE SET study_set_id=COALESCE(excluded.study_set_id,mistake_records.study_set_id),lecture_id=COALESCE(excluded.lecture_id,mistake_records.lecture_id),chapter_id=COALESCE(excluded.chapter_id,mistake_records.chapter_id),source_question_id=COALESCE(excluded.source_question_id,mistake_records.source_question_id),source_flashcard_id=COALESCE(excluded.source_flashcard_id,mistake_records.source_flashcard_id),source_conversation_id=COALESCE(excluded.source_conversation_id,mistake_records.source_conversation_id),topic_key=excluded.topic_key,topic_title=excluded.topic_title,source_type=excluded.source_type,prompt=excluded.prompt,user_answer=excluded.user_answer,correct_answer=excluded.correct_answer,explanation=excluded.explanation,difficulty=COALESCE(excluded.difficulty,mistake_records.difficulty),status='unresolved',mistake_count=mistake_records.mistake_count+1,successful_streak=0,last_seen_at=excluded.last_seen_at,next_review_at=excluded.next_review_at,resolved_at=NULL,updated_at=excluded.updated_at`)
    .bind(crypto.randomUUID(), userId, input.dedupeKey.slice(0, 220), input.studySetId || null, input.lectureId || null, input.chapterId || null, input.sourceQuestionId || null, input.sourceFlashcardId || null, input.sourceConversationId || null, input.topicKey.slice(0, 180), input.topicTitle.trim().slice(0, 160) || "Saved topic", input.sourceType, trim(input.prompt, 3000) || "Saved mistake", trim(input.userAnswer, 1500), trim(input.correctAnswer, 1500), trim(input.explanation, 2500), input.difficulty || null, now, now, now, now, now);
}

export function mistakeSuccessStatement(db: D1DatabaseLike, userId: string, dedupeKey: string, now = Date.now()): D1PreparedStatementLike {
  return db.prepare(`UPDATE mistake_records SET successful_review_count=successful_review_count+1,successful_streak=successful_streak+1,status=CASE WHEN successful_streak+1>=2 THEN 'resolved' ELSE 'improving' END,resolved_at=CASE WHEN successful_streak+1>=2 THEN ? ELSE NULL END,next_review_at=CASE WHEN successful_streak+1>=2 THEN NULL ELSE ? END,updated_at=? WHERE user_id=? AND dedupe_key=? AND status<>'resolved'`)
    .bind(now, now + 3 * 86_400_000, now, userId, dedupeKey.slice(0, 220));
}
