CREATE TABLE `study_plan_days` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`user_id` text NOT NULL,
	`plan_date` text NOT NULL,
	`available_minutes` integer NOT NULL,
	`status` text DEFAULT 'upcoming' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `study_plan_days_plan_date_unique` ON `study_plan_days` (`plan_id`,`plan_date`);--> statement-breakpoint
CREATE INDEX `study_plan_days_user_date_status_idx` ON `study_plan_days` (`user_id`,`plan_date`,`status`);--> statement-breakpoint
CREATE TABLE `study_plan_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_day_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`user_id` text NOT NULL,
	`task_type` text NOT NULL,
	`title` text NOT NULL,
	`reason` text NOT NULL,
	`estimated_minutes` integer NOT NULL,
	`priority` real NOT NULL,
	`study_set_id` text,
	`lecture_id` text,
	`chapter_id` text,
	`topic_key` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`plan_day_id`) REFERENCES `study_plan_days`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `study_plan_tasks_user_plan_status_idx` ON `study_plan_tasks` (`user_id`,`plan_id`,`status`);--> statement-breakpoint
CREATE INDEX `study_plan_tasks_user_study_set_status_idx` ON `study_plan_tasks` (`user_id`,`study_set_id`,`status`);--> statement-breakpoint
CREATE INDEX `study_plan_tasks_user_lecture_status_idx` ON `study_plan_tasks` (`user_id`,`lecture_id`,`status`);--> statement-breakpoint
CREATE TABLE `study_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`mode` text NOT NULL,
	`exam_date` text,
	`status` text DEFAULT 'active' NOT NULL,
	`default_daily_minutes` integer NOT NULL,
	`weekly_availability_json` text NOT NULL,
	`selected_study_set_ids_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `study_plans_user_status_updated_idx` ON `study_plans` (`user_id`,`status`,`updated_at`);
--> statement-breakpoint
PRAGMA optimize;
