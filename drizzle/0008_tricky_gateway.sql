CREATE TABLE `lecture_study_sets` (
	`lecture_id` text PRIMARY KEY NOT NULL,
	`study_set_id` text NOT NULL,
	`user_id` text NOT NULL,
	`focus` text DEFAULT 'balanced' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_study_sets_study_set_unique` ON `lecture_study_sets` (`study_set_id`);--> statement-breakpoint
CREATE INDEX `lecture_study_sets_user_updated_idx` ON `lecture_study_sets` (`user_id`,`updated_at`);