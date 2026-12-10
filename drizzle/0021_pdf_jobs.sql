CREATE TABLE IF NOT EXISTS pdf_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  page_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  r2_key TEXT,
  not_before TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pdf_jobs_user_idx ON pdf_jobs(user_id, created_at);
CREATE INDEX IF NOT EXISTS pdf_jobs_status_idx ON pdf_jobs(status, not_before);
CREATE TABLE IF NOT EXISTS pdf_worker_lock (
  id TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL
);
