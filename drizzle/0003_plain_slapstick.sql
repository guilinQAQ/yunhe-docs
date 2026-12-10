CREATE TABLE `document_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`file_id` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`chars` integer DEFAULT 0 NOT NULL,
	`kind` text DEFAULT 'manual' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `document_versions_file_idx` ON `document_versions` (`file_id`,`created_at`);