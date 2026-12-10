CREATE TABLE IF NOT EXISTS sheet_pages (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  cols INTEGER NOT NULL DEFAULT 12,
  rows INTEGER NOT NULL DEFAULT 30,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS sheet_pages_file_name_idx ON sheet_pages(file_id, name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS sheet_pages_file_idx ON sheet_pages(file_id, position);
