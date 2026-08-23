CREATE TABLE `lecture_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`lecture_id` text NOT NULL,
	`user_id` text NOT NULL,
	`notes_depth` text NOT NULL,
	`subject` text NOT NULL,
	`exam_type` text NOT NULL,
	`include_buddy_examples` integer DEFAULT false NOT NULL,
	`notes_json` text NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_notes_lecture_unique` ON `lecture_notes` (`lecture_id`);--> statement-breakpoint
CREATE INDEX `lecture_notes_user_updated_idx` ON `lecture_notes` (`user_id`,`updated_at`);