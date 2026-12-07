import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const studySets = sqliteTable("study_sets", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  clientSaveKey: text("client_save_key").notNull(),
  title: text("title").notNull(),
  sourceType: text("source_type", { enum: ["manual", "pdf", "lecture"] }).notNull(),
  sourceText: text("source_text").notNull(),
  sourcePageSpansJson: text("source_page_spans_json"),
  sourceFileName: text("source_file_name"),
  sourcePageCount: integer("source_page_count"),
  sourceWordCount: integer("source_word_count").notNull(),
  extractionMethod: text("extraction_method", { enum: ["digital", "ocr", "hybrid"] }),
  pdfStudyMode: text("pdf_study_mode", { enum: ["complete", "selected", "first-2000"] }),
  selectedPageStart: integer("selected_page_start"),
  selectedPageEnd: integer("selected_page_end"),
  studiedWordCount: integer("studied_word_count").notNull(),
  generationSettingsJson: text("generation_settings_json"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("study_sets_user_save_key_unique").on(table.userId, table.clientSaveKey),
  index("study_sets_user_updated_idx").on(table.userId, table.updatedAt),
]);

export const lectures = sqliteTable("lectures", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  clientSaveKey: text("client_save_key").notNull(),
  title: text("title").notNull(),
  rawTranscript: text("raw_transcript").notNull(),
  editedTranscript: text("edited_transcript").notNull(),
  durationSeconds: integer("duration_seconds").notNull(),
  wordCount: integer("word_count").notNull(),
  transcriptionStatus: text("transcription_status", { enum: ["complete", "failed"] }).notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("lectures_user_save_key_unique").on(table.userId, table.clientSaveKey),
  index("lectures_user_updated_idx").on(table.userId, table.updatedAt),
]);

export const lectureTranscriptSegments = sqliteTable("lecture_transcript_segments", {
  id: text("id").primaryKey(),
  lectureId: text("lecture_id").notNull().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  position: integer("position").notNull(),
  text: text("text").notNull(),
  startTimeSeconds: integer("start_time_seconds").notNull(),
  endTimeSeconds: integer("end_time_seconds").notNull(),
  startTextOffset: integer("start_text_offset").notNull(),
  endTextOffset: integer("end_text_offset").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_segments_lecture_position_unique").on(table.lectureId, table.position),
  index("lecture_segments_user_lecture_idx").on(table.userId, table.lectureId),
]);

export const lectureChapterVersions = sqliteTable("lecture_chapter_versions", {
  lectureId: text("lecture_id").primaryKey().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  sourceTranscriptHash: text("source_transcript_hash").notNull(),
  sourceTranscriptUpdatedAt: integer("source_transcript_updated_at").notNull(),
  provider: text("provider").notNull(),
  model: text("model"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("lecture_chapter_versions_user_updated_idx").on(table.userId, table.updatedAt),
]);

export const lectureChapters = sqliteTable("lecture_chapters", {
  id: text("id").primaryKey(),
  lectureId: text("lecture_id").notNull().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  position: integer("position").notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  startTimeSeconds: integer("start_time_seconds"),
  endTimeSeconds: integer("end_time_seconds"),
  startTextOffset: integer("start_text_offset").notNull(),
  endTextOffset: integer("end_text_offset").notNull(),
  keyConceptsJson: text("key_concepts_json").notNull(),
  studyRelevant: integer("study_relevant", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_chapters_lecture_position_unique").on(table.lectureId, table.position),
  index("lecture_chapters_user_lecture_idx").on(table.userId, table.lectureId),
]);

export const lectureRetrievalVersions = sqliteTable("lecture_retrieval_versions", {
  lectureId: text("lecture_id").primaryKey().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  sourceTranscriptHash: text("source_transcript_hash").notNull(),
  chunkCount: integer("chunk_count").notNull(),
  embeddingMethod: text("embedding_method").notNull(),
  embeddingModel: text("embedding_model").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("lecture_retrieval_versions_user_updated_idx").on(table.userId, table.updatedAt),
]);

export const lectureRetrievalChunks = sqliteTable("lecture_retrieval_chunks", {
  id: text("id").primaryKey(),
  lectureId: text("lecture_id").notNull().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "set null" }),
  position: integer("position").notNull(),
  startTextOffset: integer("start_text_offset").notNull(),
  endTextOffset: integer("end_text_offset").notNull(),
  startTimeSeconds: integer("start_time_seconds"),
  endTimeSeconds: integer("end_time_seconds"),
  wordCount: integer("word_count").notNull(),
  embeddingJson: text("embedding_json").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_retrieval_chunks_lecture_position_unique").on(table.lectureId, table.position),
  index("lecture_retrieval_chunks_user_lecture_chapter_idx").on(table.userId, table.lectureId, table.chapterId),
]);

export const lectureConversations = sqliteTable("lecture_conversations", {
  id: text("id").primaryKey(),
  lectureId: text("lecture_id").notNull().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  title: text("title").notNull(),
  scope: text("scope", { enum: ["lecture", "chapter"] }).notNull().default("lecture"),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "set null" }),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("lecture_conversations_user_lecture_updated_idx").on(table.userId, table.lectureId, table.updatedAt),
]);

export const lectureChatMessages = sqliteTable("lecture_chat_messages", {
  id: text("id").primaryKey(),
  conversationId: text("conversation_id").notNull().references(() => lectureConversations.id, { onDelete: "cascade" }),
  lectureId: text("lecture_id").notNull().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  role: text("role", { enum: ["user", "assistant"] }).notNull(),
  content: text("content").notNull(),
  sourceRefsJson: text("source_refs_json"),
  tutorMode: text("tutor_mode", { enum: ["explanation", "socratic", "hint", "active-recall", "evaluation", "teach-back", "absent"] }),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  index("lecture_chat_messages_conversation_created_idx").on(table.conversationId, table.createdAt),
  index("lecture_chat_messages_user_lecture_idx").on(table.userId, table.lectureId),
]);

export const topicLearningSignals = sqliteTable("topic_learning_signals", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "cascade" }),
  lectureId: text("lecture_id").references(() => lectures.id, { onDelete: "cascade" }),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "cascade" }),
  sourceType: text("source_type", { enum: ["tutor"] }).notNull(),
  outcome: text("outcome", { enum: ["help_requested", "misconception", "correct_teach_back"] }).notNull(),
  weight: real("weight").notNull().default(1),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  index("topic_learning_signals_user_created_idx").on(table.userId, table.createdAt),
  index("topic_learning_signals_user_chapter_created_idx").on(table.userId, table.chapterId, table.createdAt),
  index("topic_learning_signals_user_study_set_created_idx").on(table.userId, table.studySetId, table.createdAt),
]);

export const studyPlans = sqliteTable("study_plans", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  title: text("title").notNull(),
  mode: text("mode", { enum: ["exam", "ongoing"] }).notNull(),
  examDate: text("exam_date"),
  status: text("status", { enum: ["active", "completed", "archived"] }).notNull().default("active"),
  defaultDailyMinutes: integer("default_daily_minutes").notNull(),
  weeklyAvailabilityJson: text("weekly_availability_json").notNull(),
  selectedStudySetIdsJson: text("selected_study_set_ids_json"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("study_plans_user_status_updated_idx").on(table.userId, table.status, table.updatedAt),
]);

export const studyPlanDays = sqliteTable("study_plan_days", {
  id: text("id").primaryKey(),
  planId: text("plan_id").notNull().references(() => studyPlans.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  planDate: text("plan_date").notNull(),
  availableMinutes: integer("available_minutes").notNull(),
  status: text("status", { enum: ["upcoming", "in_progress", "completed", "missed"] }).notNull().default("upcoming"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("study_plan_days_plan_date_unique").on(table.planId, table.planDate),
  index("study_plan_days_user_date_status_idx").on(table.userId, table.planDate, table.status),
]);

export const studyPlanTasks = sqliteTable("study_plan_tasks", {
  id: text("id").primaryKey(),
  planDayId: text("plan_day_id").notNull().references(() => studyPlanDays.id, { onDelete: "cascade" }),
  planId: text("plan_id").notNull().references(() => studyPlans.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  taskType: text("task_type", { enum: ["flashcard_review", "mistake_review", "topic_review", "quiz", "adaptive_practice", "lecture_chapter", "ask_buddy", "recap"] }).notNull(),
  title: text("title").notNull(),
  reason: text("reason").notNull(),
  estimatedMinutes: integer("estimated_minutes").notNull(),
  priority: real("priority").notNull(),
  studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
  lectureId: text("lecture_id").references(() => lectures.id, { onDelete: "set null" }),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "set null" }),
  topicKey: text("topic_key"),
  status: text("status", { enum: ["pending", "completed", "skipped", "unavailable"] }).notNull().default("pending"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  completedAt: integer("completed_at"),
}, (table) => [
  index("study_plan_tasks_user_plan_status_idx").on(table.userId, table.planId, table.status),
  index("study_plan_tasks_user_study_set_status_idx").on(table.userId, table.studySetId, table.status),
  index("study_plan_tasks_user_lecture_status_idx").on(table.userId, table.lectureId, table.status),
]);

export const lectureNotes = sqliteTable("lecture_notes", {
  id: text("id").primaryKey(),
  lectureId: text("lecture_id").notNull().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  notesDepth: text("notes_depth", { enum: ["concise", "standard", "detailed"] }).notNull(),
  subject: text("subject").notNull(),
  examType: text("exam_type").notNull(),
  includeBuddyExamples: integer("include_buddy_examples", { mode: "boolean" }).notNull().default(false),
  notesJson: text("notes_json").notNull(),
  provider: text("provider").notNull(),
  model: text("model"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_notes_lecture_unique").on(table.lectureId),
  index("lecture_notes_user_updated_idx").on(table.userId, table.updatedAt),
]);

export const lectureStudySets = sqliteTable("lecture_study_sets", {
  lectureId: text("lecture_id").primaryKey().references(() => lectures.id, { onDelete: "cascade" }),
  studySetId: text("study_set_id").notNull().references(() => studySets.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  focus: text("focus", { enum: ["balanced", "key-concepts", "exam-focus", "definitions", "difficult-concepts"] }).notNull().default("balanced"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_study_sets_study_set_unique").on(table.studySetId),
  index("lecture_study_sets_user_updated_idx").on(table.userId, table.updatedAt),
]);

export const chapterStudySets = sqliteTable("chapter_study_sets", {
  chapterId: text("chapter_id").primaryKey().references(() => lectureChapters.id, { onDelete: "cascade" }),
  studySetId: text("study_set_id").notNull().references(() => studySets.id, { onDelete: "cascade" }),
  lectureId: text("lecture_id").notNull().references(() => lectures.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  focus: text("focus", { enum: ["balanced", "key-concepts", "exam-focus", "definitions", "difficult-concepts"] }).notNull().default("balanced"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("chapter_study_sets_study_set_unique").on(table.studySetId),
  index("chapter_study_sets_user_lecture_idx").on(table.userId, table.lectureId),
]);

export const flashcards = sqliteTable("flashcards", {
  id: text("id").primaryKey(),
  studySetId: text("study_set_id").notNull().references(() => studySets.id, { onDelete: "cascade" }),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  position: integer("position").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("flashcards_set_position_unique").on(table.studySetId, table.position),
]);

export const publicStudySetShares = sqliteTable("public_study_set_shares", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull(),
  studySetId: text("study_set_id").notNull().references(() => studySets.id, { onDelete: "cascade" }),
  publicSlug: text("public_slug").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  revokedAt: integer("revoked_at"),
}, (table) => [
  uniqueIndex("public_shares_slug_unique").on(table.publicSlug),
  uniqueIndex("public_shares_owner_set_unique").on(table.ownerUserId, table.studySetId),
  index("public_shares_set_active_idx").on(table.studySetId, table.isActive),
]);

export const publicShareRateWindows = sqliteTable("public_share_rate_windows", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  windowStart: integer("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(1),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("public_share_rate_user_window_unique").on(table.userId, table.windowStart),
]);

export const flashcardReviewStates = sqliteTable("flashcard_review_states", {
  flashcardId: text("flashcard_id").primaryKey().references(() => flashcards.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  status: text("status", { enum: ["new", "learning", "review"] }).notNull().default("new"),
  easeFactor: real("ease_factor").notNull().default(2.5),
  intervalDays: integer("interval_days").notNull().default(0),
  repetitions: integer("repetitions").notNull().default(0),
  lastReviewedAt: integer("last_reviewed_at"),
  nextReviewAt: integer("next_review_at"),
  totalReviews: integer("total_reviews").notNull().default(0),
  correctReviews: integer("correct_reviews").notNull().default(0),
  incorrectReviews: integer("incorrect_reviews").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("review_states_user_due_idx").on(table.userId, table.nextReviewAt),
  index("review_states_user_status_created_idx").on(table.userId, table.status, table.createdAt),
]);

export const flashcardReviewEvents = sqliteTable("flashcard_review_events", {
  id: text("id").primaryKey(),
  flashcardId: text("flashcard_id").notNull().references(() => flashcards.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  clientReviewKey: text("client_review_key").notNull(),
  rating: text("rating", { enum: ["again", "hard", "good", "easy"] }).notNull(),
  previousIntervalDays: integer("previous_interval_days").notNull(),
  newIntervalDays: integer("new_interval_days").notNull(),
  reviewedAt: integer("reviewed_at").notNull(),
}, (table) => [
  uniqueIndex("review_events_user_key_unique").on(table.userId, table.clientReviewKey),
  index("review_events_user_reviewed_idx").on(table.userId, table.reviewedAt),
  index("review_events_card_reviewed_idx").on(table.flashcardId, table.reviewedAt),
]);

export const quizQuestions = sqliteTable("quiz_questions", {
  id: text("id").primaryKey(),
  studySetId: text("study_set_id").notNull().references(() => studySets.id, { onDelete: "cascade" }),
  question: text("question").notNull(),
  optionsJson: text("options_json").notNull(),
  correctIndex: integer("correct_index").notNull(),
  position: integer("position").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("quiz_questions_set_position_unique").on(table.studySetId, table.position),
]);

export const quizAttempts = sqliteTable("quiz_attempts", {
  id: text("id").primaryKey(),
  studySetId: text("study_set_id").notNull().references(() => studySets.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  clientAttemptKey: text("client_attempt_key").notNull(),
  score: integer("score").notNull(),
  totalQuestions: integer("total_questions").notNull(),
  percentage: integer("percentage").notNull(),
  completedAt: integer("completed_at").notNull(),
}, (table) => [
  uniqueIndex("quiz_attempts_user_key_unique").on(table.userId, table.clientAttemptKey),
  index("quiz_attempts_user_completed_idx").on(table.userId, table.completedAt),
  index("quiz_attempts_set_completed_idx").on(table.studySetId, table.completedAt),
]);

export const quizAnswers = sqliteTable("quiz_answers", {
  id: text("id").primaryKey(),
  attemptId: text("attempt_id").notNull().references(() => quizAttempts.id, { onDelete: "cascade" }),
  questionId: text("question_id").notNull().references(() => quizQuestions.id, { onDelete: "cascade" }),
  selectedIndex: integer("selected_index").notNull(),
  wasCorrect: integer("was_correct", { mode: "boolean" }).notNull(),
}, (table) => [
  uniqueIndex("quiz_answers_attempt_question_unique").on(table.attemptId, table.questionId),
]);

export const mistakeRecords = sqliteTable("mistake_records", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "cascade" }),
  lectureId: text("lecture_id").references(() => lectures.id, { onDelete: "cascade" }),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "cascade" }),
  sourceQuestionId: text("source_question_id").references(() => quizQuestions.id, { onDelete: "set null" }),
  sourceFlashcardId: text("source_flashcard_id").references(() => flashcards.id, { onDelete: "set null" }),
  sourceConversationId: text("source_conversation_id").references(() => lectureConversations.id, { onDelete: "set null" }),
  topicKey: text("topic_key").notNull(),
  topicTitle: text("topic_title").notNull(),
  sourceType: text("source_type", { enum: ["quiz_incorrect", "adaptive_incorrect", "adaptive_skipped", "flashcard_again", "flashcard_repeated_hard", "misconception", "teach_back_gap"] }).notNull(),
  prompt: text("prompt").notNull(),
  userAnswer: text("user_answer"),
  correctAnswer: text("correct_answer"),
  explanation: text("explanation"),
  difficulty: text("difficulty", { enum: ["easy", "medium", "hard"] }),
  status: text("status", { enum: ["unresolved", "reviewing", "improving", "resolved"] }).notNull().default("unresolved"),
  mistakeCount: integer("mistake_count").notNull().default(1),
  successfulReviewCount: integer("successful_review_count").notNull().default(0),
  successfulStreak: integer("successful_streak").notNull().default(0),
  confusedReviewCount: integer("confused_review_count").notNull().default(0),
  firstSeenAt: integer("first_seen_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
  nextReviewAt: integer("next_review_at"),
  resolvedAt: integer("resolved_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("mistake_records_user_dedupe_unique").on(table.userId, table.dedupeKey),
  index("mistake_records_user_status_seen_idx").on(table.userId, table.status, table.lastSeenAt),
  index("mistake_records_user_source_seen_idx").on(table.userId, table.sourceType, table.lastSeenAt),
  index("mistake_records_user_topic_status_idx").on(table.userId, table.topicKey, table.status),
]);

export const mistakeReviewEvents = sqliteTable("mistake_review_events", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  mistakeId: text("mistake_id").notNull().references(() => mistakeRecords.id, { onDelete: "cascade" }),
  clientReviewKey: text("client_review_key").notNull(),
  rating: text("rating", { enum: ["still_confused", "getting_better", "got_it"] }).notNull(),
  previousStatus: text("previous_status", { enum: ["unresolved", "reviewing", "improving", "resolved"] }).notNull(),
  newStatus: text("new_status", { enum: ["unresolved", "reviewing", "improving", "resolved"] }).notNull(),
  reviewedAt: integer("reviewed_at").notNull(),
}, (table) => [
  uniqueIndex("mistake_reviews_user_client_unique").on(table.userId, table.clientReviewKey),
  index("mistake_reviews_mistake_reviewed_idx").on(table.mistakeId, table.reviewedAt),
]);

export const mistakeBackfills = sqliteTable("mistake_backfills", {
  userId: text("user_id").primaryKey(),
  cutoffAt: integer("cutoff_at").notNull(),
  completedAt: integer("completed_at").notNull(),
});

export const studyChats = sqliteTable("study_chats", {
  id: text("id").notNull(),
  userId: text("user_id").notNull(),
  payload: text("payload").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.id] }),
  index("study_chats_user_updated_idx").on(table.userId, table.updatedAt),
]);

export const adaptivePracticeSessions = sqliteTable("adaptive_practice_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  scopeType: text("scope_type", { enum: ["weak_topics", "study_set", "lecture", "chapter", "mixed"] }).notNull(),
  studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
  lectureId: text("lecture_id").references(() => lectures.id, { onDelete: "set null" }),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "set null" }),
  topicKey: text("topic_key"),
  targetQuestionCount: integer("target_question_count").notNull(),
  startingDifficulty: text("starting_difficulty", { enum: ["easy", "medium", "hard"] }).notNull(),
  status: text("status", { enum: ["active", "completed", "abandoned"] }).notNull().default("active"),
  planTaskId: text("plan_task_id").references(() => studyPlanTasks.id, { onDelete: "set null" }),
  startedAt: integer("started_at").notNull(),
  completedAt: integer("completed_at"),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("adaptive_sessions_user_status_updated_idx").on(table.userId, table.status, table.updatedAt),
  index("adaptive_sessions_user_scope_updated_idx").on(table.userId, table.scopeType, table.updatedAt),
]);

export const adaptiveQuestionBank = sqliteTable("adaptive_question_bank", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  sourceQuestionId: text("source_question_id").references(() => quizQuestions.id, { onDelete: "cascade" }),
  studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "cascade" }),
  lectureId: text("lecture_id").references(() => lectures.id, { onDelete: "cascade" }),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "cascade" }),
  topicKey: text("topic_key").notNull(),
  topicTitle: text("topic_title").notNull(),
  difficulty: text("difficulty", { enum: ["easy", "medium", "hard"] }).notNull(),
  question: text("question").notNull(),
  normalizedQuestion: text("normalized_question").notNull(),
  optionsJson: text("options_json").notNull(),
  correctIndex: integer("correct_index").notNull(),
  explanation: text("explanation").notNull(),
  hint: text("hint").notNull(),
  sourceType: text("source_type", { enum: ["saved", "ai", "smart-fallback"] }).notNull(),
  provider: text("provider"),
  model: text("model"),
  usedCount: integer("used_count").notNull().default(0),
  lastUsedAt: integer("last_used_at"),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("adaptive_bank_user_source_question_unique").on(table.userId, table.sourceQuestionId),
  index("adaptive_bank_user_scope_difficulty_used_idx").on(table.userId, table.studySetId, table.difficulty, table.lastUsedAt),
  index("adaptive_bank_user_topic_difficulty_used_idx").on(table.userId, table.topicKey, table.difficulty, table.lastUsedAt),
]);

export const adaptiveAnswerEvents = sqliteTable("adaptive_answer_events", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  sessionId: text("session_id").notNull().references(() => adaptivePracticeSessions.id, { onDelete: "cascade" }),
  questionBankId: text("question_bank_id").references(() => adaptiveQuestionBank.id, { onDelete: "set null" }),
  clientAnswerKey: text("client_answer_key").notNull(),
  topicKey: text("topic_key").notNull(),
  topicTitle: text("topic_title").notNull(),
  studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
  lectureId: text("lecture_id").references(() => lectures.id, { onDelete: "set null" }),
  chapterId: text("chapter_id").references(() => lectureChapters.id, { onDelete: "set null" }),
  difficulty: text("difficulty", { enum: ["easy", "medium", "hard"] }).notNull(),
  result: text("result", { enum: ["correct", "incorrect", "skipped"] }).notNull(),
  hintUsed: integer("hint_used", { mode: "boolean" }).notNull().default(false),
  selectedIndex: integer("selected_index"),
  questionSnapshot: text("question_snapshot").notNull(),
  optionsJson: text("options_json").notNull(),
  correctIndex: integer("correct_index").notNull(),
  explanation: text("explanation").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("adaptive_answers_user_client_key_unique").on(table.userId, table.clientAnswerKey),
  index("adaptive_answers_user_created_idx").on(table.userId, table.createdAt),
  index("adaptive_answers_session_created_idx").on(table.sessionId, table.createdAt),
  index("adaptive_answers_user_topic_created_idx").on(table.userId, table.topicKey, table.createdAt),
]);

export const usageDailyCounters = sqliteTable("usage_daily_counters", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  usageDate: text("usage_date").notNull(),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  usedCount: integer("used_count").notNull().default(0),
  reservedCount: integer("reserved_count").notNull().default(0),
  transcriptionUsedCount: integer("transcription_used_count").notNull().default(0),
  transcriptionReservedCount: integer("transcription_reserved_count").notNull().default(0),
  lectureChatUsedCount: integer("lecture_chat_used_count").notNull().default(0),
  lectureChatReservedCount: integer("lecture_chat_reserved_count").notNull().default(0),
  adaptiveSessionUsedCount: integer("adaptive_session_used_count").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("usage_daily_actor_date_unique").on(table.actorKey, table.usageDate),
]);

export const usageMonthlyCounters = sqliteTable("usage_monthly_counters", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  usageMonth: text("usage_month").notNull(),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  transcriptionUsedSeconds: integer("transcription_used_seconds").notNull().default(0),
  transcriptionReservedSeconds: integer("transcription_reserved_seconds").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("usage_monthly_actor_month_unique").on(table.actorKey, table.usageMonth),
]);

export const adaptiveUsageRequests = sqliteTable("adaptive_usage_requests", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  clientRequestId: text("client_request_id").notNull(),
  usageDate: text("usage_date").notNull(),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  status: text("status", { enum: ["reserved", "succeeded", "failed"] }).notNull(),
  resourceId: text("resource_id"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("adaptive_usage_actor_client_unique").on(table.actorKey, table.clientRequestId),
  index("adaptive_usage_actor_date_idx").on(table.actorKey, table.usageDate),
]);

export const generationRateWindows = sqliteTable("generation_rate_windows", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  windowStart: integer("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("generation_rate_actor_window_unique").on(table.actorKey, table.windowStart),
]);

export const transcriptionRateWindows = sqliteTable("transcription_rate_windows", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  windowStart: integer("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("transcription_rate_actor_window_unique").on(table.actorKey, table.windowStart),
]);

export const usageAtomicGuards = sqliteTable("usage_atomic_guards", {
  id: text("id").primaryKey(),
  rateAllowed: integer("rate_allowed"),
  quotaAllowed: integer("quota_allowed"),
}, (table) => [
  check("usage_atomic_guards_rate_allowed", sql`${table.rateAllowed} IS NULL OR ${table.rateAllowed} = 1`),
  check("usage_atomic_guards_quota_allowed", sql`${table.quotaAllowed} IS NULL OR ${table.quotaAllowed} = 1`),
]);

export const transcriptionRequests = sqliteTable("transcription_requests", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  clientRequestId: text("client_request_id").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  dailyLimit: integer("daily_limit").notNull(),
  usageDate: text("usage_date").notNull(),
  status: text("status", { enum: ["reserved", "succeeded", "failed"] }).notNull(),
  segmentCount: integer("segment_count").notNull(),
  completedSegments: integer("completed_segments").notNull().default(0),
  activeSegmentIndex: integer("active_segment_index").notNull().default(-1),
  totalDurationSeconds: integer("total_duration_seconds").notNull(),
  totalAudioBytes: integer("total_audio_bytes").notNull().default(0),
  provider: text("provider"),
  model: text("model"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("transcription_requests_actor_client_unique").on(table.actorKey, table.clientRequestId),
  index("transcription_requests_actor_status_updated_idx").on(table.actorKey, table.status, table.updatedAt),
  index("transcription_requests_user_created_idx").on(table.userId, table.createdAt),
]);

export const transcriptionRequestSegments = sqliteTable("transcription_request_segments", {
  id: text("id").primaryKey(),
  requestId: text("request_id").notNull().references(() => transcriptionRequests.id, { onDelete: "cascade" }),
  segmentIndex: integer("segment_index").notNull(),
  durationSeconds: integer("duration_seconds").notNull(),
  audioBytes: integer("audio_bytes").notNull(),
  mimeType: text("mime_type").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("transcription_segments_request_index_unique").on(table.requestId, table.segmentIndex),
]);

export const transcriptionUsageEvents = sqliteTable("transcription_usage_events", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  requestId: text("request_id").notNull().references(() => transcriptionRequests.id),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  successful: integer("successful", { mode: "boolean" }).notNull().default(true),
  segmentCount: integer("segment_count").notNull(),
  durationSeconds: integer("duration_seconds").notNull(),
  audioBytes: integer("audio_bytes").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("transcription_usage_request_unique").on(table.requestId),
  index("transcription_usage_actor_created_idx").on(table.actorKey, table.createdAt),
  index("transcription_usage_user_created_idx").on(table.userId, table.createdAt),
]);

export const generationRequests = sqliteTable("generation_requests", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  clientRequestId: text("client_request_id").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  generationType: text("generation_type", { enum: ["flashcards", "quiz", "lecture-notes", "lecture-chapters", "study-tutor"] }).notNull(),
  sourceType: text("source_type", { enum: ["manual", "pdf", "ocr", "lecture"] }).notNull(),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  dailyLimit: integer("daily_limit").notNull(),
  rateLimit: integer("rate_limit").notNull(),
  rateWindowStart: integer("rate_window_start").notNull(),
  usageDate: text("usage_date").notNull(),
  status: text("status", { enum: ["reserved", "succeeded", "failed"] }).notNull(),
  chunkCount: integer("chunk_count").notNull().default(1),
  completedChunks: integer("completed_chunks").notNull().default(0),
  activeChunkIndex: integer("active_chunk_index").notNull().default(-1),
  internalAiRequests: integer("internal_ai_requests").notNull().default(0),
  generationSource: text("generation_source", { enum: ["pending", "ai", "smart-fallback", "mixed"] }).notNull().default("pending"),
  countsTowardQuota: integer("counts_toward_quota", { mode: "boolean" }).notNull().default(false),
  bonusCreditLedgerId: text("bonus_credit_ledger_id"),
  bonusCreditReserved: integer("bonus_credit_reserved", { mode: "boolean" }).notNull().default(false),
  pageCount: integer("page_count"),
  model: text("model"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("generation_requests_actor_client_unique").on(table.actorKey, table.clientRequestId),
  index("generation_requests_actor_status_updated_idx").on(table.actorKey, table.status, table.updatedAt),
  index("generation_requests_user_created_idx").on(table.userId, table.createdAt),
]);

export const generationRequestChunks = sqliteTable("generation_request_chunks", {
  id: text("id").primaryKey(),
  requestId: text("request_id").notNull().references(() => generationRequests.id, { onDelete: "cascade" }),
  chunkIndex: integer("chunk_index").notNull(),
  generationSource: text("generation_source", { enum: ["ai", "smart-fallback"] }).notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("generation_chunks_request_index_unique").on(table.requestId, table.chunkIndex),
]);

export const usageEvents = sqliteTable("usage_events", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  requestId: text("request_id").notNull().references(() => generationRequests.id),
  generationType: text("generation_type", { enum: ["flashcards", "quiz", "lecture-notes", "lecture-chapters", "study-tutor"] }).notNull(),
  sourceType: text("source_type", { enum: ["manual", "pdf", "ocr", "lecture"] }).notNull(),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  generationSource: text("generation_source", { enum: ["ai", "smart-fallback", "mixed"] }).notNull(),
  successful: integer("successful", { mode: "boolean" }).notNull().default(true),
  countsTowardQuota: integer("counts_toward_quota", { mode: "boolean" }).notNull().default(true),
  chunkCount: integer("chunk_count").notNull(),
  internalAiRequests: integer("internal_ai_requests").notNull().default(0),
  pageCount: integer("page_count"),
  model: text("model"),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("usage_events_request_unique").on(table.requestId),
  index("usage_events_actor_created_idx").on(table.actorKey, table.createdAt),
  index("usage_events_user_created_idx").on(table.userId, table.createdAt),
  index("usage_events_type_created_idx").on(table.generationType, table.createdAt),
]);

export const lectureChatRateWindows = sqliteTable("lecture_chat_rate_windows", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  windowStart: integer("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_chat_rate_actor_window_unique").on(table.actorKey, table.windowStart),
]);

export const lectureChatRequests = sqliteTable("lecture_chat_requests", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  clientRequestId: text("client_request_id").notNull(),
  conversationId: text("conversation_id").references(() => lectureConversations.id, { onDelete: "set null" }),
  responseMessageId: text("response_message_id"),
  userId: text("user_id"),
  guestId: text("guest_id"),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  dailyLimit: integer("daily_limit").notNull(),
  usageDate: text("usage_date").notNull(),
  status: text("status", { enum: ["reserved", "succeeded", "failed"] }).notNull(),
  provider: text("provider"),
  model: text("model"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_chat_requests_actor_client_unique").on(table.actorKey, table.clientRequestId),
  index("lecture_chat_requests_actor_status_updated_idx").on(table.actorKey, table.status, table.updatedAt),
  index("lecture_chat_requests_user_created_idx").on(table.userId, table.createdAt),
]);

export const lectureChatUsageEvents = sqliteTable("lecture_chat_usage_events", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  requestId: text("request_id").notNull().references(() => lectureChatRequests.id),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  provider: text("provider").notNull(),
  model: text("model"),
  countsTowardQuota: integer("counts_toward_quota", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("lecture_chat_usage_request_unique").on(table.requestId),
  index("lecture_chat_usage_actor_created_idx").on(table.actorKey, table.createdAt),
  index("lecture_chat_usage_user_created_idx").on(table.userId, table.createdAt),
]);

export const subscriptions = sqliteTable("subscriptions", {
  userId: text("user_id").primaryKey(),
  plan: text("plan", { enum: ["free", "pro"] }).notNull().default("free"),
  status: text("status", { enum: ["active", "trialing", "past_due", "canceled", "incomplete", "expired"] }).notNull().default("active"),
  provider: text("provider"),
  providerCustomerId: text("provider_customer_id"),
  providerSubscriptionId: text("provider_subscription_id"),
  priceId: text("price_id"),
  billingInterval: text("billing_interval", { enum: ["monthly", "yearly"] }),
  cancelAtPeriodEnd: integer("cancel_at_period_end", { mode: "boolean" }).notNull().default(false),
  currentPeriodStart: integer("current_period_start"),
  currentPeriodEnd: integer("current_period_end"),
  providerStateUpdatedAt: integer("provider_state_updated_at").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("subscriptions_provider_customer_unique").on(table.provider, table.providerCustomerId),
  uniqueIndex("subscriptions_provider_subscription_unique").on(table.provider, table.providerSubscriptionId),
  index("subscriptions_plan_status_idx").on(table.plan, table.status),
]);

export const billingCheckoutRequests = sqliteTable("billing_checkout_requests", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  clientRequestId: text("client_request_id").notNull(),
  provider: text("provider").notNull(),
  providerSessionId: text("provider_session_id"),
  billingInterval: text("billing_interval", { enum: ["monthly", "yearly"] }).notNull(),
  source: text("source").notNull(),
  returnPath: text("return_path").notNull(),
  status: text("status", { enum: ["creating", "open", "completed", "expired"] }).notNull(),
  checkoutUrl: text("checkout_url"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("billing_checkout_user_client_unique").on(table.userId, table.clientRequestId),
  uniqueIndex("billing_checkout_provider_session_unique").on(table.provider, table.providerSessionId),
  index("billing_checkout_user_created_idx").on(table.userId, table.createdAt),
]);

export const billingCheckoutRateWindows = sqliteTable("billing_checkout_rate_windows", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  windowStart: integer("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("billing_checkout_rate_user_window_unique").on(table.userId, table.windowStart),
  index("billing_checkout_rate_updated_idx").on(table.updatedAt),
]);

export const billingWebhookEvents = sqliteTable("billing_webhook_events", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  providerEventId: text("provider_event_id").notNull(),
  eventType: text("event_type").notNull(),
  userId: text("user_id"),
  status: text("status", { enum: ["processed", "ignored"] }).notNull(),
  providerEventCreatedAt: integer("provider_event_created_at").notNull().default(0),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("billing_webhook_provider_event_unique").on(table.provider, table.providerEventId),
  index("billing_webhook_user_created_idx").on(table.userId, table.createdAt),
]);

export const onboardingProfiles = sqliteTable("onboarding_profiles", {
  userId: text("user_id").primaryKey(),
  studyLevel: text("study_level", { enum: ["school", "university", "competitive-exam", "certification", "other"] }),
  subject: text("subject"),
  dismissed: integer("dismissed", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const productEvents = sqliteTable("product_events", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  eventName: text("event_name", { enum: [
    "onboarding_started",
    "source_selected",
    "first_source_added",
    "first_generation_started",
    "first_generation_completed",
    "first_study_session_started",
    "first_study_session_completed",
    "first_value_reached",
    "signup_prompt_shown",
    "signup_completed_after_value",
    "limit_warning_shown",
    "limit_reached",
    "upgrade_cta_clicked",
    "plan_comparison_viewed",
    "pricing_viewed",
    "upgrade_clicked",
    "checkout_started",
    "checkout_returned",
    "subscription_activated",
    "subscription_canceled",
    "today_viewed",
    "start_studying_clicked",
    "daily_review_started",
    "daily_review_completed",
    "continue_studying_clicked",
    "weak_topic_review_started",
    "mistake_review_started",
    "done_for_today",
    "returning_user_opened",
    "reminder_eligible",
    "reminder_sent",
    "reminder_suppressed",
    "reminder_opened",
    "notification_settings_updated",
    "email_reminders_enabled",
    "email_reminders_disabled",
  ] }).notNull(),
  sourceType: text("source_type", { enum: ["manual", "pdf", "ocr", "lecture", "sample"] }),
  studyMode: text("study_mode", { enum: ["flashcards", "quiz", "lecture-notes", "transcription"] }),
  plan: text("plan", { enum: ["guest", "free", "pro"] }),
  eventContext: text("event_context", { enum: ["generation_limit", "tutor_limit", "transcription_limit", "lecture_limit", "pdf_limit", "adaptive_limit", "plans_page", "pricing_page", "account_page", "checkout_return", "billing_portal", "dashboard", "today_dashboard", "due_reviews", "study_plan", "weak_topic", "mistakes", "unfinished_study", "exam_preparation", "caught_up", "notification_settings", "due_review_reminder", "study_plan_reminder", "exam_reminder", "mistake_reminder", "weak_topic_reminder", "inactivity_reminder", "weekly_summary", "none"] }),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("product_events_actor_name_unique").on(table.actorKey, table.eventName),
  index("product_events_user_created_idx").on(table.userId, table.createdAt),
]);

// Phase 4G canonical product analytics store. This is intentionally separate
// from the legacy onboarding milestone table above: canonical events are
// append-only, repeatable, environment-scoped, and contain only allowlisted
// metadata.
export const analyticsEvents = sqliteTable("analytics_events", {
  id: text("id").primaryKey(),
  dedupeKey: text("dedupe_key").notNull(),
  actorKey: text("actor_key").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  eventName: text("event_name").notNull(),
  eventVersion: integer("event_version").notNull().default(1),
  eventSource: text("event_source", { enum: ["client", "server"] }).notNull(),
  environment: text("environment", { enum: ["development", "preview", "production"] }).notNull(),
  plan: text("plan", { enum: ["guest", "free", "pro"] }),
  sourceType: text("source_type", { enum: ["manual_notes", "pdf", "ocr_pdf", "lecture", "sample"] }),
  generationType: text("generation_type", { enum: ["flashcards", "quiz", "lecture_notes", "lecture_chapters", "transcription", "adaptive_questions"] }),
  propertiesJson: text("properties_json").notNull().default("{}"),
  occurredAt: integer("occurred_at").notNull(),
  receivedAt: integer("received_at").notNull(),
}, (table) => [
  uniqueIndex("analytics_events_dedupe_unique").on(table.dedupeKey),
  index("analytics_events_name_time_idx").on(table.environment, table.eventName, table.occurredAt),
  index("analytics_events_user_time_idx").on(table.userId, table.occurredAt),
  index("analytics_events_actor_time_idx").on(table.actorKey, table.occurredAt),
]);

export const analyticsIdentityLinks = sqliteTable("analytics_identity_links", {
  guestId: text("guest_id").primaryKey(),
  userId: text("user_id").notNull(),
  linkedAt: integer("linked_at").notNull(),
}, (table) => [
  index("analytics_identity_links_user_idx").on(table.userId, table.linkedAt),
]);

export const experimentAssignments = sqliteTable("experiment_assignments", {
  id: text("id").primaryKey(),
  experimentId: text("experiment_id").notNull(),
  experimentKey: text("experiment_key").notNull(),
  actorKey: text("actor_key").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  variant: text("variant").notNull(),
  assignedAt: integer("assigned_at").notNull(),
  exposedAt: integer("exposed_at"),
  surface: text("surface"),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("experiment_assignments_identity_unique").on(table.experimentId, table.actorKey),
  index("experiment_assignments_user_idx").on(table.userId, table.experimentId),
  index("experiment_assignments_guest_idx").on(table.guestId, table.experimentId),
  index("experiment_assignments_exposure_idx").on(table.experimentId, table.variant, table.exposedAt),
]);

export const referralProfiles = sqliteTable("referral_profiles", {
  userId: text("user_id").primaryKey(),
  referralCode: text("referral_code").notNull(),
  accountEmailHash: text("account_email_hash").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("referral_profiles_code_unique").on(table.referralCode),
]);

export const referrals = sqliteTable("referrals", {
  id: text("id").primaryKey(),
  referrerUserId: text("referrer_user_id").notNull(),
  referredUserId: text("referred_user_id").notNull(),
  referralCode: text("referral_code").notNull(),
  status: text("status", { enum: ["pending", "qualified", "rewarded", "rejected"] }).notNull().default("pending"),
  attributedAt: integer("attributed_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  qualifiedAt: integer("qualified_at"),
  rewardedAt: integer("rewarded_at"),
  rejectionReason: text("rejection_reason"),
  rewardToken: text("reward_token"),
  referrerRewardAmount: integer("referrer_reward_amount").notNull().default(0),
  referredRewardAmount: integer("referred_reward_amount").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("referrals_referred_user_unique").on(table.referredUserId),
  index("referrals_referrer_status_created_idx").on(table.referrerUserId, table.status, table.createdAt),
]);

export const usageCreditLedger = sqliteTable("usage_credit_ledger", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  source: text("source", { enum: ["referral"] }).notNull(),
  referralId: text("referral_id").notNull(),
  rewardRole: text("reward_role", { enum: ["referrer", "referred"] }).notNull(),
  amount: integer("amount").notNull(),
  remainingAmount: integer("remaining_amount").notNull(),
  reservedAmount: integer("reserved_amount").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("usage_credit_ledger_referral_role_unique").on(table.referralId, table.rewardRole),
  index("usage_credit_ledger_user_balance_idx").on(table.userId, table.remainingAmount, table.createdAt),
  check("usage_credit_ledger_non_negative", sql`${table.amount} >= 0 AND ${table.remainingAmount} >= 0 AND ${table.reservedAmount} >= 0 AND ${table.reservedAmount} <= ${table.remainingAmount}`),
]);

export const referralMonthlyRewards = sqliteTable("referral_monthly_rewards", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  usageMonth: text("usage_month").notNull(),
  rewardCount: integer("reward_count").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("referral_monthly_rewards_user_month_unique").on(table.userId, table.usageMonth),
]);

export const referralOperationGuards = sqliteTable("referral_operation_guards", {
  id: text("id").primaryKey(),
  qualificationAllowed: integer("qualification_allowed").notNull().default(0),
  referrerRewardAllowed: integer("referrer_reward_allowed").notNull().default(0),
});

export const referralRateWindows = sqliteTable("referral_rate_windows", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  action: text("action").notNull(),
  windowStart: integer("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("referral_rate_actor_action_window_unique").on(table.actorKey, table.action, table.windowStart),
]);

export const referralAnalyticsEvents = sqliteTable("referral_analytics_events", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  userId: text("user_id"),
  referralId: text("referral_id"),
  eventName: text("event_name", { enum: ["referral_page_viewed", "referral_link_copied", "referral_link_shared", "referral_signup", "referral_qualified", "referral_reward_granted"] }).notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("referral_analytics_dedupe_unique").on(table.dedupeKey),
  index("referral_analytics_event_created_idx").on(table.eventName, table.createdAt),
]);

export const notificationPreferences = sqliteTable("notification_preferences", {
  userId: text("user_id").primaryKey(),
  accountEmail: text("account_email"),
  paused: integer("paused", { mode: "boolean" }).notNull().default(false),
  inAppEnabled: integer("in_app_enabled", { mode: "boolean" }).notNull().default(true),
  emailEnabled: integer("email_enabled", { mode: "boolean" }).notNull().default(false),
  dueReviewEnabled: integer("due_review_enabled", { mode: "boolean" }).notNull().default(true),
  studyPlanEnabled: integer("study_plan_enabled", { mode: "boolean" }).notNull().default(true),
  examReminderEnabled: integer("exam_reminder_enabled", { mode: "boolean" }).notNull().default(true),
  mistakeReviewEnabled: integer("mistake_review_enabled", { mode: "boolean" }).notNull().default(true),
  weeklySummaryEnabled: integer("weekly_summary_enabled", { mode: "boolean" }).notNull().default(false),
  quietHoursEnabled: integer("quiet_hours_enabled", { mode: "boolean" }).notNull().default(true),
  quietHoursStart: text("quiet_hours_start").notNull().default("22:00"),
  quietHoursEnd: text("quiet_hours_end").notNull().default("07:00"),
  preferredReminderTime: text("preferred_reminder_time").notNull().default("08:00"),
  timezone: text("timezone").notNull().default("UTC"),
  timezoneOffsetMinutes: integer("timezone_offset_minutes").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("notification_preferences_email_due_idx").on(table.emailEnabled, table.paused, table.updatedAt),
]);

export const notificationDayStates = sqliteTable("notification_day_states", {
  userId: text("user_id").notNull(),
  localDate: text("local_date").notNull(),
  doneForToday: integer("done_for_today", { mode: "boolean" }).notNull().default(true),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("notification_day_states_user_date_unique").on(table.userId, table.localDate),
]);

export const inAppNotifications = sqliteTable("in_app_notifications", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  type: text("type", { enum: ["due_review", "study_plan", "exam", "mistake_review", "weak_topic", "inactivity", "weekly_progress", "referral_reward"] }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  actionLabel: text("action_label").notNull(),
  actionHref: text("action_href").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  readAt: integer("read_at"),
  dismissedAt: integer("dismissed_at"),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [
  uniqueIndex("in_app_notifications_dedupe_unique").on(table.dedupeKey),
  index("in_app_notifications_user_expiry_idx").on(table.userId, table.expiresAt),
]);

export const notificationDeliveries = sqliteTable("notification_deliveries", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  type: text("type").notNull(),
  channel: text("channel", { enum: ["email", "in_app"] }).notNull(),
  localDate: text("local_date").notNull(),
  scheduledFor: integer("scheduled_for").notNull(),
  sentAt: integer("sent_at"),
  status: text("status", { enum: ["pending", "sent", "failed", "suppressed"] }).notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: integer("next_attempt_at"),
  providerMessageId: text("provider_message_id"),
  providerErrorCode: text("provider_error_code"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("notification_deliveries_dedupe_unique").on(table.dedupeKey),
  index("notification_deliveries_user_date_idx").on(table.userId, table.localDate, table.channel, table.status),
  index("notification_deliveries_retry_idx").on(table.status, table.nextAttemptAt),
]);
