CREATE TABLE `sheet_merges` (
	`file_id` text NOT NULL,
	`start_cell` text NOT NULL,
	`end_cell` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`file_id`, `start_cell`),
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE INDEX `sheet_merges_file_idx` ON `sheet_merges` (`file_id`);
