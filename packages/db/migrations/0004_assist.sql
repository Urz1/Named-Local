CREATE TABLE `assist_jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`estimate_micros` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "assist_jobs_status" CHECK("assist_jobs"."status" in ('queued','running','done','cancelled')),
	CONSTRAINT "assist_jobs_kind" CHECK("assist_jobs"."kind" in ('baseline','day14','day30','extra'))
);
--> statement-breakpoint
CREATE INDEX `assist_jobs_lead_idx` ON `assist_jobs` (`lead_id`,`id`);--> statement-breakpoint
CREATE TABLE `assist_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer NOT NULL,
	`lead_id` integer NOT NULL,
	`q` integer NOT NULL,
	`tool` text NOT NULL,
	`run` integer NOT NULL,
	`source` text DEFAULT 'api' NOT NULL,
	`question` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`error` text,
	`provider` text,
	`model` text,
	`model_version` text,
	`raw_answer` text,
	`citations` text DEFAULT '[]' NOT NULL,
	`parser_model` text,
	`parsed` text,
	`interpretation` text,
	`suggested_named` integer,
	`reviewed_named` integer,
	`review` text DEFAULT 'unreviewed' NOT NULL,
	`reviewed_at` integer,
	`applied_check_id` integer,
	`cost_micros` integer DEFAULT 0 NOT NULL,
	`spent_day` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	FOREIGN KEY (`job_id`) REFERENCES `assist_jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`applied_check_id`) REFERENCES `checks`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "assist_runs_source" CHECK("assist_runs"."source" = 'api'),
	CONSTRAINT "assist_runs_status" CHECK("assist_runs"."status" in ('pending','running','ok','error','skipped_budget','cancelled')),
	CONSTRAINT "assist_runs_review" CHECK("assist_runs"."review" in ('unreviewed','verified','rejected')),
	CONSTRAINT "assist_runs_q" CHECK("assist_runs"."q" between 1 and 10),
	CONSTRAINT "assist_runs_cost" CHECK("assist_runs"."cost_micros" >= 0),
	CONSTRAINT "assist_runs_spent_day" CHECK("assist_runs"."spent_day" is null or "assist_runs"."spent_day" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assist_runs_cell_uq` ON `assist_runs` (`job_id`,`q`,`tool`,`run`);--> statement-breakpoint
CREATE INDEX `assist_runs_lead_idx` ON `assist_runs` (`lead_id`,`q`,`tool`);--> statement-breakpoint
CREATE INDEX `assist_runs_day_idx` ON `assist_runs` (`spent_day`);--> statement-breakpoint
CREATE TABLE `assist_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`live_enabled` integer DEFAULT false NOT NULL,
	`per_check_cap_micros` integer NOT NULL,
	`per_day_cap_micros` integer NOT NULL,
	`digest_enabled` integer DEFAULT true NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "assist_settings_single" CHECK("assist_settings"."id" = 1),
	CONSTRAINT "assist_settings_caps" CHECK("assist_settings"."per_check_cap_micros" >= 0 and "assist_settings"."per_day_cap_micros" >= 0)
);
--> statement-breakpoint
CREATE TABLE `digest_log` (
	`date` text PRIMARY KEY NOT NULL,
	`sent_at` integer NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `lead_aliases` (
	`lead_id` integer NOT NULL,
	`key` text NOT NULL,
	`alias` text NOT NULL,
	PRIMARY KEY(`lead_id`, `key`),
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade
);
