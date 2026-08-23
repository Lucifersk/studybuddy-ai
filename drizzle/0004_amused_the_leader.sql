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
CREATE TRIGGER `generation_requests_reserve_insert`
BEFORE INSERT ON `generation_requests`
WHEN NEW.`status` = 'reserved'
BEGIN
	INSERT INTO `generation_rate_windows` (`id`, `actor_key`, `window_start`, `request_count`, `updated_at`)
	VALUES (NEW.`actor_key` || ':' || NEW.`rate_window_start`, NEW.`actor_key`, NEW.`rate_window_start`, 1, NEW.`updated_at`)
	ON CONFLICT (`actor_key`, `window_start`) DO UPDATE SET
		`request_count` = `request_count` + 1,
		`updated_at` = excluded.`updated_at`
	WHERE `request_count` < NEW.`rate_limit`;
	SELECT CASE WHEN changes() = 0 THEN RAISE(ABORT, 'generation_rate_limit_reached') END;
	INSERT INTO `usage_daily_counters` (`id`, `actor_key`, `usage_date`, `plan`, `used_count`, `reserved_count`, `created_at`, `updated_at`)
	VALUES (NEW.`actor_key` || ':' || NEW.`usage_date`, NEW.`actor_key`, NEW.`usage_date`, NEW.`plan`, 0, 1, NEW.`created_at`, NEW.`updated_at`)
	ON CONFLICT (`actor_key`, `usage_date`) DO UPDATE SET
		`plan` = excluded.`plan`,
		`reserved_count` = `reserved_count` + 1,
		`updated_at` = excluded.`updated_at`
	WHERE `used_count` + `reserved_count` < NEW.`daily_limit`;
	SELECT CASE WHEN changes() = 0 THEN RAISE(ABORT, 'usage_limit_reached') END;
END;
--> statement-breakpoint
CREATE TRIGGER `generation_requests_reserve_retry`
BEFORE UPDATE OF `status` ON `generation_requests`
WHEN OLD.`status` = 'failed' AND NEW.`status` = 'reserved'
BEGIN
	INSERT INTO `generation_rate_windows` (`id`, `actor_key`, `window_start`, `request_count`, `updated_at`)
	VALUES (NEW.`actor_key` || ':' || NEW.`rate_window_start`, NEW.`actor_key`, NEW.`rate_window_start`, 1, NEW.`updated_at`)
	ON CONFLICT (`actor_key`, `window_start`) DO UPDATE SET
		`request_count` = `request_count` + 1,
		`updated_at` = excluded.`updated_at`
	WHERE `request_count` < NEW.`rate_limit`;
	SELECT CASE WHEN changes() = 0 THEN RAISE(ABORT, 'generation_rate_limit_reached') END;
	INSERT INTO `usage_daily_counters` (`id`, `actor_key`, `usage_date`, `plan`, `used_count`, `reserved_count`, `created_at`, `updated_at`)
	VALUES (NEW.`actor_key` || ':' || NEW.`usage_date`, NEW.`actor_key`, NEW.`usage_date`, NEW.`plan`, 0, 1, NEW.`created_at`, NEW.`updated_at`)
	ON CONFLICT (`actor_key`, `usage_date`) DO UPDATE SET
		`plan` = excluded.`plan`,
		`reserved_count` = `reserved_count` + 1,
		`updated_at` = excluded.`updated_at`
	WHERE `used_count` + `reserved_count` < NEW.`daily_limit`;
	SELECT CASE WHEN changes() = 0 THEN RAISE(ABORT, 'usage_limit_reached') END;
END;
--> statement-breakpoint
CREATE TRIGGER `generation_requests_commit_success`
AFTER UPDATE OF `status` ON `generation_requests`
WHEN OLD.`status` = 'reserved' AND NEW.`status` = 'succeeded'
BEGIN
	UPDATE `usage_daily_counters`
	SET `reserved_count` = MAX(`reserved_count` - 1, 0),
		`used_count` = `used_count` + CASE WHEN NEW.`counts_toward_quota` = 1 THEN 1 ELSE 0 END,
		`plan` = NEW.`plan`,
		`updated_at` = NEW.`updated_at`
	WHERE `actor_key` = NEW.`actor_key` AND `usage_date` = NEW.`usage_date`;
	INSERT INTO `usage_events` (
		`id`, `actor_key`, `user_id`, `guest_id`, `request_id`, `generation_type`, `source_type`,
		`plan`, `generation_source`, `successful`, `counts_toward_quota`, `chunk_count`,
		`internal_ai_requests`, `page_count`, `model`, `created_at`
	) VALUES (
		'usage:' || NEW.`id`, NEW.`actor_key`, NEW.`user_id`, NEW.`guest_id`, NEW.`id`,
		NEW.`generation_type`, NEW.`source_type`, NEW.`plan`, NEW.`generation_source`, 1,
		NEW.`counts_toward_quota`, NEW.`chunk_count`, NEW.`internal_ai_requests`, NEW.`page_count`,
		NEW.`model`, NEW.`updated_at`
	) ON CONFLICT (`request_id`) DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER `generation_requests_release_failure`
AFTER UPDATE OF `status` ON `generation_requests`
WHEN OLD.`status` = 'reserved' AND NEW.`status` = 'failed'
BEGIN
	UPDATE `usage_daily_counters`
	SET `reserved_count` = MAX(`reserved_count` - 1, 0), `updated_at` = NEW.`updated_at`
	WHERE `actor_key` = OLD.`actor_key` AND `usage_date` = OLD.`usage_date`;
END;
--> statement-breakpoint
PRAGMA optimize;
