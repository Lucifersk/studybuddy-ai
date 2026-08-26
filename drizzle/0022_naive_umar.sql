CREATE TABLE `experiment_assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`experiment_id` text NOT NULL,
	`experiment_key` text NOT NULL,
	`actor_key` text NOT NULL,
	`user_id` text,
	`guest_id` text,
	`variant` text NOT NULL,
	`assigned_at` integer NOT NULL,
	`exposed_at` integer,
	`surface` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `experiment_assignments_identity_unique` ON `experiment_assignments` (`experiment_id`,`actor_key`);--> statement-breakpoint
CREATE INDEX `experiment_assignments_user_idx` ON `experiment_assignments` (`user_id`,`experiment_id`);--> statement-breakpoint
CREATE INDEX `experiment_assignments_guest_idx` ON `experiment_assignments` (`guest_id`,`experiment_id`);--> statement-breakpoint
CREATE INDEX `experiment_assignments_exposure_idx` ON `experiment_assignments` (`experiment_id`,`variant`,`exposed_at`);