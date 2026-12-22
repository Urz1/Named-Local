CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text,
	`meta` text
);
--> statement-breakpoint
CREATE INDEX `audit_at_idx` ON `audit_log` (`at`);--> statement-breakpoint
CREATE INDEX `audit_entity_idx` ON `audit_log` (`entity`,`entity_id`);--> statement-breakpoint
CREATE TABLE `checks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`gbp` integer DEFAULT 0 NOT NULL,
	`revs` integer DEFAULT 0 NOT NULL,
	`listings` integer DEFAULT 0 NOT NULL,
	`website` integer DEFAULT 0 NOT NULL,
	`ai` integer DEFAULT 0 NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "checks_kind" CHECK("checks"."kind" in ('baseline','day14','day30','extra')),
	CONSTRAINT "checks_date" CHECK("checks"."date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "checks_gbp" CHECK("checks"."gbp" between 0 and 20),
	CONSTRAINT "checks_revs" CHECK("checks"."revs" between 0 and 15),
	CONSTRAINT "checks_listings" CHECK("checks"."listings" between 0 and 10),
	CONSTRAINT "checks_website" CHECK("checks"."website" between 0 and 15),
	CONSTRAINT "checks_ai" CHECK("checks"."ai" between 0 and 40),
	CONSTRAINT "checks_total" CHECK("checks"."total" between 0 and 100)
);
--> statement-breakpoint
CREATE INDEX `checks_lead_idx` ON `checks` (`lead_id`,`date`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`check_id` integer,
	`r2_key` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`q` integer,
	`tool` text,
	`caption` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`check_id`) REFERENCES `checks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "evidence_size" CHECK("evidence"."size_bytes" >= 0),
	CONSTRAINT "evidence_q" CHECK("evidence"."q" is null or "evidence"."q" between 1 and 10)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_r2_key_unique` ON `evidence` (`r2_key`);--> statement-breakpoint
CREATE INDEX `evidence_lead_idx` ON `evidence` (`lead_id`);--> statement-breakpoint
CREATE INDEX `evidence_check_idx` ON `evidence` (`check_id`);--> statement-breakpoint
CREATE TABLE `leads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business` text NOT NULL,
	`contact` text,
	`email` text,
	`phone` text,
	`website` text,
	`city` text,
	`rating` real,
	`reviews` integer,
	`source` text DEFAULT 'manual' NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`notes` text,
	`plan` text,
	`amount_cents` integer DEFAULT 0 NOT NULL,
	`paid` integer DEFAULT false NOT NULL,
	`mgmt_cents` integer DEFAULT 0 NOT NULL,
	`pay_date` text,
	`is_demo` integer DEFAULT false NOT NULL,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "leads_business_len" CHECK(length("leads"."business") between 2 and 120),
	CONSTRAINT "leads_status" CHECK("leads"."status" in ('new','checking','checked','contacted','call','won','lost')),
	CONSTRAINT "leads_plan" CHECK("leads"."plan" is null or "leads"."plan" in ('fix','launch','fixwatch','watch')),
	CONSTRAINT "leads_rating" CHECK("leads"."rating" is null or "leads"."rating" between 0 and 5),
	CONSTRAINT "leads_reviews" CHECK("leads"."reviews" is null or "leads"."reviews" >= 0),
	CONSTRAINT "leads_amount" CHECK("leads"."amount_cents" between 0 and 100000000),
	CONSTRAINT "leads_mgmt" CHECK("leads"."mgmt_cents" between 0 and 10000000),
	CONSTRAINT "leads_pay_date" CHECK("leads"."pay_date" is null or "leads"."pay_date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `leads_status_idx` ON `leads` (`status`);--> statement-breakpoint
CREATE INDEX `leads_deleted_idx` ON `leads` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `leads_demo_idx` ON `leads` (`is_demo`);--> statement-breakpoint
CREATE INDEX `leads_created_idx` ON `leads` (`created_at`);--> statement-breakpoint
CREATE TABLE `report_gaps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version_id` integer NOT NULL,
	`position` integer NOT NULL,
	`text` text NOT NULL,
	FOREIGN KEY (`version_id`) REFERENCES `report_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_gaps_uq` ON `report_gaps` (`version_id`,`position`);--> statement-breakpoint
CREATE TABLE `report_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`report_id` integer NOT NULL,
	`version` integer NOT NULL,
	`summary` text NOT NULL,
	`next` text DEFAULT '' NOT NULL,
	`published_at` integer NOT NULL,
	FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "report_versions_version" CHECK("report_versions"."version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_versions_uq` ON `report_versions` (`report_id`,`version`);--> statement-breakpoint
CREATE TABLE `reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "reports_token_len" CHECK(length("reports"."token") >= 24)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reports_lead_id_unique` ON `reports` (`lead_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `reports_token_unique` ON `reports` (`token`);--> statement-breakpoint
CREATE TABLE `results` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`check_id` integer NOT NULL,
	`q` integer NOT NULL,
	`tool` text NOT NULL,
	`named` integer DEFAULT 0 NOT NULL,
	`runs` integer NOT NULL,
	`who` text,
	`sources` text,
	FOREIGN KEY (`check_id`) REFERENCES `checks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "results_q" CHECK("results"."q" between 1 and 10),
	CONSTRAINT "results_tool" CHECK("results"."tool" in ('chatgpt','google','gemini','perplexity')),
	CONSTRAINT "results_runs" CHECK("results"."runs" between 1 and 20),
	CONSTRAINT "results_named" CHECK("results"."named" between 0 and "results"."runs")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `results_cell_uq` ON `results` (`check_id`,`q`,`tool`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`lead_id` integer NOT NULL,
	`key` text NOT NULL,
	`done` integer DEFAULT false NOT NULL,
	`done_at` integer,
	PRIMARY KEY(`lead_id`, `key`),
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tasks_key" CHECK("tasks"."key" in ('intake','baseline','score','report','gbp','listings','site_text','schema','chatgpt_hub','reviews','day14','day30','handoff'))
);
--> statement-breakpoint
CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_user_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_user_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `two_factor` (
	`id` text PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`backup_codes` text NOT NULL,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `two_factor_user_idx` ON `two_factor` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`two_factor_enabled` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);