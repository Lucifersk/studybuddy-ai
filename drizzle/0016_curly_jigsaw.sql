CREATE TABLE `usage_monthly_counters` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`usage_month` text NOT NULL,
	`plan` text NOT NULL,
	`transcription_used_seconds` integer DEFAULT 0 NOT NULL,
	`transcription_reserved_seconds` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usage_monthly_actor_month_unique` ON `usage_monthly_counters` (`actor_key`,`usage_month`);--> statement-breakpoint
ALTER TABLE `product_events` ADD `plan` text;--> statement-breakpoint
ALTER TABLE `product_events` ADD `event_context` text;--> statement-breakpoint
ALTER TABLE `usage_daily_counters` ADD `adaptive_session_used_count` integer DEFAULT 0 NOT NULL;