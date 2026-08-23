CREATE TABLE `generation_rate_windows` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`window_start` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `generation_rate_actor_window_unique` ON `generation_rate_windows` (`actor_key`,`window_start`);--> statement-breakpoint
CREATE TABLE `generation_request_chunks` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`chunk_index` integer NOT NULL,
	`generation_source` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `generation_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `generation_chunks_request_index_unique` ON `generation_request_chunks` (`request_id`,`chunk_index`);--> statement-breakpoint
CREATE TABLE `generation_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`client_request_id` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`generation_type` text NOT NULL,
	`source_type` text NOT NULL,
	`plan` text NOT NULL,
	`daily_limit` integer NOT NULL,
	`rate_limit` integer NOT NULL,
	`rate_window_start` integer NOT NULL,
	`usage_date` text NOT NULL,
	`status` text NOT NULL,
	`chunk_count` integer DEFAULT 1 NOT NULL,
	`completed_chunks` integer DEFAULT 0 NOT NULL,
	`active_chunk_index` integer DEFAULT -1 NOT NULL,
	`internal_ai_requests` integer DEFAULT 0 NOT NULL,
	`generation_source` text DEFAULT 'pending' NOT NULL,
	`counts_toward_quota` integer DEFAULT false NOT NULL,
	`page_count` integer,
	`model` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `generation_requests_actor_client_unique` ON `generation_requests` (`actor_key`,`client_request_id`);--> statement-breakpoint
CREATE INDEX `generation_requests_actor_status_updated_idx` ON `generation_requests` (`actor_key`,`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `generation_requests_user_created_idx` ON `generation_requests` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`user_id` text PRIMARY KEY NOT NULL,
	`plan` text DEFAULT 'free' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`provider` text,
	`provider_customer_id` text,
	`provider_subscription_id` text,
	`current_period_start` integer,
	`current_period_end` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_provider_customer_unique` ON `subscriptions` (`provider`,`provider_customer_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_provider_subscription_unique` ON `subscriptions` (`provider`,`provider_subscription_id`);--> statement-breakpoint
CREATE INDEX `subscriptions_plan_status_idx` ON `subscriptions` (`plan`,`status`);--> statement-breakpoint
CREATE TABLE `usage_daily_counters` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`usage_date` text NOT NULL,
	`plan` text NOT NULL,
	`used_count` integer DEFAULT 0 NOT NULL,
	`reserved_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usage_daily_actor_date_unique` ON `usage_daily_counters` (`actor_key`,`usage_date`);--> statement-breakpoint
CREATE TABLE `usage_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`request_id` text NOT NULL,
	`generation_type` text NOT NULL,
	`source_type` text NOT NULL,
	`plan` text NOT NULL,
	`generation_source` text NOT NULL,
	`successful` integer DEFAULT true NOT NULL,
	`counts_toward_quota` integer DEFAULT true NOT NULL,
	`chunk_count` integer NOT NULL,
	`internal_ai_requests` integer DEFAULT 0 NOT NULL,
	`page_count` integer,
	`model` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `generation_requests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usage_events_request_unique` ON `usage_events` (`request_id`);--> statement-breakpoint
CREATE INDEX `usage_events_actor_created_idx` ON `usage_events` (`actor_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `usage_events_user_created_idx` ON `usage_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `usage_events_type_created_idx` ON `usage_events` (`generation_type`,`created_at`);
--> statement-breakpoint
PRAGMA optimize;
