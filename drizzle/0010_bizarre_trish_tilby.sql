CREATE TABLE `lecture_chat_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`lecture_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`content` text NOT NULL,
	`source_refs_json` text,
	`tutor_mode` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `lecture_conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lecture_chat_messages_conversation_created_idx` ON `lecture_chat_messages` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `lecture_chat_messages_user_lecture_idx` ON `lecture_chat_messages` (`user_id`,`lecture_id`);--> statement-breakpoint
CREATE TABLE `lecture_chat_rate_windows` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`window_start` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_chat_rate_actor_window_unique` ON `lecture_chat_rate_windows` (`actor_key`,`window_start`);--> statement-breakpoint
CREATE TABLE `lecture_chat_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`client_request_id` text NOT NULL,
	`conversation_id` text,
	`response_message_id` text,
	`user_id` text,
	`guest_id` text,
	`plan` text NOT NULL,
	`daily_limit` integer NOT NULL,
	`usage_date` text NOT NULL,
	`status` text NOT NULL,
	`provider` text,
	`model` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `lecture_conversations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_chat_requests_actor_client_unique` ON `lecture_chat_requests` (`actor_key`,`client_request_id`);--> statement-breakpoint
CREATE INDEX `lecture_chat_requests_actor_status_updated_idx` ON `lecture_chat_requests` (`actor_key`,`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `lecture_chat_requests_user_created_idx` ON `lecture_chat_requests` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `lecture_chat_usage_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`request_id` text NOT NULL,
	`plan` text NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`counts_toward_quota` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `lecture_chat_requests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_chat_usage_request_unique` ON `lecture_chat_usage_events` (`request_id`);--> statement-breakpoint
CREATE INDEX `lecture_chat_usage_actor_created_idx` ON `lecture_chat_usage_events` (`actor_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `lecture_chat_usage_user_created_idx` ON `lecture_chat_usage_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `lecture_conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`lecture_id` text NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`scope` text DEFAULT 'lecture' NOT NULL,
	`chapter_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `lecture_conversations_user_lecture_updated_idx` ON `lecture_conversations` (`user_id`,`lecture_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `lecture_retrieval_chunks` (
	`id` text PRIMARY KEY NOT NULL,
	`lecture_id` text NOT NULL,
	`user_id` text NOT NULL,
	`chapter_id` text,
	`position` integer NOT NULL,
	`start_text_offset` integer NOT NULL,
	`end_text_offset` integer NOT NULL,
	`start_time_seconds` integer,
	`end_time_seconds` integer,
	`word_count` integer NOT NULL,
	`embedding_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `lecture_chapters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecture_retrieval_chunks_lecture_position_unique` ON `lecture_retrieval_chunks` (`lecture_id`,`position`);--> statement-breakpoint
CREATE INDEX `lecture_retrieval_chunks_user_lecture_chapter_idx` ON `lecture_retrieval_chunks` (`user_id`,`lecture_id`,`chapter_id`);--> statement-breakpoint
CREATE TABLE `lecture_retrieval_versions` (
	`lecture_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_transcript_hash` text NOT NULL,
	`chunk_count` integer NOT NULL,
	`embedding_method` text NOT NULL,
	`embedding_model` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lecture_id`) REFERENCES `lectures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lecture_retrieval_versions_user_updated_idx` ON `lecture_retrieval_versions` (`user_id`,`updated_at`);--> statement-breakpoint
ALTER TABLE `usage_daily_counters` ADD `lecture_chat_used_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `usage_daily_counters` ADD `lecture_chat_reserved_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
PRAGMA optimize;
