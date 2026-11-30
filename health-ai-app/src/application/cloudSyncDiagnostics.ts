import { AccountError } from './accounts/api.ts';
import { RemoteRecordDependencyError } from '../infrastructure/persistence/cloudSyncRepository.ts';
import { createDatabaseScope, type SqlDatabase, type SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';

export type SyncStage = 'preflight' | 'consent' | 'consent_apply' | 'manifest' | 'bootstrap' | 'bootstrap_apply'
  | 'serialize' | 'push_prepare' | 'push' | 'push_apply' | 'pull' | 'pull_apply' | 'reset'
  | 'status_start' | 'status_finish' | 'status_failure' | 'cycle';
export type SyncDiagnosticSink = (lines: string[]) => void;

const HK_UPGRADE_MS = Date.UTC(2026, 10, 27, 9, 5, 20);
const FIXED_CODES = new Set([
  'account_mismatch', 'agreement_version_changed', 'auth', 'bad_request', 'cursor_invalid', 'dataset_mismatch',
  'device_mismatch', 'error', 'forbidden', 'generation_changed', 'generation_cleanup_pending', 'idempotency_conflict',
  'invalid', 'invalid_params', 'invalid_response', 'isolated_operations', 'local_error', 'network', 'payload_too_large',
  'permanent', 'photo_consent_required', 'rate_limited', 'reauth', 'rejected', 'request_failed', 'reset_operation_missing',
  'reset_superseded', 'server', 'snapshot_changed', 'snapshot_expired', 'superseded', 'sync_consent_required',
  'sync_disabled', 'sync_operations_rejected', 'sync_unavailable', 'too_many_batches', 'too_many_pages',
]);
const cleanCode = (code: string | null) => code === null ? null : FIXED_CODES.has(code) ? code : 'other';
const UNIQUE_COLUMNS = new Set([
  'nutrition_plans.id', 'nutrition_plans.version', 'meals.id', 'meals.client_op_id', 'meal_photos.id',
  'meal_photos.relative_path', 'ai_jobs.id', 'ai_jobs.idempotency_key', 'food_items.id',
  'meal_food_corrections.id', 'meal_food_corrections.food_id', 'health_profiles.id', 'weight_entries.id',
  'app_settings.key', 'meal_days.statistics_date', 'meal_photo_backup.photo_id', 'meal_photo_file_deletions.relative_path',
  'sync_state.id', 'sync_entity_versions.entity_type,sync_entity_versions.entity_id',
]);

function failure(error: unknown) {
  if (error instanceof AccountError) return { type: 'account', code: cleanCode(error.code), errorStatus: error.status };
  if (error instanceof SyntaxError) return { type: 'invalid_json' };
  if (error instanceof RemoteRecordDependencyError) return { type: 'remote_dependency' };
  if (!(error instanceof Error)) return { type: 'unknown' };
  const message = error.message;
  if (/foreign key constraint|SQLITE_CONSTRAINT_FOREIGNKEY/i.test(message)) return { type: 'sqlite_foreign_key' };
  if (/unique constraint|SQLITE_CONSTRAINT_(?:UNIQUE|PRIMARYKEY)/i.test(message)) {
    const columns = /UNIQUE constraint failed: ([a-z_.]+(?:,\s*[a-z_.]+)*)/i.exec(message)?.[1]?.replace(/\s+/g, '');
    return { type: 'sqlite_unique', ...(columns && UNIQUE_COLUMNS.has(columns) ? { constraint: columns } : {}) };
  }
  if (/not null constraint|SQLITE_CONSTRAINT_NOTNULL/i.test(message)) return { type: 'sqlite_not_null' };
  if (/check constraint|SQLITE_CONSTRAINT_CHECK/i.test(message)) return { type: 'sqlite_check' };
  if (/SQLITE_|database is locked|NativeDatabase\./i.test(message)) return { type: 'sqlite' };
  if (message === '远端照片来源不一致') return { type: 'remote_photo_reference' };
  if (message === '远端任务来源不一致' || message === '远端食物来源与本机任务不一致') return { type: 'remote_job_reference' };
  if (message === '不支持的同步数据结构' || message.startsWith('远端')) return { type: 'remote_record' };
  return { type: 'local_error' };
}

type QueueGroup = {
  entity: 'meal' | 'profile' | 'nutrition_plan' | 'weight_entry'; state: 'pending' | 'isolated';
  deleted: number; payload: 'unserialized' | 'valid' | 'invalid'; lastError: string | null;
  count: number; attempted: number; beforeUpgrade: number;
};
type PersistedStatus = { lastStatus: string; lastError: string | null; bootstrapComplete: number };
const STATES = new Set(['idle', 'error', 'offline', 'backoff', 'syncing', 'consent_pending', 'reset_pending']);

export class CloudSyncDiagnostic {
  requested = false;
  private readonly events: object[] = [];
  private dropped = 0;
  private before: object[] = [];
  private readonly db: SqlDatabase;
  private readonly ownerCurrent: () => boolean;
  private readonly sink: SyncDiagnosticSink;

  constructor(db: SqlDatabaseSource, ownerCurrent: () => boolean, sink: SyncDiagnosticSink) {
    this.db = createDatabaseScope(db);
    this.ownerCurrent = ownerCurrent;
    this.sink = sink;
  }

  private record(event: object) {
    if (this.events.length < 120) this.events.push(event);
    else this.dropped++;
  }

  http(stage: SyncStage, status: number) { this.record({ stage, http: status }); }
  fail(stage: SyncStage, error: unknown) { this.record({ stage, outcome: 'failed', ...failure(error) }); }

  async observe<T>(stage: SyncStage, work: () => Promise<T>): Promise<T> {
    try {
      const result = await work();
      this.record({ stage, outcome: 'ok' });
      return result;
    } catch (error) {
      this.fail(stage, error);
      throw error;
    }
  }

  private async snapshot(point: 'before' | 'after'): Promise<object[]> {
    try {
      if (!this.ownerCurrent()) return [{ point, type: 'dataset_inactive' }];
      const rows: object[] = [];
      await this.db.readTransaction(async tx => {
        const status = await tx.getFirstAsync<PersistedStatus>(`SELECT last_status AS lastStatus, last_error AS lastError,
          bootstrap_complete AS bootstrapComplete FROM sync_state WHERE id=1`);
        const groups = await tx.getAllAsync<QueueGroup>(`SELECT entity_type AS entity,state,deleted,
          CASE WHEN payload_json IS NULL THEN 'unserialized' WHEN json_valid(payload_json) THEN 'valid' ELSE 'invalid' END AS payload,
          last_error AS lastError,COUNT(*) AS count,SUM(attempts>0) AS attempted,SUM(created_at<?) AS beforeUpgrade
          FROM sync_outbox GROUP BY entity,state,deleted,payload,last_error ORDER BY state='isolated' DESC,entity`, [HK_UPGRADE_MS]);
        const photos = await tx.getFirstAsync(`SELECT COUNT(*) AS total,COALESCE(SUM(confirmed_sha256 IS NULL),0) AS unconfirmed,
          COALESCE(SUM(confirmed_sha256 IS NULL AND failures>0),0) AS failed FROM meal_photo_backup`);
        const business = await tx.getFirstAsync(`SELECT
          (SELECT COUNT(*) FROM health_profiles) AS profiles,
          (SELECT COUNT(*) FROM nutrition_plans) AS plans,
          (SELECT COUNT(*) FROM nutrition_plans WHERE confirmed_at IS NOT NULL) AS confirmedPlans,
          (SELECT COUNT(*) FROM weight_entries WHERE deleted_at IS NULL) AS liveWeights,
          (SELECT COUNT(*) FROM weight_entries WHERE deleted_at IS NOT NULL) AS deletedWeights,
          (SELECT COUNT(*) FROM meals WHERE deleted_at IS NULL) AS liveMeals,
          (SELECT COUNT(*) FROM meals WHERE deleted_at IS NOT NULL) AS deletedMeals,
          (SELECT COUNT(*) FROM meal_photos WHERE status='local_saved') AS savedPhotos,
          (SELECT COUNT(*) FROM meal_photos WHERE status='deleted') AS deletedPhotos,
          (SELECT COUNT(*) FROM pragma_foreign_key_check) AS foreignKeyViolations`);
        rows.push({ point, persisted: status && {
          lastStatus: STATES.has(status.lastStatus) ? status.lastStatus : 'other',
          lastError: cleanCode(status.lastError), bootstrapComplete: !!status.bootstrapComplete,
        }, pending: groups.filter(group => group.state === 'pending').reduce((n, group) => n + group.count, 0),
        isolated: groups.filter(group => group.state === 'isolated').reduce((n, group) => n + group.count, 0),
        failed: groups.filter(group => group.state === 'isolated' || group.lastError !== null).reduce((n, group) => n + group.count, 0),
        photos, business, omittedGroups: Math.max(groups.length - 60, 0) });
        for (const group of groups.slice(0, 60)) rows.push({ point, ...group, lastError: cleanCode(group.lastError) });
      });
      return this.ownerCurrent() ? rows : [{ point, type: 'dataset_inactive' }];
    } catch (error) { return [{ point, ...failure(error) }]; }
  }

  async start() { this.before = await this.snapshot('before'); }

  async finish() {
    const after = await this.snapshot('after');
    try {
      this.sink([{ event: 'start' }, ...this.before, ...this.events, ...after,
        { event: 'done', dropped: this.dropped }].map(value => JSON.stringify(value)));
    } catch { /* Diagnostics never affect sync. */ }
  }
}
