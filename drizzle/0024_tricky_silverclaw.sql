CREATE TABLE `billing_checkout_rate_windows` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`window_start` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_checkout_rate_user_window_unique` ON `billing_checkout_rate_windows` (`user_id`,`window_start`);--> statement-breakpoint
CREATE INDEX `billing_checkout_rate_updated_idx` ON `billing_checkout_rate_windows` (`updated_at`);--> statement-breakpoint
ALTER TABLE `billing_webhook_events` ADD `provider_event_created_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `provider_state_updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
PRAGMA optimize;
