CREATE TABLE `topic_learning_signals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`study_set_id` text,
	`lecture_id` text,
	`chapter_id` text,
	`source_type` text NOT NULL,
	`outcome` text NOT NULL,
	`weight` real DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `topic_learning_signals_user_created_idx` ON `topic_learning_signals` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `topic_learning_signals_user_chapter_created_idx` ON `topic_learning_signals` (`user_id`,`chapter_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `topic_learning_signals_user_study_set_created_idx` ON `topic_learning_signals` (`user_id`,`study_set_id`,`created_at`);--> statement-breakpoint
PRAGMA optimize;
