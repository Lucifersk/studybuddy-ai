CREATE TABLE `public_share_rate_windows` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`window_start` integer NOT NULL,
	`request_count` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `public_share_rate_user_window_unique` ON `public_share_rate_windows` (`user_id`,`window_start`);--> statement-breakpoint
CREATE TABLE `public_study_set_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`study_set_id` text NOT NULL,
	`public_slug` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`study_set_id`) REFERENCES `study_sets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `public_shares_slug_unique` ON `public_study_set_shares` (`public_slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `public_shares_owner_set_unique` ON `public_study_set_shares` (`owner_user_id`,`study_set_id`);--> statement-breakpoint
CREATE INDEX `public_shares_set_active_idx` ON `public_study_set_shares` (`study_set_id`,`is_active`);