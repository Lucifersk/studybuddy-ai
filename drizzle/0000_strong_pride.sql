CREATE TABLE `flashcards` (
	`id` text PRIMARY KEY NOT NULL,
	`study_set_id` text NOT NULL,
	`question` text NOT NULL,
	`answer` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `flashcards_set_position_unique` ON `flashcards` (`study_set_id`,`position`);--> statement-breakpoint
CREATE TABLE `quiz_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`attempt_id` text NOT NULL,
	`question_id` text NOT NULL,
	`selected_index` integer NOT NULL,
	`was_correct` integer NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `quiz_attempts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `quiz_questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_answers_attempt_question_unique` ON `quiz_answers` (`attempt_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `quiz_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`study_set_id` text NOT NULL,
	`user_id` text NOT NULL,
	`client_attempt_key` text NOT NULL,
	`score` integer NOT NULL,
	`total_questions` integer NOT NULL,
	`percentage` integer NOT NULL,
	`completed_at` integer NOT NULL,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_attempts_user_key_unique` ON `quiz_attempts` (`user_id`,`client_attempt_key`);--> statement-breakpoint
CREATE INDEX `quiz_attempts_user_completed_idx` ON `quiz_attempts` (`user_id`,`completed_at`);--> statement-breakpoint
CREATE INDEX `quiz_attempts_set_completed_idx` ON `quiz_attempts` (`study_set_id`,`completed_at`);--> statement-breakpoint
CREATE TABLE `quiz_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`study_set_id` text NOT NULL,
	`question` text NOT NULL,
	`options_json` text NOT NULL,
	`correct_index` integer NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_questions_set_position_unique` ON `quiz_questions` (`study_set_id`,`position`);--> statement-breakpoint
CREATE TABLE `study_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`client_save_key` text NOT NULL,
	`title` text NOT NULL,
	`source_type` text NOT NULL,
	`source_text` text NOT NULL,
	`source_file_name` text,
	`source_page_count` integer,
	`source_word_count` integer NOT NULL,
	`pdf_study_mode` text,
	`selected_page_start` integer,
	`selected_page_end` integer,
	`studied_word_count` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `study_sets_user_save_key_unique` ON `study_sets` (`user_id`,`client_save_key`);--> statement-breakpoint
CREATE INDEX `study_sets_user_updated_idx` ON `study_sets` (`user_id`,`updated_at`);