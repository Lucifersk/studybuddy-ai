CREATE TABLE `mistake_backfills` (
	`user_id` text PRIMARY KEY NOT NULL,
	`cutoff_at` integer NOT NULL,
	`completed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mistake_records` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`study_set_id` text,
	`lecture_id` text,
	`chapter_id` text,
	`source_question_id` text,
	`source_flashcard_id` text,
	`source_conversation_id` text,
	`topic_key` text NOT NULL,
	`topic_title` text NOT NULL,
	`source_type` text NOT NULL,
	`prompt` text NOT NULL,
	`user_answer` text,
	`correct_answer` text,
	`explanation` text,
	`difficulty` text,
	`status` text DEFAULT 'unresolved' NOT NULL,
	`mistake_count` integer DEFAULT 1 NOT NULL,
	`successful_review_count` integer DEFAULT 0 NOT NULL,
	`successful_streak` integer DEFAULT 0 NOT NULL,
	`confused_review_count` integer DEFAULT 0 NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`next_review_at` integer,
	`resolved_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_question_id`) REFERENCES `quiz_questions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_flashcard_id`) REFERENCES `flashcards`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_conversation_id`) REFERENCES `lecture_conversations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mistake_records_user_dedupe_unique` ON `mistake_records` (`user_id`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `mistake_records_user_status_seen_idx` ON `mistake_records` (`user_id`,`status`,`last_seen_at`);--> statement-breakpoint
CREATE INDEX `mistake_records_user_source_seen_idx` ON `mistake_records` (`user_id`,`source_type`,`last_seen_at`);--> statement-breakpoint
CREATE INDEX `mistake_records_user_topic_status_idx` ON `mistake_records` (`user_id`,`topic_key`,`status`);--> statement-breakpoint
CREATE TABLE `mistake_review_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`mistake_id` text NOT NULL,
	`client_review_key` text NOT NULL,
	`rating` text NOT NULL,
	`previous_status` text NOT NULL,
	`new_status` text NOT NULL,
	`reviewed_at` integer NOT NULL,
	FOREIGN KEY (`mistake_id`) REFERENCES `mistake_records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mistake_reviews_user_client_unique` ON `mistake_review_events` (`user_id`,`client_review_key`);--> statement-breakpoint
CREATE INDEX `mistake_reviews_mistake_reviewed_idx` ON `mistake_review_events` (`mistake_id`,`reviewed_at`);
--> statement-breakpoint
PRAGMA optimize;
