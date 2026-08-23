CREATE TABLE `chapter_study_sets` (
	`chapter_id` text PRIMARY KEY NOT NULL,
	`study_set_id` text NOT NULL,
	`lecture_id` text NOT NULL,
	`user_id` text NOT NULL,
	`focus` text DEFAULT 'balanced' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chapter_study_sets_study_set_unique` ON `chapter_study_sets` (`study_set_id`);--> statement-breakpoint
CREATE INDEX `chapter_study_sets_user_lecture_idx` ON `chapter_study_sets` (`user_id`,`lecture_id`);--> statement-breakpoint
CREATE TABLE `lecture_chapter_versions` (
	`lecture_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_transcript_hash` text NOT NULL,
	`source_transcript_updated_at` integer NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lecture_chapter_versions_user_updated_idx` ON `lecture_chapter_versions` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `lecture_chapters` (
	`id` text PRIMARY KEY NOT NULL,
	`lecture_id` text NOT NULL,
	`user_id` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`start_time_seconds` integer,
	`end_time_seconds` integer,
	`start_text_offset` integer NOT NULL,
	`end_text_offset` integer NOT NULL,
	`key_concepts_json` text NOT NULL,
	`study_relevant` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_chapters_lecture_position_unique` ON `lecture_chapters` (`lecture_id`,`position`);--> statement-breakpoint
CREATE INDEX `lecture_chapters_user_lecture_idx` ON `lecture_chapters` (`user_id`,`lecture_id`);--> statement-breakpoint
CREATE TABLE `lecture_transcript_segments` (
	`id` text PRIMARY KEY NOT NULL,
	`lecture_id` text NOT NULL,
	`user_id` text NOT NULL,
	`position` integer NOT NULL,
	`text` text NOT NULL,
	`start_time_seconds` integer NOT NULL,
	`end_time_seconds` integer NOT NULL,
	`start_text_offset` integer NOT NULL,
	`end_text_offset` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_segments_lecture_position_unique` ON `lecture_transcript_segments` (`lecture_id`,`position`);--> statement-breakpoint
CREATE INDEX `lecture_segments_user_lecture_idx` ON `lecture_transcript_segments` (`user_id`,`lecture_id`);