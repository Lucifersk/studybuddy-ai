CREATE TABLE `onboarding_profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`study_level` text,
	`subject` text,
	`dismissed` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `product_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`event_name` text NOT NULL,
	`source_type` text,
	`study_mode` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_events_actor_name_unique` ON `product_events` (`actor_key`,`event_name`);--> statement-breakpoint
CREATE INDEX `product_events_user_created_idx` ON `product_events` (`user_id`,`created_at`);