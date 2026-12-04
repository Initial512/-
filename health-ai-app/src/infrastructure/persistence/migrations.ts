import { estimateManualFood } from '../../domain/meals/manualNutrition.ts';
/**
 * health_data.sqlite 显式迁移。M0 只包含最小 meals / meal_photos / ai_jobs / app_settings。
 * 新增迁移只能追加，不得修改已发布版本的 SQL。
 */
import { CHANGED_INITIAL_MANIFEST_V2, INITIAL_MANIFEST_V2, INVALID_OPERATION_ID } from './cloudSyncSql.ts';
import { createDatabaseScope, type SqlDatabase, type SqlDatabaseSource } from './sqlDatabase.ts';

const JOB_STATES = "'queued','processing','retry_wait','completed','failed_final','cancelled'";

// The serialized updated_at follows substantive meal/food edits; timestamp-only writes leave the outbox intact.
function syncMealUpdateTrigger(name: string, table: string, mealId: 'id' | 'meal_id', columns: readonly string[]): string {
  const changed = columns.map(column => `OLD.${column} IS NOT NEW.${column}`).join(' OR ');
  const isMeal = mealId === 'id';
  const changedPayload = isMeal
    ? `(OLD.deleted_at IS NULL) IS NOT (NEW.deleted_at IS NULL)
      OR (NEW.deleted_at IS NULL AND (${changed})) OR OLD.id IS NOT NEW.id`
    : changed;
  return `
DROP TRIGGER ${name};
CREATE TRIGGER ${name} AFTER UPDATE ON ${table}
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
  AND (${changedPayload})
BEGIN
  INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
  SELECT 'meal:'||NEW.${mealId},'meal',NEW.${mealId},${isMeal ? 'NEW.deleted_at IS NOT NULL' : '0'},
    CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000
  UNION ALL
  SELECT 'meal:'||OLD.${mealId},'meal',OLD.${mealId},${isMeal ? '1' : '0'},
    CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000
  WHERE OLD.${mealId} IS NOT NEW.${mealId}
  ON CONFLICT(entity_type,entity_id) DO UPDATE SET
    operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),
    deleted=excluded.deleted,payload_json=NULL,state='pending',last_error=NULL,updated_at=excluded.updated_at;
END;
`;
}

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
  {
    version: 14,
    sql: `
CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id=1),
  owner_user_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  cursor INTEGER NOT NULL DEFAULT 0,
  generation INTEGER NOT NULL DEFAULT 0,
  privacy_version TEXT,
  consented_at INTEGER,
  bootstrap_snapshot_id TEXT,
  bootstrap_offset INTEGER NOT NULL DEFAULT 0,
  bootstrap_complete INTEGER NOT NULL DEFAULT 0,
  bootstrap_manifest_json TEXT,
  disabled INTEGER NOT NULL DEFAULT 0,
  applying_remote INTEGER NOT NULL DEFAULT 0,
  reset_operation_id TEXT,
  reset_pending INTEGER NOT NULL DEFAULT 0,
  retry_after INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL DEFAULT 'idle',
  last_error TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE sync_outbox (
  operation_id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('meal','profile','nutrition_plan','weight_entry')),
  entity_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  deleted INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','isolated')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(entity_type,entity_id)
);
CREATE INDEX idx_sync_outbox_pending ON sync_outbox(state,updated_at);
CREATE TABLE sync_entity_versions (
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(entity_type,entity_id)
);
CREATE TABLE sync_conflicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  local_payload_json TEXT,
  remote_record_json TEXT,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX idx_sync_conflicts_entity ON sync_conflicts(entity_type,entity_id,created_at);
CREATE TABLE weight_entries (
  id TEXT PRIMARY KEY NOT NULL,
  measured_at INTEGER NOT NULL,
  weight_kg REAL NOT NULL CHECK (weight_kg >= 25 AND weight_kg <= 350),
  source TEXT NOT NULL CHECK (source IN ('profile','manual','cloud_sync')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_weight_entries_measured ON weight_entries(measured_at,id);

CREATE TRIGGER sync_meal_insert AFTER INSERT ON meals
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.id,'meal',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_meal_update AFTER UPDATE ON meals
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.id,'meal',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_meal_delete AFTER DELETE ON meals
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||OLD.id,'meal',OLD.id,1,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=1,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_photo_insert AFTER INSERT ON meal_photos
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_photo_update AFTER UPDATE ON meal_photos
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_photo_delete AFTER DELETE ON meal_photos
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||OLD.meal_id,'meal',OLD.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_food_insert AFTER INSERT ON food_items
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_food_update AFTER UPDATE ON food_items
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_food_delete AFTER DELETE ON food_items
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||OLD.meal_id,'meal',OLD.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_job_insert AFTER INSERT ON ai_jobs
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_job_update AFTER UPDATE ON ai_jobs
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_job_delete AFTER DELETE ON ai_jobs
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||OLD.meal_id,'meal',OLD.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_correction_insert AFTER INSERT ON meal_food_corrections
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_correction_update AFTER UPDATE ON meal_food_corrections
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||NEW.meal_id,'meal',NEW.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_correction_delete AFTER DELETE ON meal_food_corrections
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('meal:'||OLD.meal_id,'meal',OLD.meal_id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_profile_write AFTER INSERT ON health_profiles
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('profile:'||NEW.id,'profile',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_profile_update AFTER UPDATE ON health_profiles
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('profile:'||NEW.id,'profile',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_profile_delete AFTER DELETE ON health_profiles
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('profile:'||OLD.id,'profile',OLD.id,1,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=1,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_profile_details_insert AFTER INSERT ON app_settings WHEN NEW.key='health_profile_details_v1'
AND EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('profile:local','profile','local',0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_profile_details_update AFTER UPDATE ON app_settings WHEN NEW.key='health_profile_details_v1'
AND EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('profile:local','profile','local',0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_profile_details_delete AFTER DELETE ON app_settings WHEN OLD.key='health_profile_details_v1'
AND EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('profile:local','profile','local',0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_plan_insert AFTER INSERT ON nutrition_plans
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('nutrition_plan:'||NEW.id,'nutrition_plan',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_plan_update AFTER UPDATE ON nutrition_plans
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('nutrition_plan:'||NEW.id,'nutrition_plan',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_plan_delete AFTER DELETE ON nutrition_plans
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('nutrition_plan:'||OLD.id,'nutrition_plan',OLD.id,1,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=1,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_weight_insert AFTER INSERT ON weight_entries
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('weight_entry:'||NEW.id,'weight_entry',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_weight_update AFTER UPDATE ON weight_entries
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('weight_entry:'||NEW.id,'weight_entry',NEW.id,0,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=0,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
CREATE TRIGGER sync_weight_delete AFTER DELETE ON weight_entries
WHEN EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
BEGIN INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
VALUES('weight_entry:'||OLD.id,'weight_entry',OLD.id,1,CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000)
ON CONFLICT(entity_type,entity_id) DO UPDATE SET operation_id=lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),deleted=1,payload_json=NULL,state='pending',last_error=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000; END;
`,
  },
  {
    version: 15,
    sql: `
CREATE TABLE meal_days (
  statistics_date TEXT PRIMARY KEY NOT NULL,
  live_meals INTEGER NOT NULL CHECK (live_meals >= 0)
);
INSERT INTO meal_days(statistics_date,live_meals)
  SELECT statistics_date,COUNT(*) FROM meals
  WHERE deleted_at IS NULL AND status!='cancelled' GROUP BY statistics_date;
CREATE TRIGGER meal_days_insert AFTER INSERT ON meals
WHEN NEW.deleted_at IS NULL AND NEW.status!='cancelled'
BEGIN INSERT INTO meal_days(statistics_date,live_meals) VALUES(NEW.statistics_date,1)
ON CONFLICT(statistics_date) DO UPDATE SET live_meals=live_meals+1; END;
CREATE TRIGGER meal_days_delete AFTER DELETE ON meals
WHEN OLD.deleted_at IS NULL AND OLD.status!='cancelled'
BEGIN UPDATE meal_days SET live_meals=live_meals-1 WHERE statistics_date=OLD.statistics_date;
DELETE FROM meal_days WHERE live_meals=0; END;
CREATE TRIGGER meal_days_update AFTER UPDATE OF statistics_date,status,deleted_at ON meals
BEGIN
  UPDATE meal_days SET live_meals=live_meals-1
  WHERE OLD.deleted_at IS NULL AND OLD.status!='cancelled' AND statistics_date=OLD.statistics_date;
  DELETE FROM meal_days WHERE live_meals=0;
  INSERT INTO meal_days(statistics_date,live_meals)
  SELECT NEW.statistics_date,1 WHERE NEW.deleted_at IS NULL AND NEW.status!='cancelled'
  ON CONFLICT(statistics_date) DO UPDATE SET live_meals=live_meals+1;
END;
CREATE TRIGGER meal_days_purge_deleted AFTER DELETE ON meals
BEGIN DELETE FROM meal_days WHERE live_meals=0; END;
CREATE INDEX idx_meals_failed_current ON meals(statistics_date)
  WHERE deleted_at IS NULL AND status='failed_final';
`,
  },
  {
    version: 16,
    sql: `
CREATE TABLE meal_photo_backup (
  photo_id TEXT PRIMARY KEY NOT NULL REFERENCES meal_photos(id) ON DELETE CASCADE,
  generation INTEGER,
  confirmed_sha256 TEXT,
  retry_after INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE meal_photo_file_deletions (relative_path TEXT PRIMARY KEY NOT NULL);
CREATE TRIGGER queue_new_photo_backup AFTER INSERT ON meal_photos
WHEN NEW.status='local_saved'
  AND EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0)
  AND EXISTS (SELECT 1 FROM app_settings WHERE key='meal_photo_backup_consent' AND value='meal-photos-2026-11-26.1')
BEGIN INSERT INTO meal_photo_backup(photo_id) VALUES(NEW.id); END;
CREATE TRIGGER queue_deleted_photo_file AFTER UPDATE OF status ON meal_photos
WHEN NEW.status='deleted' AND OLD.status!='deleted'
BEGIN
  INSERT OR IGNORE INTO meal_photo_file_deletions(relative_path) VALUES(OLD.relative_path);
  DELETE FROM meal_photo_backup WHERE photo_id=OLD.id;
END;
`,
  },
  {
    version: 17,
    sql: `
ALTER TABLE meal_photo_backup ADD COLUMN consent_receipt TEXT;
DROP TRIGGER queue_new_photo_backup;
CREATE TRIGGER queue_new_photo_backup AFTER INSERT ON meal_photos
WHEN NEW.status='local_saved'
  AND EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND applying_remote=0
    AND disabled=0 AND reset_pending=0 AND privacy_version IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM app_settings WHERE key='meal_photo_backup_consent' AND value LIKE 'paused:%')
  AND EXISTS (SELECT 1 FROM app_settings WHERE key='meal_photo_account_consent'
    OR (key='meal_photo_backup_consent' AND value='meal-photos-2026-11-26.1'))
BEGIN
  INSERT INTO meal_photo_backup(photo_id,consent_receipt)
    VALUES(NEW.id,(SELECT value FROM app_settings WHERE key='meal_photo_account_consent'));
END;
`,
  },
  {
    version: 18,
    // A device allocates versions locally. Plan IDs remain unique when devices sync.
    sql: `
DROP INDEX idx_nutrition_plans_version;
CREATE INDEX idx_nutrition_plans_version ON nutrition_plans(version) WHERE version IS NOT NULL;
`,
  },
  {
    version: 19,
    sql: [
      syncMealUpdateTrigger('sync_meal_update', 'meals', 'id', [
        'client_op_id', 'captured_at_utc', 'local_tz_offset_min', 'statistics_date', 'meal_type',
        'status', 'revision', 'created_at', 'user_description',
      ]),
      syncMealUpdateTrigger('sync_photo_update', 'meal_photos', 'meal_id', [
        'id', 'meal_id', 'sha256', 'byte_size', 'width', 'height', 'capture_source', 'status', 'created_at',
      ]),
      syncMealUpdateTrigger('sync_food_update', 'food_items', 'meal_id', [
        'id', 'meal_id', 'meal_revision', 'display_name', 'status', 'kcal_est', 'kcal_low', 'kcal_high',
        'protein_g', 'fat_g', 'carbs_g', 'source_kind', 'source_ref', 'source_version', 'uncertainty_notes',
        'source_photo_id', 'source_job_id', 'candidate_index', 'intake_ratio',
      ]),
    ].join(''),
  },
  {
    version: 20,
    sql: `
CREATE INDEX idx_sync_outbox_invalid_operation ON sync_outbox(operation_id) WHERE ${INVALID_OPERATION_ID};
CREATE TRIGGER sync_manifest_insert AFTER INSERT ON sync_outbox
WHEN NEW.state='pending'
BEGIN
  UPDATE sync_state SET bootstrap_manifest_json='${CHANGED_INITIAL_MANIFEST_V2}'
  WHERE id=1 AND bootstrap_manifest_json='${INITIAL_MANIFEST_V2}';
END;
CREATE TRIGGER sync_manifest_update AFTER UPDATE OF operation_id,entity_type,entity_id,deleted,schema_version,payload_json,state ON sync_outbox
WHEN (OLD.state='pending' OR NEW.state='pending') AND (
  OLD.operation_id IS NOT NEW.operation_id OR OLD.entity_type IS NOT NEW.entity_type OR OLD.entity_id IS NOT NEW.entity_id
  OR OLD.deleted IS NOT NEW.deleted OR OLD.schema_version IS NOT NEW.schema_version
  OR OLD.payload_json IS NOT NEW.payload_json OR OLD.state IS NOT NEW.state
)
BEGIN
  UPDATE sync_state SET bootstrap_manifest_json='${CHANGED_INITIAL_MANIFEST_V2}'
  WHERE id=1 AND bootstrap_manifest_json='${INITIAL_MANIFEST_V2}';
END;
CREATE TRIGGER sync_manifest_delete AFTER DELETE ON sync_outbox
WHEN OLD.state='pending'
BEGIN
  UPDATE sync_state SET bootstrap_manifest_json='${CHANGED_INITIAL_MANIFEST_V2}'
  WHERE id=1 AND bootstrap_manifest_json='${INITIAL_MANIFEST_V2}';
END;
`,
  },
  {
    version: 21,
    sql: `
ALTER TABLE sync_state ADD COLUMN bootstrap_seed_table INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_state ADD COLUMN bootstrap_seed_after TEXT;
CREATE INDEX idx_sync_outbox_dirty ON sync_outbox(updated_at,entity_type,entity_id)
  WHERE state='pending' AND payload_json IS NULL;
`,
  },
  {
    version: 22,
    sql: `
ALTER TABLE sync_conflicts ADD COLUMN notice_generation INTEGER;
ALTER TABLE sync_conflicts ADD COLUMN notice_read_at INTEGER;
CREATE INDEX idx_sync_conflicts_unread ON sync_conflicts(notice_generation,id)
  WHERE notice_generation IS NOT NULL AND notice_read_at IS NULL;
`,
  },
  {
    version: 23,
    // A retained local JPEG can differ from the server's version of its photo ID.
    sql: `ALTER TABLE meal_photos ADD COLUMN remote_photo_json TEXT;`,
  },
  {
    version: 24,
    // Older clients could delete a photo while keeping its recorded nutrition.
    sql: `ALTER TABLE meal_photos ADD COLUMN nutrition_deleted INTEGER NOT NULL DEFAULT 0
      CHECK (nutrition_deleted=0 OR (nutrition_deleted=1 AND status='deleted'));`,
  },
  {
    version: 25,
    // NULL is a legacy restore for which sync never sent an attribution decision.
    sql: `
ALTER TABLE meals ADD COLUMN photo_removal_blocked INTEGER DEFAULT 0 CHECK (photo_removal_blocked IN (0,1));
UPDATE meals SET photo_removal_blocked=NULL WHERE deleted_at IS NULL
  AND id IN (SELECT meal_id FROM ai_jobs WHERE model='cloud_sync');
`,
  },
  {
    version: 26,
    // NULL keeps the legacy job-based inference; restored candidates persist the synced decision.
    sql: `ALTER TABLE meal_photos ADD COLUMN official INTEGER CHECK (official IN (0,1));`,
  },
  {
    version: 27,
    // A newer meal edit must not erase the server confirmation for an earlier photo deletion.
    sql: `ALTER TABLE meal_photos ADD COLUMN deletion_confirmed INTEGER NOT NULL DEFAULT 0
      CHECK (deletion_confirmed IN (0,1));`,
  },
];

export async function applyPragmas(db: SqlDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.execAsync('PRAGMA secure_delete = ON;');
  await db.execAsync('PRAGMA wal_autocheckpoint = 400;');
  await db.execAsync('PRAGMA cache_size = -8000;');
  await db.execAsync('PRAGMA busy_timeout = 4000;');
}

export async function migrate(rawDb: SqlDatabaseSource, now: number = Date.now()): Promise<number> {
  const db = createDatabaseScope(rawDb);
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
      if (m.version === 14) {
        await txn.runAsync(`INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at)
          SELECT 'legacy_profile_snapshot',updated_at,json_extract(input_json,'$.weightKg'),'profile',updated_at,updated_at
          FROM health_profiles WHERE id='local' AND json_type(input_json,'$.weightKg') IN ('integer','real')
          AND json_extract(input_json,'$.weightKg') BETWEEN 25 AND 350`);
      }
      await txn.runAsync('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [m.version, now]);
    });
    current = m.version;
  }
  return current;
}
