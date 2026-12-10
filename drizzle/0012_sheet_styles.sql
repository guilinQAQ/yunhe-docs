ALTER TABLE `sheet_cells` ADD `bold` integer DEFAULT 0 NOT NULL;
ALTER TABLE `sheet_cells` ADD `italic` integer DEFAULT 0 NOT NULL;
ALTER TABLE `sheet_cells` ADD `color` text;
ALTER TABLE `sheet_cells` ADD `background` text;
ALTER TABLE `sheet_cells` ADD `align` text DEFAULT 'left' NOT NULL;
