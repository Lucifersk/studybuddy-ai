CREATE TABLE `in_app_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`action_label` text NOT NULL,
	`action_href` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`read_at` integer,
	`dismissed_at` integer,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `in_app_notifications_dedupe_unique` ON `in_app_notifications` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `in_app_notifications_user_expiry_idx` ON `in_app_notifications` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE TABLE `notification_day_states` (
	`user_id` text NOT NULL,
	`local_date` text NOT NULL,
	`done_for_today` integer DEFAULT true NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_day_states_user_date_unique` ON `notification_day_states` (`user_id`,`local_date`);--> statement-breakpoint
CREATE TABLE `notification_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`channel` text NOT NULL,
	`local_date` text NOT NULL,
	`scheduled_for` integer NOT NULL,
	`sent_at` integer,
	`status` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer,
	`provider_message_id` text,
	`provider_error_code` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_deliveries_dedupe_unique` ON `notification_deliveries` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `notification_deliveries_user_date_idx` ON `notification_deliveries` (`user_id`,`local_date`,`channel`,`status`);--> statement-breakpoint
CREATE INDEX `notification_deliveries_retry_idx` ON `notification_deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `notification_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`account_email` text,
	`paused` integer DEFAULT false NOT NULL,
	`in_app_enabled` integer DEFAULT true NOT NULL,
	`email_enabled` integer DEFAULT false NOT NULL,
	`due_review_enabled` integer DEFAULT true NOT NULL,
	`study_plan_enabled` integer DEFAULT true NOT NULL,
	`exam_reminder_enabled` integer DEFAULT true NOT NULL,
	`mistake_review_enabled` integer DEFAULT true NOT NULL,
	`weekly_summary_enabled` integer DEFAULT false NOT NULL,
	`quiet_hours_enabled` integer DEFAULT true NOT NULL,
	`quiet_hours_start` text DEFAULT '22:00' NOT NULL,
	`quiet_hours_end` text DEFAULT '07:00' NOT NULL,
	`preferred_reminder_time` text DEFAULT '08:00' NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`timezone_offset_minutes` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `notification_preferences_email_due_idx` ON `notification_preferences` (`email_enabled`,`paused`,`updated_at`);--> statement-breakpoint
PRAGMA optimize;
