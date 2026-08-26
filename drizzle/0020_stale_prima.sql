CREATE TABLE `referral_analytics_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`user_id` text,
	`referral_id` text,
	`event_name` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_analytics_dedupe_unique` ON `referral_analytics_events` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `referral_analytics_event_created_idx` ON `referral_analytics_events` (`event_name`,`created_at`);--> statement-breakpoint
CREATE TABLE `referral_monthly_rewards` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`usage_month` text NOT NULL,
	`reward_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_monthly_rewards_user_month_unique` ON `referral_monthly_rewards` (`user_id`,`usage_month`);--> statement-breakpoint
CREATE TABLE `referral_operation_guards` (
	`id` text PRIMARY KEY NOT NULL,
	`qualification_allowed` integer DEFAULT 0 NOT NULL,
	`referrer_reward_allowed` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `referral_profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`referral_code` text NOT NULL,
	`account_email_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_profiles_code_unique` ON `referral_profiles` (`referral_code`);--> statement-breakpoint
CREATE TABLE `referral_rate_windows` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_key` text NOT NULL,
	`action` text NOT NULL,
	`window_start` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_rate_actor_action_window_unique` ON `referral_rate_windows` (`actor_key`,`action`,`window_start`);--> statement-breakpoint
CREATE TABLE `referrals` (
	`id` text PRIMARY KEY NOT NULL,
	`referrer_user_id` text NOT NULL,
	`referred_user_id` text NOT NULL,
	`referral_code` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attributed_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`qualified_at` integer,
	`rewarded_at` integer,
	`rejection_reason` text,
	`reward_token` text,
	`referrer_reward_amount` integer DEFAULT 0 NOT NULL,
	`referred_reward_amount` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referrals_referred_user_unique` ON `referrals` (`referred_user_id`);--> statement-breakpoint
CREATE INDEX `referrals_referrer_status_created_idx` ON `referrals` (`referrer_user_id`,`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `usage_credit_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`referral_id` text NOT NULL,
	`reward_role` text NOT NULL,
	`amount` integer NOT NULL,
	`remaining_amount` integer NOT NULL,
	`reserved_amount` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "usage_credit_ledger_non_negative" CHECK("usage_credit_ledger"."amount" >= 0 AND "usage_credit_ledger"."remaining_amount" >= 0 AND "usage_credit_ledger"."reserved_amount" >= 0 AND "usage_credit_ledger"."reserved_amount" <= "usage_credit_ledger"."remaining_amount")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usage_credit_ledger_referral_role_unique` ON `usage_credit_ledger` (`referral_id`,`reward_role`);--> statement-breakpoint
CREATE INDEX `usage_credit_ledger_user_balance_idx` ON `usage_credit_ledger` (`user_id`,`remaining_amount`,`created_at`);--> statement-breakpoint
ALTER TABLE `generation_requests` ADD `bonus_credit_ledger_id` text;--> statement-breakpoint
ALTER TABLE `generation_requests` ADD `bonus_credit_reserved` integer DEFAULT false NOT NULL;--> statement-breakpoint
PRAGMA optimize;
