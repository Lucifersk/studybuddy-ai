CREATE TABLE `billing_checkout_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`client_request_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_session_id` text,
	`billing_interval` text NOT NULL,
	`source` text NOT NULL,
	`return_path` text NOT NULL,
	`status` text NOT NULL,
	`checkout_url` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_checkout_user_client_unique` ON `billing_checkout_requests` (`user_id`,`client_request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `billing_checkout_provider_session_unique` ON `billing_checkout_requests` (`provider`,`provider_session_id`);--> statement-breakpoint
CREATE INDEX `billing_checkout_user_created_idx` ON `billing_checkout_requests` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `billing_webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`provider_event_id` text NOT NULL,
	`event_type` text NOT NULL,
	`user_id` text,
	`status` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_webhook_provider_event_unique` ON `billing_webhook_events` (`provider`,`provider_event_id`);--> statement-breakpoint
CREATE INDEX `billing_webhook_user_created_idx` ON `billing_webhook_events` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `price_id` text;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `billing_interval` text;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `cancel_at_period_end` integer DEFAULT false NOT NULL;