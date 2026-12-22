CREATE TABLE `ad_spend` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`channel` text NOT NULL,
	`campaign` text,
	`cents` integer NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "ad_spend_date" CHECK("ad_spend"."date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "ad_spend_cents" CHECK("ad_spend"."cents" between 0 and 100000000)
);
--> statement-breakpoint
CREATE INDEX `ad_spend_date_idx` ON `ad_spend` (`date`);--> statement-breakpoint
ALTER TABLE `leads` ADD `utm_source` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `utm_medium` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `utm_campaign` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `utm_content` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `utm_term` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `click_id_kind` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `landing_path` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `referrer_host` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `marketing_opt_out` integer DEFAULT false NOT NULL;