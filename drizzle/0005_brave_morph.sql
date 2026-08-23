CREATE TABLE `usage_atomic_guards` (
	`id` text PRIMARY KEY NOT NULL,
	`rate_allowed` integer,
	`quota_allowed` integer,
	CONSTRAINT "usage_atomic_guards_rate_allowed" CHECK("usage_atomic_guards"."rate_allowed" IS NULL OR "usage_atomic_guards"."rate_allowed" = 1),
	CONSTRAINT "usage_atomic_guards_quota_allowed" CHECK("usage_atomic_guards"."quota_allowed" IS NULL OR "usage_atomic_guards"."quota_allowed" = 1)
);
