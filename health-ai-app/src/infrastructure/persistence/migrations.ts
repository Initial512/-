import { estimateManualFood } from '../../domain/meals/manualNutrition.ts';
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
  {
    version: 2,
    sql: `
CREATE TABLE food_items (
  id TEXT PRIMARY KEY NOT NULL,
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
  meal_revision INTEGER NOT NULL CHECK (meal_revision >= 1),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  status TEXT NOT NULL CHECK (status IN ('active','needs_confirmation','deleted')),
  kcal_est REAL NOT NULL CHECK (kcal_est >= 0 AND kcal_est <= 1000000),
  kcal_low REAL NOT NULL CHECK (kcal_low >= 0 AND kcal_low <= kcal_est),
  kcal_high REAL NOT NULL CHECK (kcal_high >= kcal_est AND kcal_high <= 1000000),
  protein_g REAL NOT NULL CHECK (protein_g >= 0 AND protein_g <= 1000000),
  fat_g REAL NOT NULL CHECK (fat_g >= 0 AND fat_g <= 1000000),
  carbs_g REAL NOT NULL CHECK (carbs_g >= 0 AND carbs_g <= 1000000),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('database','recipe_template','ai_fallback')),
  source_ref TEXT NOT NULL CHECK (length(trim(source_ref)) > 0),
  source_version TEXT NOT NULL CHECK (length(trim(source_version)) > 0),
  uncertainty_notes TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_food_items_meal ON food_items(meal_id, meal_revision, status);
CREATE TABLE nutrition_plans (
  id TEXT PRIMARY KEY NOT NULL,
  effective_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  kcal_target REAL NOT NULL CHECK (kcal_target > 0 AND kcal_target <= 1000000),
  protein_g REAL NOT NULL CHECK (protein_g > 0 AND protein_g <= 1000000),
  fat_g REAL NOT NULL CHECK (fat_g > 0 AND fat_g <= 1000000),
  carbs_g REAL NOT NULL CHECK (carbs_g > 0 AND carbs_g <= 1000000),
  method_version TEXT NOT NULL CHECK (length(trim(method_version)) > 0)
);
CREATE INDEX idx_nutrition_plans_effective ON nutrition_plans(effective_at);
`,
  },
  {
    version: 3,
    sql: `
CREATE TABLE health_profiles (
  id TEXT PRIMARY KEY NOT NULL CHECK (id = 'local'),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  input_json TEXT NOT NULL,
  eligibility_status TEXT NOT NULL CHECK (eligibility_status IN ('eligible','incomplete','unsupported')),
  updated_at INTEGER NOT NULL
);
ALTER TABLE nutrition_plans ADD COLUMN profile_revision INTEGER;
ALTER TABLE nutrition_plans ADD COLUMN input_json TEXT;
ALTER TABLE nutrition_plans ADD COLUMN calculation_json TEXT;
ALTER TABLE nutrition_plans ADD COLUMN version INTEGER;
ALTER TABLE nutrition_plans ADD COLUMN previous_plan_id TEXT REFERENCES nutrition_plans(id);
ALTER TABLE nutrition_plans ADD COLUMN created_at INTEGER;
ALTER TABLE nutrition_plans ADD COLUMN confirmation_kind TEXT CHECK (confirmation_kind IN ('new','keep'));
CREATE UNIQUE INDEX idx_nutrition_plans_version ON nutrition_plans(version) WHERE version IS NOT NULL;
CREATE INDEX idx_nutrition_plans_confirmed ON nutrition_plans(confirmed_at, version);
`,
  },
  {
    version: 4,
    sql: `
CREATE TABLE job_cost_consents (
  job_id TEXT PRIMARY KEY NOT NULL REFERENCES ai_jobs(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('granted','revoked','delivery_uncertain')),
  authorized_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  notice_version TEXT NOT NULL,
  rule_version TEXT NOT NULL,
  allowed_requests INTEGER NOT NULL CHECK (allowed_requests > 0),
  remaining_requests INTEGER NOT NULL CHECK (remaining_requests >= 0 AND remaining_requests <= allowed_requests),
  key_instance_id TEXT NOT NULL
);
CREATE TABLE job_request_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES ai_jobs(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  outcome TEXT NOT NULL CHECK (outcome IN ('reserved','not_sent','failed','succeeded','delivery_uncertain'))
);
CREATE INDEX idx_job_request_attempts_job ON job_request_attempts(job_id, id);
`,
  },
  {
    version: 5,
    sql: `ALTER TABLE meals ADD COLUMN user_description TEXT;`,
  },
  {
    version: 6,
    sql: `
CREATE TABLE data_clear_progress (id INTEGER PRIMARY KEY CHECK(id=1), paths_json TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0);
ALTER TABLE food_items ADD COLUMN source_photo_id TEXT REFERENCES meal_photos(id) ON DELETE RESTRICT;
ALTER TABLE food_items ADD COLUMN source_job_id TEXT REFERENCES ai_jobs(id) ON DELETE RESTRICT;
ALTER TABLE food_items ADD COLUMN candidate_index INTEGER CHECK (candidate_index IS NULL OR (typeof(candidate_index)='integer' AND candidate_index >= 0));
CREATE INDEX idx_food_items_source_photo ON food_items(meal_id,meal_revision,source_photo_id,status);
CREATE INDEX idx_food_items_source_job ON food_items(source_job_id);
CREATE TRIGGER food_source_insert BEFORE INSERT ON food_items
WHEN NEW.source_photo_id IS NULL OR NEW.source_job_id IS NULL OR NEW.candidate_index IS NULL
 OR NOT EXISTS (SELECT 1 FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id
 WHERE j.id=NEW.source_job_id AND j.meal_id=NEW.meal_id AND j.photo_id=NEW.source_photo_id AND p.meal_id=NEW.meal_id)
BEGIN SELECT RAISE(ABORT,'invalid food source'); END;
CREATE TRIGGER food_source_update BEFORE UPDATE OF source_photo_id,source_job_id,candidate_index,meal_id ON food_items
WHEN NEW.source_photo_id IS NULL OR NEW.source_job_id IS NULL OR NEW.candidate_index IS NULL
 OR NOT EXISTS (SELECT 1 FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id
 WHERE j.id=NEW.source_job_id AND j.meal_id=NEW.meal_id AND j.photo_id=NEW.source_photo_id AND p.meal_id=NEW.meal_id)
BEGIN SELECT RAISE(ABORT,'invalid food source'); END;
`,
  },
  {
    version: 7,
    // 只补索引，不改表结构：覆盖高频的「按餐食取任务/照片」相关子查询与按拍摄时间排序。
    sql: `
CREATE INDEX IF NOT EXISTS idx_ai_jobs_meal_created ON ai_jobs(meal_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_jobs_state_locked ON ai_jobs(state, locked_at);
CREATE INDEX IF NOT EXISTS idx_meals_captured ON meals(captured_at_utc) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_consents_instance ON job_cost_consents(key_instance_id, state, remaining_requests);
CREATE INDEX IF NOT EXISTS idx_photos_meal_status ON meal_photos(meal_id, status, created_at);
`,
  },
  {
    version: 8,
    // officialPhoto() 的 NOT EXISTS 按 photo_id 反查任务；没有这个索引时每次详情/首页读取
    // 都会 SCAN ai_jobs（实测 400 餐 / 1200 任务下该查询 28.8ms → 15.9ms）。
    sql: `CREATE INDEX IF NOT EXISTS idx_ai_jobs_photo ON ai_jobs(photo_id);`,
  },
  {
    version: 9,
    sql: `
CREATE TABLE retake_operations (
  operation_id TEXT PRIMARY KEY NOT NULL,
  old_meal_id TEXT NOT NULL,
  new_meal_id TEXT NOT NULL UNIQUE CHECK (new_meal_id <> old_meal_id),
  photo_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_retake_recovery ON retake_operations(status, updated_at);
`,
  },
  {
    version: 10,
    sql: `ALTER TABLE food_items ADD COLUMN intake_ratio REAL NOT NULL DEFAULT 1 CHECK (intake_ratio IN (0.25, 0.5, 1));`,
  },
  {
    version: 11,
    // 食谱 AI 推荐：每次点击发送即一次授权，发送前先落一行。不保存用户输入和返回内容，只留长度与结果类别。
    sql: `
CREATE TABLE recipe_ai_requests (
  id TEXT PRIMARY KEY NOT NULL,
  authorized_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  notice_version TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  key_instance_id TEXT NOT NULL,
  turn INTEGER NOT NULL CHECK (turn >= 1),
  input_chars INTEGER NOT NULL CHECK (input_chars > 0),
  outcome TEXT NOT NULL CHECK (outcome IN ('authorized','not_sent','failed','succeeded','delivery_uncertain')),
  finished_at INTEGER,
  error_class TEXT,
  http_status INTEGER,
  total_tokens INTEGER
);
CREATE INDEX idx_recipe_ai_requests_time ON recipe_ai_requests(authorized_at);
`,
  },
  {
    version: 12,
    sql: `
CREATE TABLE meal_food_corrections (
  id TEXT PRIMARY KEY NOT NULL,
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  food_id TEXT REFERENCES food_items(id) ON DELETE CASCADE,
  display_name TEXT,
  portion_note TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  CHECK (display_name IS NOT NULL OR food_id IS NOT NULL),
  UNIQUE (food_id)
);
CREATE INDEX idx_meal_food_corrections_meal ON meal_food_corrections(meal_id,created_at);
`,
  },
  {
    version: 13,
    sql: `
ALTER TABLE meal_food_corrections ADD COLUMN estimate_json TEXT CHECK (estimate_json IS NULL OR json_valid(estimate_json));
ALTER TABLE meal_food_corrections ADD COLUMN intake_ratio REAL NOT NULL DEFAULT 1 CHECK (intake_ratio IN (0.25, 0.5, 1));
ALTER TABLE meal_food_corrections ADD COLUMN linked_revision INTEGER;
UPDATE meal_food_corrections SET linked_revision=(SELECT meal_revision FROM food_items WHERE id=food_id) WHERE food_id IS NOT NULL;
`,
  },
];

export async function applyPragmas(db: SqlDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.execAsync('PRAGMA secure_delete = ON;');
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
      if (m.version === 13) {
        const rows = await txn.getAllAsync<{ id: string; display_name: string; portion_note: string }>(
          'SELECT id,display_name,portion_note FROM meal_food_corrections WHERE display_name IS NOT NULL');
        for (const row of rows) {
          const estimate = estimateManualFood(row.display_name, row.portion_note);
          if (estimate) await txn.runAsync('UPDATE meal_food_corrections SET estimate_json=? WHERE id=?',
            [JSON.stringify(estimate), row.id]);
        }
      }
      await txn.runAsync('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [m.version, now]);
    });
    current = m.version;
  }
  return current;
}
