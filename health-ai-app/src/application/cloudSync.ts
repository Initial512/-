import { withLocalActivity } from '../infrastructure/maintenanceLock.ts';
import { AccountError } from './accounts/api.ts';
import { guardDatabaseWithLease, type DatasetLease } from './accounts/datasets.ts';
import { CloudSyncDiagnostic, type SyncDiagnosticSink, type SyncStage } from './cloudSyncDiagnostics.ts';
import { HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION } from './accounts/agreements.ts';
import { PHOTO_ACCOUNT_CONSENT_SETTING } from './mealPhotoCloud.ts';
import {
  createDatabaseScope, isDatabaseScopeSource, registerDatabaseScope,
  type DatabaseScopeSource, type SqlDatabase, type SqlDatabaseSource, type SqlExecutor,
} from '../infrastructure/persistence/sqlDatabase.ts';
import { deleteBusinessData, GENERATION_CLEANUP_PENDING } from '../infrastructure/persistence/businessDataCleanup.ts';
import {
  applyRemoteRecord, applyRemoteRecords, getSyncState, prepareInitialManifest, readConflictContent, RemoteRecordDependencyError,
  serializeDirtyOutbox, withRemoteApplyGuard,
  type OutboxRow, type PhotoFileMatches, type SyncChange, type SyncEntityType, type SyncRecord, type SyncState,
} from '../infrastructure/persistence/cloudSyncRepository.ts';
import { clearRemovedPhotoResult } from '../infrastructure/persistence/mealPhotoRemovalRepository.ts';
import type { FileOps } from '../infrastructure/photos/photoStore.ts';

export type CloudSyncPhase = 'consent_required' | 'disabled' | 'syncing' | 'idle' | 'offline' | 'backoff' | 'reset_pending' | 'error';
/** throughId is the highest unread row ID included in this displayed snapshot. */
export type CloudSyncConflictNotice = {
  count: number; throughId: number; generation: number; ownerUserId: string; datasetId: string;
};
export type CloudSyncStatus = {
  phase: CloudSyncPhase; pending: number; lastError: string | null; retryAfter: number;
  consentChecked?: boolean; consentActive?: boolean; photoConsentActive?: boolean; canRevokeConsent?: boolean; bootstrapComplete?: boolean;
  conflictNotice?: CloudSyncConflictNotice;
};
export type CloudSyncCleanup = (mode: 'cloud_reset' | 'generation_changed', operationId: string | null) => Promise<void>;
type Authorized = (path: string, body?: unknown, method?: string, observeHttp?: (status: number) => void) => Promise<unknown>;
type PushOperation = {
  operation_id: string; entity_type: SyncEntityType; entity_id: string; base_revision: number;
  schema_version: number; deleted: boolean; payload: Record<string, unknown>;
};
type PushResult = {
  operation_id: string; status: string; entity_type: SyncEntityType; entity_id: string;
  revision: number; record?: SyncRecord;
};
const ENTITY_TYPES = new Set<SyncEntityType>(['meal', 'profile', 'nutrition_plan', 'weight_entry']);
const PAGE_LIMIT = 50;
export const HEALTH_SYNC_CONSENT_VERSION = 'health-privacy-2026-11-27.1';
const MAX_BATCHES_PER_RUN = 20;
const IDLE_SYNC_DELAYS = [30_000, 60_000, 120_000, 300_000] as const;

function invalid(): AccountError { return new AccountError(502, 'invalid_response'); }
function recoverableLocalError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String(error.code) : '';
  const message = error instanceof Error ? error.message : '';
  return /SQLITE_BUSY|SQLITE_LOCKED|database is locked/i.test(`${code} ${message}`);
}
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
}
function map(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function string(value: unknown): string { if (typeof value !== 'string' || !value) throw invalid(); return value; }
function number(value: unknown, integer = true): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || (integer && !Number.isSafeInteger(value)) || value < 0) throw invalid();
  return value;
}
function syncRecord(value: unknown, cursor?: number): SyncRecord | SyncChange {
  const row = map(value);
  const entityType = string(row.entity_type) as SyncEntityType;
  if (!ENTITY_TYPES.has(entityType) || typeof row.deleted !== 'boolean') throw invalid();
  if (row.payload !== null && (typeof row.payload !== 'object' || Array.isArray(row.payload))) throw invalid();
  return { ...(cursor === undefined ? {} : { cursor: number(cursor) }), entity_type: entityType, entity_id: string(row.entity_id),
    revision: number(row.revision), deleted: row.deleted, payload: row.payload as Record<string, unknown> | null };
}
function bootstrapResponse(value: unknown) {
  const row = map(value);
  if (!Array.isArray(row.records) || (row.next_offset !== null && typeof row.next_offset !== 'number')) throw invalid();
  return { snapshot_id: string(row.snapshot_id), generation: number(row.generation), cursor: number(row.cursor),
    records: row.records.map(item => syncRecord(item) as SyncRecord),
    next_offset: row.next_offset === null ? null : number(row.next_offset) };
}
function pullResponse(value: unknown) {
  const row = map(value);
  if (!Array.isArray(row.changes) || typeof row.has_more !== 'boolean') throw invalid();
  return { generation: number(row.generation), changes: row.changes.map(item => {
    const change = map(item); return syncRecord(change, number(change.cursor)) as SyncChange;
  }), next_cursor: number(row.next_cursor), has_more: row.has_more };
}
function pushResponse(value: unknown) {
  const row = map(value);
  if (!Array.isArray(row.results)) throw invalid();
  return { generation: number(row.generation), results: row.results.map(item => {
    const result = map(item); const entityType = string(result.entity_type) as SyncEntityType;
    if (!ENTITY_TYPES.has(entityType)) throw invalid();
    const parsed: PushResult = { operation_id: string(result.operation_id), status: string(result.status), entity_type: entityType,
      entity_id: string(result.entity_id), revision: number(result.revision),
      ...(result.record === undefined ? {} : { record: syncRecord(result.record) as SyncRecord }) };
    return parsed;
  }) };
}

export class CloudSyncController {
  private readonly db: SqlDatabase;
  private readonly statusDb: SqlDatabase;
  private readonly diagnosticDb: SqlDatabase;
  private readonly authorized: Authorized;
  private readonly ownerCurrent: () => boolean;
  private readonly ownerUserId: string;
  private readonly datasetId: string;
  private readonly newId: () => string;
  private readonly now: () => number;
  private readonly online?: () => Promise<boolean>;
  private readonly cleanup?: CloudSyncCleanup;
  private readonly debounceMs: number;
  private active = true;
  private automaticStarted: boolean;
  private paused = false;
  private idleLevel = 0;
  private retryFailures = 0;
  private retryNotBefore = 0;
  private serverRetryNotBefore = 0;
  private flight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queuedRunAt: number | null = null;
  private readonly remoteListeners = new Set<() => void>();
  private remoteRecordsChanged = false;
  private readonly afterSync?: () => void;
  private readonly photoFileMatches?: PhotoFileMatches;
  private readonly accountScopedConsent: boolean;
  private accountConsentChecked = false;
  private consentPromptHandled = false;
  private accountPhotoReceipt: string | null | undefined;
  private hasRevocableConsent = false;
  private changingConsent = false;
  private consentQueued = false;
  private consentFlight: Promise<void> | null = null;
  private resetFlight: Promise<void> | null = null;
  private resetting = false;
  private readonly sentUpdatedAt = new Map<string, number>();
  private diagnostic?: CloudSyncDiagnostic;
  private diagnosticSink?: SyncDiagnosticSink;
  private readonly diagnosticOnStart: boolean;

  constructor(options: {
    db: SqlDatabaseSource; authorized: Authorized; ownerCurrent: () => boolean; ownerUserId: string; datasetId: string;
    newId: () => string; now?: () => number; online?: () => Promise<boolean>; cleanup?: CloudSyncCleanup; afterSync?: () => void; debounceMs?: number;
    files?: Pick<FileOps, 'exists' | 'size' | 'sha256'>;
    deferAutomaticStart?: boolean;
    accountScopedConsent?: boolean;
    diagnosticSink?: SyncDiagnosticSink;
    diagnosticOnStart?: boolean;
  }) {
    this.db = createDatabaseScope(options.db);
    this.statusDb = createDatabaseScope(options.db);
    this.diagnosticDb = createDatabaseScope(options.db);
    this.authorized = options.authorized; this.ownerCurrent = options.ownerCurrent;
    this.ownerUserId = options.ownerUserId; this.datasetId = options.datasetId; this.newId = options.newId;
    this.now = options.now ?? Date.now; this.online = options.online; this.cleanup = options.cleanup;
    this.debounceMs = options.debounceMs ?? 750;
    this.afterSync = options.afterSync;
    const files = options.files;
    this.photoFileMatches = files ? async (path, sha256, byteSize) => (
      await files.exists(path) && await files.size(path) === byteSize && await files.sha256(path) === sha256
    ) : undefined;
    this.accountScopedConsent = options.accountScopedConsent ?? false;
    this.automaticStarted = !options.deferAutomaticStart;
    this.diagnosticSink = options.diagnosticSink;
    this.diagnosticOnStart = options.diagnosticOnStart === true;
  }

  start(): void {
    if (!this.active) return;
    this.paused = false;
    this.automaticStarted = true;
    this.idleLevel = 0;
    this.scheduleAt(this.now());
  }

  pause(): void {
    this.paused = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queuedRunAt = null;
  }

  notifyLocalChange(): void {
    if (!this.active || !this.automaticStarted) return;
    this.idleLevel = 0;
    this.scheduleAt(this.now() + this.debounceMs);
  }

  subscribeToRemoteChanges(listener: () => void): () => void {
    this.remoteListeners.add(listener);
    return () => { this.remoteListeners.delete(listener); };
  }

  private scheduleAt(runAt: number): void {
    if (!this.active || this.paused) return;
    runAt = Math.max(runAt, this.retryNotBefore, this.serverRetryNotBefore);
    if (this.flight || this.resetting || this.changingConsent) {
      this.queuedRunAt = Math.min(this.queuedRunAt ?? runAt, runAt);
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.onScheduledRun(runAt); }, Math.max(0, runAt - this.now()));
  }

  private onScheduledRun(runAt: number): void {
    if (!this.active) return;
    if (this.changingConsent || this.resetting) {
      this.scheduleAt(runAt);
      return;
    }
    void this.runNow();
  }

  async close(): Promise<void> {
    this.active = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queuedRunAt = null;
    this.remoteListeners.clear();
    await this.flight?.catch(() => undefined);
  }

  async getStatus(): Promise<CloudSyncStatus> {
    const consentChecked = this.accountConsentChecked;
    const state = await getSyncState(this.statusDb);
    const counts = await this.statusDb.getFirstAsync<{
      pending: number; isolated: number; count: number; throughId: number | null; generation: number | null;
    }>(`SELECT
      (SELECT COUNT(*) FROM sync_outbox WHERE state='pending') AS pending,
      (SELECT COUNT(*) FROM sync_outbox WHERE state='isolated') AS isolated, unread.*
      FROM (SELECT COUNT(*) AS count, MAX(id) AS throughId, MAX(generation) AS generation FROM (
        SELECT MAX(c.id) AS id, s.generation FROM sync_state s JOIN sync_conflicts c ON c.notice_generation=s.generation
        WHERE s.id=1 AND s.owner_user_id=? AND s.dataset_id=? AND s.reset_pending=0 AND c.notice_read_at IS NULL
        GROUP BY c.entity_type,c.entity_id
      )) AS unread`,
    [this.ownerUserId, this.datasetId]);
    const pending = (counts?.pending ?? 0) + (counts?.isolated ?? 0);
    if (!state) return { phase: 'disabled', pending, lastError: null, retryAfter: 0,
      ...(this.accountScopedConsent ? { consentChecked: false } : {}) };
    const consentEnabled = state.privacy_version === HEALTH_SYNC_CONSENT_VERSION;
    const current: CloudSyncPhase = state.disabled ? 'disabled'
      : !consentEnabled ? 'consent_required'
        : state.reset_pending ? 'reset_pending' : state.last_status === 'offline' ? 'offline'
        : state.last_status === 'backoff' ? 'backoff' : state.last_status === 'error' ? 'error'
          : state.last_status === 'syncing' || state.last_status === 'consent_pending' ? 'syncing' : 'idle';
    const phase = current === 'idle' && (counts?.isolated ?? 0) > 0 ? 'error' : current;
    const conflictNotice = counts?.throughId != null && counts.generation != null && this.active && this.ownerCurrent()
      ? { count: counts.count, throughId: counts.throughId, generation: counts.generation, ownerUserId: this.ownerUserId, datasetId: this.datasetId }
      : undefined;
    return { phase, pending, lastError: state.last_error ?? (phase === 'error' ? 'isolated_operations' : null), retryAfter: state.retry_after,
      bootstrapComplete: !!state.bootstrap_complete,
      ...(conflictNotice ? { conflictNotice } : {}),
      ...(this.accountScopedConsent ? { consentChecked, consentActive: consentEnabled,
        photoConsentActive: consentChecked && !!this.accountPhotoReceipt,
        canRevokeConsent: consentEnabled || this.hasRevocableConsent } : {}) };
  }

  async markConflictsRead(notice: CloudSyncConflictNotice): Promise<void> {
    if (notice.ownerUserId !== this.ownerUserId || notice.datasetId !== this.datasetId) return;
    await this.statusDb.transaction(async tx => {
      this.assertIdentity();
      await tx.runAsync(`UPDATE sync_conflicts SET notice_read_at=?
        WHERE notice_generation=? AND id<=? AND notice_read_at IS NULL AND EXISTS (
          SELECT 1 FROM sync_state WHERE id=1 AND owner_user_id=? AND dataset_id=? AND generation=? AND reset_pending=0
        )`, [this.now(), notice.generation, notice.throughId, this.ownerUserId, this.datasetId, notice.generation]);
    });
  }

  async shouldOfferConsent(): Promise<boolean> {
    if (!this.accountScopedConsent) return false;
    const state = await this.requireState(this.statusDb);
    const { enabled } = await this.readAccountConsent();
    return !enabled && !state.reset_pending && !this.consentPromptHandled;
  }

  /** This controller is recreated when a different login session opens the dataset. */
  dismissConsentPrompt(): void {
    this.consentPromptHandled = true;
  }

  async grantConsent(): Promise<void> {
    this.assertIdentity();
    if (this.accountScopedConsent) {
      await this.changeAccountConsent(true);
      return;
    }
    const prevReset = this.resetFlight;
    let retryAfter = 0;
    let tracked!: Promise<void>;
    tracked = (async () => {
      if (prevReset) await prevReset.catch(() => undefined);
      this.assertIdentity();
      const now = this.now();
      await this.statusDb.runAsync(`UPDATE sync_state SET privacy_version=?,consented_at=?,disabled=0,
        last_status=CASE WHEN reset_pending!=0 THEN last_status ELSE 'consent_pending' END,
        last_error=CASE WHEN reset_pending!=0 THEN last_error ELSE NULL END,
        retry_after=CASE WHEN reset_pending!=0 THEN retry_after ELSE 0 END,
        failures=CASE WHEN reset_pending!=0 THEN failures ELSE 0 END,
        updated_at=? WHERE id=1 AND owner_user_id=? AND dataset_id=?`,
      [HEALTH_SYNC_CONSENT_VERSION, now, now, this.ownerUserId, this.datasetId]);
      const state = await getSyncState(this.statusDb);
      retryAfter = state?.reset_pending ? state.retry_after : 0;
    })().finally(() => { if (this.consentFlight === tracked) this.consentFlight = null; });
    this.consentFlight = tracked;
    await tracked;
    this.scheduleAt(retryAfter);
  }

  async revokeConsent(): Promise<void> {
    await this.changeAccountConsent(false);
  }

  private async changeAccountConsent(enabled: boolean): Promise<void> {
    this.assertIdentity();
    if (this.consentQueued || this.changingConsent) throw new AccountError(409, 'sync_consent_busy');
    this.consentQueued = true;
    const prevReset = this.resetFlight;
    let preservedRetryAfter = 0;
    let work!: Promise<void>;
    work = (async () => {
      try {
        if (prevReset) await prevReset.catch(() => undefined);
        this.assertIdentity();
        this.changingConsent = true;
        await this.flight;
        this.assertIdentity();
        const state = await this.requireState();
        preservedRetryAfter = state.reset_pending ? state.retry_after : 0;
        let photoReceipt: string | null = null;
        if (enabled) {
          let receipt = await this.readAccountConsent();
          if (!receipt.photoReceipt) {
            const accepted = map(await this.authorized('/v1/sync/consent',
              { device_id: state.device_id, privacy_version: HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION }, 'POST'));
            if (accepted.status !== 'accepted') throw invalid();
            receipt = await this.readAccountConsent();
            if (!receipt.photoReceipt) throw invalid();
          }
          photoReceipt = receipt.photoReceipt;
        } else {
          try {
            const result = map(await this.authorized('/v1/sync/consent', undefined, 'DELETE'));
            if (result.enabled !== false) throw invalid();
          } catch (error) {
            // If the response was lost, clear the local receipt only when the server confirms no authorization remains.
            const receipt = await this.readAccountConsent().catch(() => null);
            if (!receipt || receipt.canRevoke) throw error;
          }
        }
        preservedRetryAfter = await this.cacheAccountConsent(enabled, photoReceipt, true);
        this.accountConsentChecked = true;
        this.hasRevocableConsent = enabled;
        this.dismissConsentPrompt();
      } finally {
        this.changingConsent = false;
        this.consentQueued = false;
        if (this.consentFlight === work) this.consentFlight = null;
        const queued = this.queuedRunAt;
        this.queuedRunAt = null;
        if (queued !== null && this.active) {
          this.scheduleAt(Math.max(queued, preservedRetryAfter));
        }
      }
    })();
    this.consentFlight = work;
    await work;
    if (enabled && this.automaticStarted) this.scheduleAt(preservedRetryAfter);
  }

  private async readAccountConsent() {
    const result = map(await this.send('/v1/sync/consent', undefined, 'GET').catch(error => {
      if (error instanceof AccountError && (error.status === 404 || error.status === 405)) this.accountConsentChecked = false;
      throw error;
    }));
    if (typeof result.enabled !== 'boolean') throw invalid();
    this.assertIdentity();
    const photoReceipt = result.photo_receipt;
    if (photoReceipt != null && (typeof photoReceipt !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(photoReceipt) || !result.enabled)) throw invalid();
    return { enabled: result.enabled, canRevoke: result.enabled || result.can_revoke === true,
      photoReceipt: photoReceipt ?? null };
  }

  private async cacheAccountConsent(enabled: boolean, photoReceipt: string | null, userAction = false): Promise<number> {
    this.assertIdentity();
    const now = this.now();
    let retryAfter = 0;
    await this.db.transaction(async tx => {
      const updated = await tx.runAsync(`UPDATE sync_state SET privacy_version=?,
        consented_at=CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(consented_at,?) END,
        disabled=CASE WHEN ?=1 THEN 0 ELSE disabled END,
        last_status=CASE WHEN reset_pending!=0 THEN last_status ELSE 'idle' END,
        last_error=CASE WHEN reset_pending!=0 THEN last_error ELSE NULL END,
        retry_after=CASE WHEN reset_pending!=0 THEN retry_after ELSE 0 END,
        failures=CASE WHEN reset_pending!=0 THEN failures ELSE 0 END,
        updated_at=?
        WHERE id=1 AND owner_user_id=? AND dataset_id=?`,
      [enabled ? HEALTH_SYNC_CONSENT_VERSION : null, enabled ? HEALTH_SYNC_CONSENT_VERSION : null, now,
        enabled && userAction ? 1 : 0, now, this.ownerUserId, this.datasetId]);
      if (!updated.changes) throw new AccountError(401, 'dataset_mismatch');
      const current = await tx.getFirstAsync<{ reset_pending: number; retry_after: number }>(
        'SELECT reset_pending,retry_after FROM sync_state WHERE id=1',
      );
      retryAfter = current?.reset_pending ? current.retry_after : 0;
      if (photoReceipt) await tx.runAsync(`INSERT INTO app_settings(key,value) VALUES(?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [PHOTO_ACCOUNT_CONSENT_SETTING, photoReceipt]);
      else await tx.runAsync('DELETE FROM app_settings WHERE key=?', [PHOTO_ACCOUNT_CONSENT_SETTING]);
    });
    this.accountPhotoReceipt = photoReceipt;
    return retryAfter;
  }

  /** Persists the destructive intent and clears this device before any network outcome is known. */
  async deleteAllCloudAndDeviceData(): Promise<void> {
    const prevReset = this.resetFlight;
    const prevConsent = this.consentFlight;
    let work!: Promise<void>;
    work = (async () => {
      if (prevReset) await prevReset.catch(() => undefined);
      if (prevConsent) await prevConsent.catch(() => undefined);
      while (this.flight || this.changingConsent) {
        const pending = this.changingConsent ? this.consentFlight : this.flight;
        await pending?.catch(() => undefined);
      }
      if (this.timer) { clearTimeout(this.timer); this.timer = null; }
      this.assertIdentity();
      this.resetting = true;
      try {
        const state = await this.requireState();
        if (state.privacy_version !== HEALTH_SYNC_CONSENT_VERSION) throw new AccountError(403, 'sync_consent_required');
        const operationId = state.reset_operation_id ?? this.newId();
        const resumingReset = state.reset_pending !== 0 && state.reset_operation_id !== null;
        const retryAfter = Math.max(this.serverRetryNotBefore, resumingReset ? state.retry_after : 0);
        await this.db.runAsync(`UPDATE sync_state SET reset_operation_id=?,reset_pending=1,disabled=0,last_status='reset_pending',
          last_error=NULL,retry_after=?,failures=0,updated_at=? WHERE id=1 AND owner_user_id=? AND dataset_id=?`,
        [operationId, retryAfter, this.now(), this.ownerUserId, this.datasetId]);
        await this.clearLocal('cloud_reset', operationId);
        this.retryNotBefore = 0;
      } finally {
        this.resetting = false;
      }
      await this.runNow();
    })().finally(() => {
      if (this.resetFlight === work) this.resetFlight = null;
    });
    this.resetFlight = work;
    await work;
  }

  runNow(trigger?: 'manual'): Promise<void> {
    if (!this.active || this.changingConsent || this.resetting) return Promise.resolve();
    if (trigger === 'manual') {
      this.paused = false;
      this.automaticStarted = true;
      this.idleLevel = 0;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.flight) {
      if (trigger === 'manual' && this.diagnostic) this.diagnostic.requested = true;
      return this.flight;
    }
    let completed: 'idle' | 'active' | null = null;
    const diagnostic = this.diagnostic = this.diagnosticSink
      ? new CloudSyncDiagnostic(this.diagnosticDb, this.ownerCurrent, this.diagnosticSink) : undefined;
    if (diagnostic) diagnostic.requested = trigger === 'manual' || this.diagnosticOnStart;
    const cycle = (diagnostic ? diagnostic.start().then(() => this.cycle()) : this.cycle()).then(result => { completed = result; });
    const work = cycle.catch(error => {
      diagnostic?.fail('cycle', error);
      return this.observe('status_failure', () => this.handleFailure(error));
    }).finally(async () => {
      if (diagnostic?.requested) {
        this.diagnosticSink = undefined;
        await diagnostic.finish();
      }
      this.diagnostic = undefined;
      if (this.flight === work) {
        this.flight = null;
        const queued = this.queuedRunAt;
        this.queuedRunAt = null;
        if (queued !== null && this.active) this.scheduleAt(queued);
        else if (completed && this.active && this.automaticStarted && !this.paused && this.ownerCurrent()) {
          const lastLevel = IDLE_SYNC_DELAYS.length - 1;
          const delay = completed === 'idle' ? IDLE_SYNC_DELAYS[Math.min(this.idleLevel, lastLevel)]! : IDLE_SYNC_DELAYS[0];
          this.idleLevel = completed === 'idle' ? Math.min(this.idleLevel + 1, lastLevel) : 0;
          this.scheduleAt(this.now() + delay);
        }
        if (this.remoteRecordsChanged) {
          this.remoteRecordsChanged = false;
          for (const listener of this.remoteListeners) listener();
        }
      }
    });
    this.flight = work;
    return work;
  }

  private observe<T>(stage: SyncStage, work: () => Promise<T>): Promise<T> {
    return this.diagnostic ? this.diagnostic.observe(stage, work) : work();
  }

  private send(path: string, body: unknown, method: string): Promise<unknown> {
    const diagnostic = this.diagnostic;
    if (!diagnostic) return this.authorized(path, body, method);
    const stage = path.slice('/v1/sync/'.length) as SyncStage;
    return this.authorized(path, body, method, status => diagnostic.http(stage, status));
  }

  private assertIdentity(): void {
    if (!this.active || !this.ownerCurrent()) throw new AccountError(401, 'account_mismatch');
  }
  private async requireState(db: SqlExecutor = this.db): Promise<SyncState> {
    this.assertIdentity();
    const state = await getSyncState(db);
    if (!state || state.owner_user_id !== this.ownerUserId || state.dataset_id !== this.datasetId) throw new AccountError(401, 'dataset_mismatch');
    return state;
  }
  private async request(path: string, body: unknown): Promise<unknown> {
    const before = await this.requireState();
    if (before.disabled) throw new AccountError(409, 'sync_disabled');
    const result = await this.send(path, body, 'POST');
    const after = await this.requireState();
    if (before.device_id !== after.device_id) throw new AccountError(401, 'device_mismatch');
    if (after.disabled) throw new AccountError(409, 'sync_disabled');
    if (before.reset_operation_id !== after.reset_operation_id || before.reset_pending !== after.reset_pending) throw new AccountError(409, 'reset_superseded');
    return result;
  }

  private async cycle(): Promise<'idle' | 'active' | null> {
    let state = await this.observe('preflight', () => this.requireState());
    if (state.reset_pending === GENERATION_CLEANUP_PENDING) {
      if (state.retry_after > this.now()) this.scheduleAt(state.retry_after);
      else await this.finishGenerationCleanup();
      return null;
    }
    if (!this.accountScopedConsent && (state.disabled || state.privacy_version !== HEALTH_SYNC_CONSENT_VERSION)) return null;
    if (this.online && !await this.online()) {
      await this.observe('status_finish', () => this.db.runAsync("UPDATE sync_state SET last_status='offline',updated_at=? WHERE id=1", [this.now()]));
      return null;
    }
    const retryAfter = Math.max(state.retry_after, this.retryNotBefore, this.serverRetryNotBefore);
    if (retryAfter > this.now()) { this.scheduleAt(retryAfter); return null; }
    if (this.accountScopedConsent) {
      const receipt = await this.observe('consent', () => this.readAccountConsent());
      if (this.changingConsent) return null;
      const cachedPhotoReceipt = await this.db.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key=?', [PHOTO_ACCOUNT_CONSENT_SETTING]);
      if ((state.privacy_version === HEALTH_SYNC_CONSENT_VERSION) !== receipt.enabled ||
        (cachedPhotoReceipt?.value ?? null) !== receipt.photoReceipt) {
        await this.observe('consent_apply', () => this.cacheAccountConsent(receipt.enabled, receipt.photoReceipt));
      }
      this.accountPhotoReceipt = receipt.photoReceipt;
      this.accountConsentChecked = true;
      this.hasRevocableConsent = receipt.canRevoke;
      state = await this.requireState();
    }
    if (state.disabled || state.privacy_version !== HEALTH_SYNC_CONSENT_VERSION || this.changingConsent) return null;
    const consentPending = !this.accountScopedConsent && state.last_status === 'consent_pending';
    await this.observe('status_start', () => this.db.runAsync("UPDATE sync_state SET last_status='syncing',last_error=NULL,updated_at=? WHERE id=1", [this.now()]));
    state = await this.requireState();
    if (consentPending) {
      await this.request('/v1/sync/consent', { device_id: state.device_id, privacy_version: state.privacy_version });
    }
    if (state.reset_pending) {
      if (state.reset_pending === 1 && state.reset_operation_id) await this.clearLocal('cloud_reset', state.reset_operation_id);
      state = await this.requireState();
      await this.sendReset(state);
      state = await this.requireState();
    }
    state = await this.requireState();
    if (!state.bootstrap_complete) {
      if (!state.has_bootstrap_manifest && !state.bootstrap_snapshot_id) {
        await this.observe('manifest', () => withLocalActivity(() => prepareInitialManifest(this.db, this.now())));
        state = await this.requireState();
        if (this.changingConsent || state.disabled || state.reset_pending || !state.has_bootstrap_manifest) return null;
      }
      await this.observe('bootstrap', () => this.bootstrap());
    }
    await this.observe('serialize', () => withLocalActivity(() => serializeDirtyOutbox(this.db, this.now())));
    await this.observe('push', () => this.pushPending());
    const pullEmpty = await this.observe('pull', () => this.pull());
    await this.observe('status_finish', async () => {
      await this.db.runAsync(`UPDATE sync_state SET last_status='idle',last_error=NULL,failures=0,retry_after=0,updated_at=?
        WHERE id=1 AND owner_user_id=? AND dataset_id=?`, [this.now(), this.ownerUserId, this.datasetId]);
    });
    this.retryNotBefore = 0;
    this.serverRetryNotBefore = 0;
    const left = await this.db.getFirstAsync('SELECT 1 FROM sync_outbox WHERE payload_json IS NULL');
    if (!left) await this.db.runAsync('UPDATE sync_state SET bootstrap_manifest_json=NULL WHERE id=1 AND bootstrap_complete=1 AND NOT EXISTS (SELECT 1 FROM sync_outbox)');
    this.afterSync?.();
    const pending = await this.db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE state='pending' LIMIT 1");
    this.retryFailures = 0;
    return pullEmpty && !pending ? 'idle' : 'active';
  }

  private async bootstrap(): Promise<void> {
    let buffered: SyncRecord[] = [];
    let prefetch: { snapshotId: string; offset: number } | null = null;
    for (let pages = 0; pages < 1000; pages++) {
      const state = await this.requireState();
      if (state.bootstrap_complete) return;
      const snapshotId = prefetch?.snapshotId ?? state.bootstrap_snapshot_id;
      const offset = prefetch?.offset ?? state.bootstrap_offset;
      const response = bootstrapResponse(await this.request('/v1/sync/bootstrap', {
        device_id: state.device_id, ...(snapshotId ? { snapshot_id: snapshotId } : {}),
        ...(state.generation > 0 ? { generation: state.generation } : {}),
        ...(offset ? { offset } : {}), limit: PAGE_LIMIT,
      }));
      if (state.generation > 0 && state.generation !== response.generation) throw new AccountError(409, 'generation_changed');
      if (snapshotId && response.snapshot_id !== snapshotId) throw invalid();
      const complete = response.next_offset === null;
      const records = [...buffered, ...response.records];
      try {
        let applied = false;
        await this.observe('bootstrap_apply', () => withLocalActivity(() => this.db.transaction(async tx => {
          const current = await getSyncState(tx);
          if (!current || current.owner_user_id !== this.ownerUserId || current.dataset_id !== this.datasetId || current.device_id !== state.device_id) throw new AccountError(401, 'superseded');
          if (current.disabled || current.reset_pending) throw new AccountError(409, 'sync_disabled');
          if (current.bootstrap_snapshot_id && current.bootstrap_snapshot_id !== response.snapshot_id) throw new AccountError(409, 'snapshot_changed');
          await withRemoteApplyGuard(tx, async () => {
            applied = await applyRemoteRecords(tx, records, this.now());
            await tx.runAsync(`UPDATE sync_state SET bootstrap_snapshot_id=?,bootstrap_offset=?,generation=?,
              bootstrap_complete=?,cursor=CASE WHEN ?=1 THEN ? ELSE cursor END,updated_at=? WHERE id=1`,
            [response.snapshot_id, response.next_offset ?? offset, response.generation, complete ? 1 : 0,
              complete ? 1 : 0, response.cursor, this.now()]);
          });
        })));
        if (applied) this.remoteRecordsChanged = true;
        buffered = [];
        prefetch = null;
      } catch (error) {
        // 父记录可能在后续页；整批缓冲记录未全部应用前，不提交任何记录或游标。
        if (error instanceof RemoteRecordDependencyError && response.next_offset !== null) {
          buffered = records;
          prefetch = { snapshotId: response.snapshot_id, offset: response.next_offset };
          continue;
        }
        throw error;
      }
      if (complete) return;
    }
    throw new AccountError(502, 'too_many_pages');
  }

  private async loadBatch(): Promise<{ row: OutboxRow; baseRevision: number }[]> {
    let result: { row: OutboxRow; baseRevision: number }[] = [];
    await this.db.transaction(async tx => {
      const rows = await tx.getAllAsync<OutboxRow & { base_revision: number | null }>(`SELECT o.*,v.revision AS base_revision
        FROM sync_outbox o LEFT JOIN sync_entity_versions v ON v.entity_type=o.entity_type AND v.entity_id=o.entity_id
        WHERE o.state='pending' AND o.payload_json IS NOT NULL ORDER BY o.updated_at,o.operation_id LIMIT ?`, [PAGE_LIMIT]);
      result = rows.map(row => ({ row, baseRevision: row.base_revision ?? 0 }));
      if (rows.length) await tx.runAsync(`UPDATE sync_outbox SET attempts=attempts+1
        WHERE operation_id IN (${rows.map(() => '?').join(',')})`, rows.map(row => row.operation_id));
    });
    return result;
  }

  private async pushPending(): Promise<void> {
    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      await this.observe('serialize', () => withLocalActivity(() => serializeDirtyOutbox(this.db, this.now())));
      const loaded = await this.observe('push_prepare', () => this.loadBatch());
      if (!loaded.length) return;
      const state = await this.requireState();
      const operations: PushOperation[] = loaded.map(({ row, baseRevision }) => ({
        operation_id: row.operation_id, entity_type: row.entity_type, entity_id: row.entity_id, base_revision: baseRevision,
        schema_version: row.schema_version, deleted: !!row.deleted, payload: JSON.parse(row.payload_json!) as Record<string, unknown>,
      }));
      this.sentUpdatedAt.clear();
      for (const { row } of loaded) this.sentUpdatedAt.set(row.operation_id, row.updated_at);
      let response: ReturnType<typeof pushResponse>;
      try {
        response = pushResponse(await this.request('/v1/sync/push', { device_id: state.device_id, batch_id: this.newId(),
          generation: state.generation, operations }));
      } catch (error) {
        if (error instanceof AccountError && error.kind === 'invalid' && error.code !== 'generation_changed') {
          if (operations.length === 1) {
            await this.isolateOperations(operations, error.code);
            throw error;
          }
          // Validation is request-wide on the server. Retry a rejected batch separately so
          // one malformed aggregate cannot isolate otherwise valid health records.
          let rejected = false;
          for (const operation of operations) {
            let single: ReturnType<typeof pushResponse>;
            try {
              single = pushResponse(await this.request('/v1/sync/push', {
                device_id: state.device_id, batch_id: this.newId(), generation: state.generation, operations: [operation],
              }));
            } catch (singleError) {
              if (singleError instanceof AccountError && singleError.kind === 'invalid' && singleError.code !== 'generation_changed') {
                await this.isolateOperations([operation], singleError.code);
                rejected = true;
                continue;
              }
              throw singleError;
            }
            if (single.generation !== state.generation) throw new AccountError(409, 'generation_changed');
            await this.observe('push_apply', () => this.applyPushResults([operation], single.results, state.generation));
          }
          if (rejected) throw new AccountError(422, 'sync_operations_rejected');
          return;
        }
        throw error;
      }
      if (response.generation !== state.generation) throw new AccountError(409, 'generation_changed');
      await this.observe('push_apply', () => this.applyPushResults(operations, response.results, state.generation));
    }
    throw new AccountError(502, 'too_many_batches');
  }

  private async isolateOperations(operations: PushOperation[], reason: string): Promise<void> {
    await this.db.transaction(async tx => {
      for (const operation of operations) {
        const sentUpdatedAt = this.sentUpdatedAt.get(operation.operation_id);
        if (sentUpdatedAt === undefined) continue;
        await tx.runAsync(`UPDATE sync_outbox SET state='isolated',last_error=?,updated_at=?
          WHERE operation_id=? AND updated_at=?`, [reason, this.now(), operation.operation_id, sentUpdatedAt]);
      }
      await tx.runAsync("UPDATE sync_state SET last_status='error',last_error=?,updated_at=? WHERE id=1", [reason, this.now()]);
    });
  }

  private async applyPushResults(operations: PushOperation[], results: PushResult[], generation: number): Promise<void> {
    if (results.length !== operations.length) throw invalid();
    const byId = new Map(operations.map(operation => [operation.operation_id, operation]));
    let appliedVisible = false;
    let photoRemovalConfirmed = false;
    await withLocalActivity(() => this.db.transaction(async tx => {
      const syncState = await this.requireState(tx);
      if (syncState.disabled || syncState.reset_pending) throw new AccountError(409, 'sync_disabled');
      if (syncState.generation !== generation) throw new AccountError(409, 'superseded');
      await withRemoteApplyGuard(tx, async () => {
        const params: string[] = [];
        const where = operations.map(operation => {
          params.push(operation.entity_type, operation.entity_id);
          return '(entity_type=? AND entity_id=?)';
        }).join(' OR ');
        const outboxRows = operations.length
          ? await tx.getAllAsync<OutboxRow>(`SELECT * FROM sync_outbox WHERE ${where}`, params) : [];
        const outboxByEntity = new Map(outboxRows.map(row => [`${row.entity_type}\0${row.entity_id}`, row]));
        for (const result of results) {
          const sent = byId.get(result.operation_id);
          if (!sent || sent.entity_type !== result.entity_type || sent.entity_id !== result.entity_id) throw invalid();
          if (result.status === 'generation_changed') throw new AccountError(409, 'generation_changed');
          const sentJson = JSON.stringify(sent.payload);
          const key = `${sent.entity_type}\0${sent.entity_id}`;
          const latest = outboxByEntity.get(key);
          const current = latest?.operation_id === sent.operation_id ? latest : undefined;
          const superseded = latest && latest.operation_id !== sent.operation_id && latest.state === 'pending' ? latest : undefined;
          const unchanged = current?.payload_json === sentJson && current.updated_at === this.sentUpdatedAt.get(sent.operation_id);
          if (['error', 'invalid', 'permanent', 'rejected'].includes(result.status)) {
            if (unchanged) {
              const updatedAt = this.now();
              await tx.runAsync("UPDATE sync_outbox SET state='isolated',last_error=?,updated_at=? WHERE operation_id=?", [result.status, updatedAt, sent.operation_id]);
              outboxByEntity.set(key, { ...current!, state: 'isolated', last_error: result.status, updated_at: updatedAt });
            }
            continue;
          }
          const conflict = result.status === 'conflict';
          if (!conflict && !['accepted', 'duplicate'].includes(result.status)) throw invalid();
          if (conflict && !result.record) throw invalid();
          const record = result.record;
          if (record && (record.entity_type !== sent.entity_type || record.entity_id !== sent.entity_id)) throw invalid();
          // Older servers reject a delete with no acknowledged create revision. A replay
          // of that rejection can be labelled duplicate. Keep the local tombstone and
          // retry against the returned revision with a new idempotency key.
          if (unchanged && sent.entity_type === 'meal' && sent.deleted && sent.base_revision === 0
              && (conflict || result.status === 'duplicate') && record && !record.deleted && record.revision > 0) {
            const now = this.now();
            const operationId = this.newId();
            await tx.runAsync(`INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES(?,?,?,?)
              ON CONFLICT(entity_type,entity_id) DO UPDATE SET revision=MAX(revision,excluded.revision),updated_at=excluded.updated_at`,
            [sent.entity_type, sent.entity_id, record.revision, now]);
            await tx.runAsync(`UPDATE sync_outbox SET operation_id=?,attempts=0,last_error=NULL,updated_at=? WHERE operation_id=?`,
              [operationId, now, sent.operation_id]);
            outboxByEntity.set(key, { ...current!, operation_id: operationId, attempts: 0, last_error: null, updated_at: now });
            continue;
          }
          if (unchanged) {
            await tx.runAsync('DELETE FROM sync_outbox WHERE operation_id=?', [sent.operation_id]);
            outboxByEntity.delete(key);
          }
          let noticeGeneration: number | null = null;
          let linearSuperseded = false;
          if (record) {
            // A newer local afterimage descends from this accepted payload. Only then is advancing
            // its merge base safe; a server-merged or pulled record must not be treated as its base.
            linearSuperseded = !!superseded && !conflict && record.deleted === sent.deleted
              && (sent.deleted || canonical(record.payload) === canonical(sent.payload));
            if (linearSuperseded) {
              await tx.runAsync(`INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES(?,?,?,?)
                ON CONFLICT(entity_type,entity_id) DO UPDATE SET revision=MAX(revision,excluded.revision),updated_at=excluded.updated_at`,
              [sent.entity_type, sent.entity_id, result.revision, this.now()]);
            } else {
              const visibleChange = record.deleted !== sent.deleted
                || (!record.deleted && canonical(record.payload) !== canonical(sent.payload));
              const now = this.now();
              const before = conflict ? canonical(await readConflictContent(tx, record, now)) : null;
              const rejectedMealAttempt = unchanged && !sent.deleted && (conflict || result.status === 'duplicate')
                ? sent.payload : undefined;
              if (await applyRemoteRecord(tx, record, now, conflict && unchanged, rejectedMealAttempt, this.photoFileMatches)) {
                if (conflict && before !== canonical(await readConflictContent(tx, record, now))) noticeGeneration = generation;
                if (visibleChange || noticeGeneration !== null) appliedVisible = true;
              }
            }
          } else if (unchanged) {
            await tx.runAsync(`INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES(?,?,?,?)
              ON CONFLICT(entity_type,entity_id) DO UPDATE SET revision=MAX(revision,excluded.revision),updated_at=excluded.updated_at`,
            [sent.entity_type, sent.entity_id, result.revision, this.now()]);
          }
          if (sent.entity_type === 'meal' && !sent.deleted) {
            if (unchanged) {
              const confirmed = await tx.getAllAsync<{ id: string }>(
                "SELECT id FROM meal_photos WHERE meal_id=? AND status='deleted' AND nutrition_deleted=1",
                [sent.entity_id],
              );
              for (const photo of confirmed) await clearRemovedPhotoResult(tx, sent.entity_id, photo.id);
            } else if (linearSuperseded && Array.isArray(sent.payload.photos)) {
              for (const item of sent.payload.photos) {
                const photo = item && typeof item === 'object' ? item as Record<string, unknown> : null;
                if (photo && typeof photo.id === 'string' && photo.status === 'deleted' && photo.nutrition_deleted === true) {
                  await clearRemovedPhotoResult(tx, sent.entity_id, photo.id);
                }
              }
            } else if (conflict && superseded && record && record.payload && Array.isArray(sent.payload.photos) && Array.isArray(record.payload.photos)) {
              const remotePhotos = new Map(record.payload.photos.flatMap(item => {
                const photo = item && typeof item === 'object' ? item as Record<string, unknown> : null;
                return photo && typeof photo.id === 'string' ? [[photo.id, photo] as const] : [];
              }));
              for (const item of sent.payload.photos) {
                const photo = item && typeof item === 'object' ? item as Record<string, unknown> : null;
                if (!photo || typeof photo.id !== 'string' || photo.meal_id !== sent.entity_id
                  || photo.status !== 'deleted' || photo.nutrition_deleted !== true) continue;
                const remote = remotePhotos.get(photo.id);
                if (remote?.meal_id !== sent.entity_id || remote.status !== 'deleted' || remote.nutrition_deleted !== true) continue;
                const confirmed = await tx.runAsync(`UPDATE meal_photos SET deletion_confirmed=1
                  WHERE meal_id=? AND id=? AND status='deleted' AND nutrition_deleted=1`, [sent.entity_id, photo.id]);
                if (confirmed.changes) {
                  await clearRemovedPhotoResult(tx, sent.entity_id, photo.id);
                  photoRemovalConfirmed = true;
                }
              }
            }
          }
          if (conflict) await tx.runAsync(`INSERT INTO sync_conflicts(operation_id,entity_type,entity_id,local_payload_json,remote_record_json,reason,created_at,resolved_at,notice_generation)
            VALUES(?,?,?,?,?,?,?,?,?)`, [sent.operation_id, sent.entity_type, sent.entity_id, sentJson, JSON.stringify(result.record), result.status,
            this.now(), this.now(), noticeGeneration]);
        }
      });
    }));
    if (photoRemovalConfirmed) this.afterSync?.();
    if (appliedVisible) this.remoteRecordsChanged = true;
  }

  private async pull(): Promise<boolean> {
    let buffered: SyncChange[] = [];
    let prefetchCursor: number | null = null;
    let empty = true;
    for (let pages = 0; pages < 1000; pages++) {
      const state = await this.requireState();
      const requestCursor = prefetchCursor ?? state.cursor;
      const response = pullResponse(await this.request('/v1/sync/pull', { device_id: state.device_id, cursor: requestCursor,
        limit: PAGE_LIMIT, generation: state.generation }));
      empty = empty && response.changes.length === 0;
      if (response.generation !== state.generation) throw new AccountError(409, 'generation_changed');
      const changes = [...buffered, ...response.changes];
      try {
        let applied = false;
        await this.observe('pull_apply', () => withLocalActivity(() => this.db.transaction(async tx => {
          const current = await getSyncState(tx);
          if (!current || current.owner_user_id !== this.ownerUserId || current.dataset_id !== this.datasetId
            || current.cursor !== state.cursor || current.generation !== state.generation) throw new AccountError(409, 'superseded');
          if (current.disabled || current.reset_pending) throw new AccountError(409, 'sync_disabled');
          await withRemoteApplyGuard(tx, async () => {
            applied = await applyRemoteRecords(tx, changes, this.now());
            await tx.runAsync('UPDATE sync_state SET cursor=?,updated_at=? WHERE id=1', [response.next_cursor, this.now()]);
          });
        })));
        if (applied) this.remoteRecordsChanged = true;
        buffered = [];
        prefetchCursor = null;
      } catch (error) {
        // 持久化游标仍位于全部缓冲变更之前，中断后可直接重取，不会跳过记录。
        if (error instanceof RemoteRecordDependencyError && response.has_more) {
          buffered = changes;
          prefetchCursor = response.next_cursor;
          continue;
        }
        throw error;
      }
      if (!response.has_more) return empty;
    }
    throw new AccountError(502, 'too_many_pages');
  }

  private async sendReset(state: SyncState): Promise<void> {
    const operationId = state.reset_operation_id;
    if (!operationId) throw new AccountError(400, 'reset_operation_missing');
    const response = await this.request('/v1/sync/reset', { device_id: state.device_id, operation_id: operationId, generation: state.generation });
    const generation = response === undefined ? state.generation + 1 : number(map(response).generation);
    await this.db.runAsync(`UPDATE sync_state SET reset_pending=0,reset_operation_id=NULL,generation=?,cursor=0,bootstrap_snapshot_id=NULL,
      bootstrap_offset=0,bootstrap_complete=0,bootstrap_manifest_json=NULL,bootstrap_seed_table=0,bootstrap_seed_after=NULL,last_status='syncing',updated_at=?
      WHERE id=1 AND reset_operation_id=? AND owner_user_id=? AND dataset_id=?`,
    [generation, this.now(), operationId, this.ownerUserId, this.datasetId]);
  }

  private async clearLocal(mode: 'cloud_reset' | 'generation_changed', operationId: string | null): Promise<void> {
    if (this.cleanup) return this.cleanup(mode, operationId);
    await clearSyncBusinessData(this.db, this.now(), mode === 'generation_changed');
  }

  private async finishGenerationCleanup(): Promise<void> {
    try {
      await this.clearLocal('generation_changed', null);
      await this.requireState();
      await this.db.runAsync(`UPDATE sync_state SET generation=0,cursor=0,bootstrap_snapshot_id=NULL,bootstrap_offset=0,bootstrap_complete=0,
        bootstrap_manifest_json=NULL,bootstrap_seed_table=0,bootstrap_seed_after=NULL,reset_pending=0,reset_operation_id=NULL,last_status='idle',last_error=NULL,retry_after=0,failures=0,updated_at=?
        WHERE id=1 AND owner_user_id=? AND dataset_id=?`, [this.now(), this.ownerUserId, this.datasetId]);
      this.scheduleAt(this.now());
    } catch {
      if (!this.active || !this.ownerCurrent()) return;
      const state = await this.requireState();
      const delay = Math.min(60_000, 1000 * 2 ** Math.min(6, state.failures));
      const now = this.now();
      const retryAfter = now + delay;
      await this.db.runAsync(`UPDATE sync_state SET last_status='backoff',last_error='generation_cleanup_pending',
        failures=failures+1,retry_after=?,reset_pending=?,updated_at=? WHERE id=1 AND owner_user_id=? AND dataset_id=?`,
      [retryAfter, GENERATION_CLEANUP_PENDING, now, this.ownerUserId, this.datasetId]);
      this.scheduleAt(retryAfter);
    }
  }

  private async handleFailure(error: unknown): Promise<void> {
    if (!this.active) return;
    if (error instanceof AccountError && (error.code === 'snapshot_expired' || error.code === 'snapshot_changed')) {
      await this.db.runAsync(`UPDATE sync_state SET bootstrap_snapshot_id=NULL,bootstrap_offset=0,bootstrap_complete=0
        WHERE id=1 AND owner_user_id=? AND dataset_id=?`, [this.ownerUserId, this.datasetId]);
      this.scheduleAt(this.now());
      return;
    }
    if (error instanceof AccountError && error.code === 'generation_changed') {
      await this.requireState();
      await this.db.runAsync(`UPDATE sync_state SET reset_pending=?,reset_operation_id=NULL,retry_after=0,failures=0,
        updated_at=? WHERE id=1 AND owner_user_id=? AND dataset_id=?`,
      [GENERATION_CLEANUP_PENDING, this.now(), this.ownerUserId, this.datasetId]);
      await this.finishGenerationCleanup();
      return;
    }
    const now = this.now();
    const transient = (error instanceof AccountError && (error.kind === 'network' || error.kind === 'server' || error.kind === 'limited'))
      || recoverableLocalError(error);
    this.retryFailures = transient ? this.retryFailures + 1 : 0;
    const delayFor = (failure: number) => {
      const backoff = Math.min(60_000, 1000 * 2 ** Math.min(6, failure - 1));
      const jitter = Math.floor(Math.random() * Math.min(1000, backoff));
      return error instanceof AccountError && error.retryAfterMs !== undefined ? error.retryAfterMs : backoff + jitter;
    };
    if (error instanceof AccountError && error.retryAfterMs !== undefined) {
      this.serverRetryNotBefore = Math.max(this.serverRetryNotBefore, now + error.retryAfterMs);
    }
    const current = await getSyncState(this.db).catch(readError => {
      if (transient && recoverableLocalError(readError)) {
        this.scheduleAt(this.serverRetryNotBefore > now
          ? this.serverRetryNotBefore
          : now + delayFor(Math.max(1, this.retryFailures)));
      }
      return null;
    });
    if (!current) return;
    const failure = Math.max(current.failures + 1, this.retryFailures);
    if (this.accountScopedConsent && error instanceof AccountError && error.code === 'sync_consent_required') {
      await this.cacheAccountConsent(false, null);
      this.accountConsentChecked = false;
      return;
    }
    const existingRetryAfter = Math.max(current.retry_after, this.serverRetryNotBefore);
    const retryAfter = existingRetryAfter > now ? existingRetryAfter : now + delayFor(failure);
    if (transient && this.serverRetryNotBefore <= now) this.retryNotBefore = Math.max(this.retryNotBefore, retryAfter);
    const phase = error instanceof AccountError && error.kind === 'network' ? 'offline' : transient ? 'backoff' : 'error';
    try {
      await this.db.runAsync('UPDATE sync_state SET last_status=?,last_error=?,failures=?,retry_after=?,updated_at=? WHERE id=1',
        [phase, error instanceof AccountError ? error.code : 'local_error', transient ? failure : current.failures, transient ? retryAfter : 0, now]);
    } catch (statusError) {
      if (!transient || !recoverableLocalError(statusError)) throw statusError;
    }
    if (transient) this.scheduleAt(retryAfter);
  }
}

/** Unit-test/embedded fallback. Native runtime injects the file-aware clear operation instead. */
export async function clearSyncBusinessData(db: SqlDatabaseSource, now: number, remoteGeneration: boolean): Promise<void> {
  const scopedDb = createDatabaseScope(db);
  await scopedDb.transaction(async tx => {
    await tx.runAsync('UPDATE sync_state SET applying_remote=1 WHERE id=1');
    try {
      await deleteBusinessData(tx);
      await tx.runAsync(`UPDATE sync_state SET cursor=0,bootstrap_snapshot_id=NULL,bootstrap_offset=0,bootstrap_complete=0,
        bootstrap_manifest_json=NULL,bootstrap_seed_table=0,bootstrap_seed_after=NULL,disabled=0,reset_pending=?,reset_operation_id=CASE WHEN ?=1 THEN reset_operation_id ELSE NULL END,updated_at=? WHERE id=1`,
      [remoteGeneration ? GENERATION_CLEANUP_PENDING : 2, remoteGeneration ? 0 : 1, now]);
    } finally { await tx.runAsync('UPDATE sync_state SET applying_remote=0 WHERE id=1'); }
  });
}

/** Notifies only after a committed business transaction; sync's own raw db is never wrapped. */
export function instrumentCloudSyncWrites(db: DatabaseScopeSource, notify: () => void): DatabaseScopeSource;
export function instrumentCloudSyncWrites(db: SqlDatabase, notify: () => void): SqlDatabase;
export function instrumentCloudSyncWrites(db: SqlDatabaseSource, notify: () => void): SqlDatabaseSource;
export function instrumentCloudSyncWrites(db: SqlDatabaseSource, notify: () => void): SqlDatabaseSource {
  if (isDatabaseScopeSource(db)) {
    return { openScope: () => instrumentCloudSyncWrites(db.openScope(), notify) };
  }
  const instrumented: SqlDatabase = {
    ...db,
    runAsync: async (sql, params) => { const result = await db.runAsync(sql, params); notify(); return result; },
    transaction: async task => { await db.transaction(task); notify(); },
  };
  return registerDatabaseScope(instrumented, () => {
    const scoped = createDatabaseScope(db);
    return scoped === db ? instrumented : instrumentCloudSyncWrites(scoped, notify);
  });
}

/** 生产账号数据集的数据库装配边界：租约与同步通知都只包在非可执行根边界上，AppDeps.db 只能派生作用域。 */
export function createAccountDatasetDatabases(
  root: DatabaseScopeSource,
  lease: DatasetLease,
  onLocalWrite?: () => void,
): { uninstrumentedDb: DatabaseScopeSource; db: DatabaseScopeSource } {
  const uninstrumentedDb = guardDatabaseWithLease(root, lease);
  const db = onLocalWrite ? instrumentCloudSyncWrites(uninstrumentedDb, onLocalWrite) : uninstrumentedDb;
  return { uninstrumentedDb, db };
}
