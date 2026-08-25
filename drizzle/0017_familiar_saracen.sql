CREATE TABLE `adaptive_usage_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`client_request_id` text NOT NULL,
	`usage_date` text NOT NULL,
	`plan` text NOT NULL,
	`status` text NOT NULL,
	`resource_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `adaptive_usage_actor_client_unique` ON `adaptive_usage_requests` (`actor_key`,`client_request_id`);--> statement-breakpoint
CREATE INDEX `adaptive_usage_actor_date_idx` ON `adaptive_usage_requests` (`actor_key`,`usage_date`);