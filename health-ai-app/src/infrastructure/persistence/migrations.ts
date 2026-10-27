/**
 * health_data.sqlite 显式迁移。M0 只包含最小 meals / meal_photos / ai_jobs / app_settings。
 * 新增迁移只能追加，不得修改已发布版本的 SQL。
 */
import type { SqlDatabase } from './sqlDatabase.ts';

const JOB_STATES = "'queued','processing','retry_wait','completed','failed_final','cancelled'";

export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
CREATE TABLE meals (
  id TEXT PRIMARY KEY NOT NULL,
  client_op_id TEXT NOT NULL UNIQUE,
  captured_at_utc INTEGER NOT NULL,
  local_tz_offset_min INTEGER NOT NULL,
  statistics_date TEXT NOT NULL,
  meal_type TEXT,
  status TEXT NOT NULL CHECK (status IN ('local_saved',${JOB_STATES})),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_meals_statistics_date ON meals(statistics_date) WHERE deleted_at IS NULL;

CREATE TABLE meal_photos (
  id TEXT PRIMARY KEY NOT NULL,
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
  relative_path TEXT NOT NULL UNIQUE
    CHECK (relative_path LIKE 'photos/%' AND instr(relative_path, '..') = 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  width INTEGER,
  height INTEGER,
  capture_source TEXT NOT NULL CHECK (capture_source IN ('camera','library')),
  status TEXT NOT NULL CHECK (status IN ('local_saved','missing','deleted')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_meal_photos_meal ON meal_photos(meal_id);

CREATE TABLE ai_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('recognize_photo')),
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
  photo_id TEXT NOT NULL REFERENCES meal_photos(id) ON DELETE RESTRICT,
  state TEXT NOT NULL CHECK (state IN (${JOB_STATES})),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at INTEGER,
  locked_at INTEGER,
  last_error_class TEXT,
  last_error_message TEXT,
  last_http_status INTEGER,
  model TEXT,
  prompt_version TEXT NOT NULL,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  latency_ms INTEGER,
  finish_reason TEXT,
  result_json TEXT,
  raw_content_excerpt TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_ai_jobs_runnable ON ai_jobs(state, next_attempt_at);

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
`,
  },
];

export async function applyPragmas(db: SqlDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
}

export async function migrate(db: SqlDatabase, now: number = Date.now()): Promise<number> {
  await applyPragmas(db);
  await db.execAsync(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY NOT NULL, applied_at INTEGER NOT NULL);',
  );
  const row = await db.getFirstAsync<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_migrations');
  let current = row?.v ?? 0;
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    await db.transaction(async (txn) => {
      await txn.execAsync(m.sql);
      await txn.runAsync('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [m.version, now]);
    });
    current = m.version;
  }
  return current;
}
