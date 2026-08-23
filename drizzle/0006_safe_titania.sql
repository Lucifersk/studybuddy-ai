CREATE TABLE `lectures` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`client_save_key` text NOT NULL,
	`title` text NOT NULL,
	`raw_transcript` text NOT NULL,
	`edited_transcript` text NOT NULL,
	`duration_seconds` integer NOT NULL,
	`word_count` integer NOT NULL,
	`transcription_status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lectures_user_save_key_unique` ON `lectures` (`user_id`,`client_save_key`);--> statement-breakpoint
CREATE INDEX `lectures_user_updated_idx` ON `lectures` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `transcription_rate_windows` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`window_start` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transcription_rate_actor_window_unique` ON `transcription_rate_windows` (`actor_key`,`window_start`);--> statement-breakpoint
CREATE TABLE `transcription_request_segments` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`segment_index` integer NOT NULL,
	`duration_seconds` integer NOT NULL,
	`audio_bytes` integer NOT NULL,
	`mime_type` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `transcription_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transcription_segments_request_index_unique` ON `transcription_request_segments` (`request_id`,`segment_index`);--> statement-breakpoint
CREATE TABLE `transcription_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`client_request_id` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`plan` text NOT NULL,
	`daily_limit` integer NOT NULL,
	`usage_date` text NOT NULL,
	`status` text NOT NULL,
	`segment_count` integer NOT NULL,
	`completed_segments` integer DEFAULT 0 NOT NULL,
	`active_segment_index` integer DEFAULT -1 NOT NULL,
	`total_duration_seconds` integer NOT NULL,
	`total_audio_bytes` integer DEFAULT 0 NOT NULL,
	`provider` text,
	`model` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transcription_requests_actor_client_unique` ON `transcription_requests` (`actor_key`,`client_request_id`);--> statement-breakpoint
CREATE INDEX `transcription_requests_actor_status_updated_idx` ON `transcription_requests` (`actor_key`,`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `transcription_requests_user_created_idx` ON `transcription_requests` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `transcription_usage_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`request_id` text NOT NULL,
	`plan` text NOT NULL,
	`successful` integer DEFAULT true NOT NULL,
	`segment_count` integer NOT NULL,
	`duration_seconds` integer NOT NULL,
	`audio_bytes` integer NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `transcription_requests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transcription_usage_request_unique` ON `transcription_usage_events` (`request_id`);--> statement-breakpoint
CREATE INDEX `transcription_usage_actor_created_idx` ON `transcription_usage_events` (`actor_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `transcription_usage_user_created_idx` ON `transcription_usage_events` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `usage_daily_counters` ADD `transcription_used_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `usage_daily_counters` ADD `transcription_reserved_count` integer DEFAULT 0 NOT NULL;