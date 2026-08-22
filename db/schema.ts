import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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
