CREATE TABLE `calls` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`outcome` text NOT NULL,
	`notes` text,
	`next_follow_up` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "calls_outcome" CHECK("calls"."outcome" in ('no_answer','left_message','spoke','booked','not_interested','wrong_number')),
	CONSTRAINT "calls_follow_date" CHECK("calls"."next_follow_up" is null or "calls"."next_follow_up" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `calls_lead_idx` ON `calls` (`lead_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `calls_follow_idx` ON `calls` (`next_follow_up`);