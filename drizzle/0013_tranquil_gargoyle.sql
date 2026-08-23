CREATE TABLE `adaptive_answer_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`question_bank_id` text,
	`client_answer_key` text NOT NULL,
	`topic_key` text NOT NULL,
	`topic_title` text NOT NULL,
	`study_set_id` text,
	`lecture_id` text,
	`chapter_id` text,
	`difficulty` text NOT NULL,
	`result` text NOT NULL,
	`hint_used` integer DEFAULT false NOT NULL,
	`selected_index` integer,
	`question_snapshot` text NOT NULL,
	`options_json` text NOT NULL,
	`correct_index` integer NOT NULL,
	`explanation` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `adaptive_practice_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_bank_id`) REFERENCES `adaptive_question_bank`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `adaptive_answers_user_client_key_unique` ON `adaptive_answer_events` (`user_id`,`client_answer_key`);--> statement-breakpoint
CREATE INDEX `adaptive_answers_user_created_idx` ON `adaptive_answer_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `adaptive_answers_session_created_idx` ON `adaptive_answer_events` (`session_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `adaptive_answers_user_topic_created_idx` ON `adaptive_answer_events` (`user_id`,`topic_key`,`created_at`);--> statement-breakpoint
CREATE TABLE `adaptive_practice_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`scope_type` text NOT NULL,
	`study_set_id` text,
	`lecture_id` text,
	`chapter_id` text,
	`topic_key` text,
	`target_question_count` integer NOT NULL,
	`starting_difficulty` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`plan_task_id` text,
	`started_at` integer NOT NULL,
	`completed_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`plan_task_id`) REFERENCES `study_plan_tasks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `adaptive_sessions_user_status_updated_idx` ON `adaptive_practice_sessions` (`user_id`,`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `adaptive_sessions_user_scope_updated_idx` ON `adaptive_practice_sessions` (`user_id`,`scope_type`,`updated_at`);--> statement-breakpoint
CREATE TABLE `adaptive_question_bank` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_question_id` text,
	`study_set_id` text,
	`lecture_id` text,
	`chapter_id` text,
	`topic_key` text NOT NULL,
	`topic_title` text NOT NULL,
	`difficulty` text NOT NULL,
	`question` text NOT NULL,
	`normalized_question` text NOT NULL,
	`options_json` text NOT NULL,
	`correct_index` integer NOT NULL,
	`explanation` text NOT NULL,
	`hint` text NOT NULL,
	`source_type` text NOT NULL,
	`provider` text,
	`model` text,
	`used_count` integer DEFAULT 0 NOT NULL,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`source_question_id`) REFERENCES `quiz_questions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `adaptive_bank_user_source_question_unique` ON `adaptive_question_bank` (`user_id`,`source_question_id`);--> statement-breakpoint
CREATE INDEX `adaptive_bank_user_scope_difficulty_used_idx` ON `adaptive_question_bank` (`user_id`,`study_set_id`,`difficulty`,`last_used_at`);--> statement-breakpoint
CREATE INDEX `adaptive_bank_user_topic_difficulty_used_idx` ON `adaptive_question_bank` (`user_id`,`topic_key`,`difficulty`,`last_used_at`);--> statement-breakpoint
PRAGMA optimize;
