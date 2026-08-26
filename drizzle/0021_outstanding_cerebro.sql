CREATE TABLE `analytics_events` (
	`id` text PRIMARY KEY NOT NULL,
	`dedupe_key` text NOT NULL,
	`actor_key` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`event_name` text NOT NULL,
	`event_version` integer DEFAULT 1 NOT NULL,
	`event_source` text NOT NULL,
	`environment` text NOT NULL,
	`plan` text,
	`source_type` text,
	`generation_type` text,
	`properties_json` text DEFAULT '{}' NOT NULL,
	`occurred_at` integer NOT NULL,
	`received_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_events_dedupe_unique` ON `analytics_events` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `analytics_events_name_time_idx` ON `analytics_events` (`environment`,`event_name`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `analytics_events_user_time_idx` ON `analytics_events` (`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `analytics_events_actor_time_idx` ON `analytics_events` (`actor_key`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `analytics_identity_links` (
	`guest_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`linked_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `analytics_identity_links_user_idx` ON `analytics_identity_links` (`user_id`,`linked_at`);
--> statement-breakpoint
PRAGMA optimize;
