CREATE TABLE `study_chats` (
  `id` text NOT NULL,
  `user_id` text NOT NULL,
  `payload` text NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY(`user_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `study_chats_user_updated_idx` ON `study_chats` (`user_id`, `updated_at`);
