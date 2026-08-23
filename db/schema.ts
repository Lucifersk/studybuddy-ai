import { sql } from "drizzle-orm";
import { check, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const studySets = sqliteTable("study_sets", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  clientSaveKey: text("client_save_key").notNull(),
  title: text("title").notNull(),
  sourceType: text("source_type", { enum: ["manual", "pdf"] }).notNull(),
  sourceText: text("source_text").notNull(),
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

export const usageDailyCounters = sqliteTable("usage_daily_counters", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  usageDate: text("usage_date").notNull(),
  plan: text("plan", { enum: ["guest", "free", "pro"] }).notNull(),
  usedCount: integer("used_count").notNull().default(0),
  reservedCount: integer("reserved_count").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("usage_daily_actor_date_unique").on(table.actorKey, table.usageDate),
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

export const usageAtomicGuards = sqliteTable("usage_atomic_guards", {
  id: text("id").primaryKey(),
  rateAllowed: integer("rate_allowed"),
  quotaAllowed: integer("quota_allowed"),
}, (table) => [
  check("usage_atomic_guards_rate_allowed", sql`${table.rateAllowed} IS NULL OR ${table.rateAllowed} = 1`),
  check("usage_atomic_guards_quota_allowed", sql`${table.quotaAllowed} IS NULL OR ${table.quotaAllowed} = 1`),
]);

export const generationRequests = sqliteTable("generation_requests", {
  id: text("id").primaryKey(),
  actorKey: text("actor_key").notNull(),
  clientRequestId: text("client_request_id").notNull(),
  userId: text("user_id"),
  guestId: text("guest_id"),
  generationType: text("generation_type", { enum: ["flashcards", "quiz"] }).notNull(),
  sourceType: text("source_type", { enum: ["manual", "pdf", "ocr"] }).notNull(),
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
  generationType: text("generation_type", { enum: ["flashcards", "quiz"] }).notNull(),
  sourceType: text("source_type", { enum: ["manual", "pdf", "ocr"] }).notNull(),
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

export const subscriptions = sqliteTable("subscriptions", {
  userId: text("user_id").primaryKey(),
  plan: text("plan", { enum: ["free", "pro"] }).notNull().default("free"),
  status: text("status", { enum: ["active", "trialing", "past_due", "canceled"] }).notNull().default("active"),
  provider: text("provider"),
  providerCustomerId: text("provider_customer_id"),
  providerSubscriptionId: text("provider_subscription_id"),
  currentPeriodStart: integer("current_period_start"),
  currentPeriodEnd: integer("current_period_end"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  uniqueIndex("subscriptions_provider_customer_unique").on(table.provider, table.providerCustomerId),
  uniqueIndex("subscriptions_provider_subscription_unique").on(table.provider, table.providerSubscriptionId),
  index("subscriptions_plan_status_idx").on(table.plan, table.status),
]);
