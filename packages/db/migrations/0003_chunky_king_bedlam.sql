ALTER TABLE `evidence` ADD `in_report` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `reports` ADD `first_viewed_at` integer;