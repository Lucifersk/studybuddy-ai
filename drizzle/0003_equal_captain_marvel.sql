CREATE TABLE `flashcard_review_events` (
	`id` text PRIMARY KEY NOT NULL,
	`flashcard_id` text NOT NULL,
	`user_id` text NOT NULL,
	`client_review_key` text NOT NULL,
	`rating` text NOT NULL,
	`previous_interval_days` integer NOT NULL,
	`new_interval_days` integer NOT NULL,
	`reviewed_at` integer NOT NULL,
	FOREIGN KEY (`flashcard_id`) REFERENCES `flashcards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_events_user_key_unique` ON `flashcard_review_events` (`user_id`,`client_review_key`);--> statement-breakpoint
CREATE INDEX `review_events_user_reviewed_idx` ON `flashcard_review_events` (`user_id`,`reviewed_at`);--> statement-breakpoint
CREATE INDEX `review_events_card_reviewed_idx` ON `flashcard_review_events` (`flashcard_id`,`reviewed_at`);--> statement-breakpoint
CREATE TABLE `flashcard_review_states` (
	`flashcard_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`ease_factor` real DEFAULT 2.5 NOT NULL,
	`interval_days` integer DEFAULT 0 NOT NULL,
	`repetitions` integer DEFAULT 0 NOT NULL,
	`last_reviewed_at` integer,
	`next_review_at` integer,
	`total_reviews` integer DEFAULT 0 NOT NULL,
	`correct_reviews` integer DEFAULT 0 NOT NULL,
	`incorrect_reviews` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`flashcard_id`) REFERENCES `flashcards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `review_states_user_due_idx` ON `flashcard_review_states` (`user_id`,`next_review_at`);--> statement-breakpoint
CREATE INDEX `review_states_user_status_created_idx` ON `flashcard_review_states` (`user_id`,`status`,`created_at`);--> statement-breakpoint
INSERT INTO `flashcard_review_states` (
	`flashcard_id`, `user_id`, `status`, `ease_factor`, `interval_days`, `repetitions`,
	`last_reviewed_at`, `next_review_at`, `total_reviews`, `correct_reviews`, `incorrect_reviews`,
	`created_at`, `updated_at`
)
SELECT
	f.`id`, s.`user_id`, 'new', 2.5, 0, 0,
	NULL, NULL, 0, 0, 0,
	f.`created_at`, f.`created_at`
FROM `flashcards` f
INNER JOIN `study_sets` s ON s.`id` = f.`study_set_id`;--> statement-breakpoint
PRAGMA optimize;
