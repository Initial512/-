import { AccountError } from './accounts/api.ts';
import { getSyncState, withRemoteApplyGuard } from '../infrastructure/persistence/cloudSyncRepository.ts';
import { officialPhoto, retiredReplaceJob } from '../infrastructure/persistence/jobFilters.ts';
import { type SqlDatabase, type SqlExecutor } from '../infrastructure/persistence/sqlDatabase.ts';
import { assertEditingAvailable, withLocalActivity, withPhotoScan } from '../infrastructure/maintenanceLock.ts';
import { type FileOps, removePhotoFilesWithResult } from '../infrastructure/photos/photoStore.ts';
import { thumbRelativePath } from '../domain/photos/photoPaths.ts';

export const PHOTO_BACKUP_CONSENT = 'meal-photos-2026-11-26.1';
const PHOTO_BACKUP_SETTING = 'meal_photo_backup_consent';
// The existing insert trigger queues photos only for the enabled value.
const PHOTO_BACKUP_PAUSED = `paused:${PHOTO_BACKUP_CONSENT}`;
export type PhotoBackupPreference = 'unasked' | 'enabled' | 'paused';
const CHUNK_BYTES = 192 * 1024;
const MAX_BYTES = 8 * 1024 * 1024;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
type Photo = { status: string; id: string; meal_id: string; relative_path: string; sha256: string; byte_size: number };
type PendingPhoto = Photo & { failures: number; retry_after: number };
type Context = { device_id: string; generation: number };
type Options = {
  db: SqlDatabase; files: FileOps; now: () => number; ownerCurrent: () => boolean; online?: () => Promise<boolean>;
  requiredHealthPrivacyVersion?: string;
  authorized: (path: string, body: unknown) => Promise<unknown>;
};

const live = `SELECT p.* FROM meal_photos p JOIN meals m ON m.id=p.meal_id
  WHERE m.deleted_at IS NULL AND p.status!='deleted' AND ${officialPhoto('p')}`;
const available = `AND NOT EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id=p.meal_id AND NOT ${retiredReplaceJob('j')} AND (
  j.state IN ('queued','retry_wait','processing') OR (
    j.state='completed' AND (json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json END,'$.append_review.status')='pending'
      OR json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json END,'$.replace_review.status')='pending')
  )))
  AND NOT EXISTS (SELECT 1 FROM retake_operations r WHERE r.status='pending' AND (r.old_meal_id=p.meal_id OR r.new_meal_id=p.meal_id))
  AND NOT EXISTS (SELECT 1 FROM meal_photos other
    WHERE other.id!=p.id AND other.status!='deleted' AND other.relative_path=p.relative_path)`;

export class MealPhotoCloud {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flight: Promise<void> | undefined;
  private closed = false;
  private readonly active = new Set<string>();
  private readonly downloads = new Map<string, Promise<boolean>>();
  private readonly listeners = new Set<() => void>();

  private readonly options: Options;

  constructor(options: Options) { this.options = options; }

  subscribeToChanges(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private assertOwner() {
    if (this.closed || !this.options.ownerCurrent()) throw new AccountError(401, 'account_mismatch');
  }

  private async context(): Promise<Context> {
    this.assertOwner();
    const state = await getSyncState(this.options.db);
    if (!state || state.disabled || !state.bootstrap_complete || state.generation < 1 || state.reset_pending
      || (this.options.requiredHealthPrivacyVersion && state.privacy_version !== this.options.requiredHealthPrivacyVersion)) {
      throw new AccountError(409, 'sync_unavailable');
    }
    return { device_id: state.device_id, generation: state.generation };
  }

  private async assertContext(expected: Context) {
    const current = await this.context();
    if (current.device_id !== expected.device_id || current.generation !== expected.generation) {
      throw new AccountError(409, 'generation_changed');
    }
  }

  private async request(action: string, body: unknown, context: Context) {
    await this.assertContext(context);
    this.assertOwner();
    const result = await this.options.authorized('/v1/sync/photos/' + action, body);
    await this.assertContext(context);
    return result;
  }

  async hasConsent(): Promise<boolean> {
    return !!await this.options.db.getFirstAsync('SELECT 1 FROM app_settings WHERE key=? AND value=?',
      [PHOTO_BACKUP_SETTING, PHOTO_BACKUP_CONSENT]);
  }

  async getBackupPreference(): Promise<PhotoBackupPreference> {
    this.assertOwner();
    const setting = await this.options.db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', [PHOTO_BACKUP_SETTING]);
    if (setting?.value === PHOTO_BACKUP_CONSENT) return 'enabled';
    return setting?.value === PHOTO_BACKUP_PAUSED ? 'paused' : 'unasked';
  }

  async setBackupEnabled(enabled: boolean): Promise<void> {
    this.assertOwner();
    const [before, after] = enabled ? [PHOTO_BACKUP_PAUSED, PHOTO_BACKUP_CONSENT] : [PHOTO_BACKUP_CONSENT, PHOTO_BACKUP_PAUSED];
    const result = await this.options.db.runAsync('UPDATE app_settings SET value=? WHERE key=? AND value=?',
      [after, PHOTO_BACKUP_SETTING, before]);
    if (!result.changes) throw new AccountError(409, 'photo_backup_preference_changed');
    await this.flight;
    if (enabled) this.start();
  }

  async grantConsent(): Promise<void> {
    const context = await this.context();
    const response = await this.request('consent', context, context) as { status?: string };
    if (response.status !== 'accepted') throw new AccountError(502, 'invalid_response');
    const saved = await this.options.db.runAsync(`INSERT INTO app_settings(key,value) SELECT 'meal_photo_backup_consent',?
      WHERE EXISTS (SELECT 1 FROM sync_state WHERE generation=? AND reset_pending=0 AND disabled=0)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [PHOTO_BACKUP_CONSENT, context.generation]);
    if (!saved.changes) throw new AccountError(409, 'generation_changed');
    this.start();
  }

  private ref(photo: Photo, context: Context) {
    return { ...context, meal_id: photo.meal_id, photo_id: photo.id, sha256: photo.sha256, byte_size: photo.byte_size };
  }

  private transferable(photo: Photo): boolean {
    return UUID.test(photo.id) && /^[a-f0-9]{64}$/.test(photo.sha256) && photo.byte_size > 0 && photo.byte_size <= MAX_BYTES;
  }

  start(delay = 0): void {
    if (this.closed || this.flight) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.run();
    }, delay);
  }

  async close() {
    this.closed = true;
    this.listeners.clear();
    if (this.timer) clearTimeout(this.timer);
    await Promise.allSettled([this.flight, ...this.downloads.values()]);
  }

  run(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.flight) return this.flight;
    let next: number | undefined;
    this.flight = this.cycle().then(delay => { next = delay; }).catch(() => { next = 30_000; }).finally(() => {
      this.flight = undefined;
      if (next !== undefined) this.start(next);
    });
    return this.flight;
  }

  private async cycle(): Promise<number | undefined> {
    const { db, files, now } = this.options;
    this.assertOwner();
    const deletions = await db.getAllAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photo_file_deletions LIMIT 25');
    if (deletions.length) await withPhotoScan(async () => {
      this.assertOwner();
      for (const { relative_path: path } of deletions) {
        const referenced = await db.getFirstAsync("SELECT 1 FROM meal_photos WHERE relative_path=? AND status!='deleted'", [path]);
        if (!referenced) {
          const result = await removePhotoFilesWithResult(files, path);
          if (result.main === 'failed' || result.thumbnail === 'failed') continue;
        }
        await db.runAsync('DELETE FROM meal_photo_file_deletions WHERE relative_path=?', [path]);
      }
    });

    if (!files.readBase64 || !await this.hasConsent() || this.options.online && !await this.options.online()) {
      return deletions.length ? 30_000 : undefined;
    }
    const context = await this.context();
    const photo = await db.getFirstAsync<PendingPhoto>(`SELECT p.*,b.failures,b.retry_after
      FROM meal_photo_backup b JOIN meal_photos p ON p.id=b.photo_id JOIN meals m ON m.id=p.meal_id
      WHERE m.deleted_at IS NULL AND p.status='local_saved' AND ${officialPhoto('p')}
        AND b.confirmed_sha256 IS NULL AND p.byte_size<=?
        AND NOT EXISTS (SELECT 1 FROM sync_outbox o WHERE o.entity_type='meal' AND o.entity_id=m.id)
      ORDER BY b.retry_after,p.created_at LIMIT 1`, [MAX_BYTES]);
    if (!photo) return deletions.length ? 30_000 : undefined;
    if (photo.retry_after > now()) return photo.retry_after - now();
    this.active.add(photo.id);
    try {
      await this.upload(photo, context, await files.readBase64(photo.relative_path));
    } catch {
      this.assertOwner();
      const delay = Math.min(30 * 60_000, 5_000 * 2 ** Math.min(9, photo.failures));
      await db.runAsync('UPDATE meal_photo_backup SET failures=failures+1,retry_after=? WHERE photo_id=?',
        [now() + delay, photo.id]);
    } finally {
      this.active.delete(photo.id);
    }
    return 0;
  }

  private async upload(photo: Photo, context: Context, base64: string) {
    if (!this.transferable(photo)) throw new Error('照片标识无效');
    const { db } = this.options;
    const ref = this.ref(photo, context);
    let offset = 0;
    // Probe the server's committed offset first. Lost receipts and process death share this path.
    let data = '';
    for (;;) {
      if (!await db.getFirstAsync(`SELECT 1 FROM meal_photo_backup WHERE photo_id=? AND confirmed_sha256 IS NULL
        AND EXISTS (SELECT 1 FROM app_settings WHERE key=? AND value=?)`, [photo.id, PHOTO_BACKUP_SETTING, PHOTO_BACKUP_CONSENT])) return;
      const reply = await this.request('upload', { ...ref, offset, data }, context) as {
        offset: number; complete: boolean; sha256: string; byte_size: number;
      };
      if (reply.sha256 !== photo.sha256 || reply.byte_size !== photo.byte_size || !Number.isInteger(reply.offset)
          || reply.offset > photo.byte_size || reply.offset < offset || (data && reply.offset === offset)) {
        throw new Error('照片备份确认无效');
      }
      if (reply.complete === true && reply.offset === photo.byte_size) {
        await db.runAsync(`UPDATE meal_photo_backup SET generation=?,confirmed_sha256=?
          WHERE photo_id=? AND EXISTS (SELECT 1 FROM meal_photos WHERE id=? AND status!='deleted' AND sha256=?)
            AND EXISTS (SELECT 1 FROM sync_state WHERE generation=? AND reset_pending=0)`,
        [context.generation, photo.sha256, photo.id, photo.id, photo.sha256, context.generation]);
        return;
      }
      if (reply.offset >= photo.byte_size || reply.offset % CHUNK_BYTES !== 0) throw new Error('照片续传位置无效');
      offset = reply.offset;
      data = base64.slice(offset * 4 / 3, (offset + CHUNK_BYTES) * 4 / 3);
      if (!data) throw new Error('本机照片不完整');
    }
  }

  restore(photoId: string): Promise<boolean> {
    const existing = this.downloads.get(photoId);
    if (existing) return existing;
    const work = this.download(photoId).catch(() => false).finally(() => { this.downloads.delete(photoId); });
    this.downloads.set(photoId, work);
    return work;
  }

  private async download(photoId: string) {
    const { db, files } = this.options;
    if (!files.writeVerified || !UUID.test(photoId)) return false;
    const context = await this.context();
    const photo = await db.getFirstAsync<Photo>(live + ' AND p.id=?', [photoId]);
    if (!photo || !this.transferable(photo)) return false;
    const exists = await files.exists(photo.relative_path);
    if (exists && photo.status === 'local_saved') return false;
    const matches = async (path: string) => await files.exists(path) &&
      await files.size(path) === photo.byte_size && await files.sha256(path) === photo.sha256;
    // Preserve any unexpected pre-existing file. Publish to a separate scoped name.
    const target = exists && !await matches(photo.relative_path)
      ? `photos/cloud-sync/${photo.id}-${photo.sha256.slice(0, 16)}.jpg` : photo.relative_path;
    const chunks: string[] = [];
    if (!await matches(target)) {
      if (this.options.online && !await this.options.online()) return false;
      const ref = this.ref(photo, context);
      let offset = 0;
      while (offset < photo.byte_size) {
        const reply = await this.request('download', { ...ref, offset }, context) as {
          offset: number; data: string; sha256: string; byte_size: number;
        };
        const size = Math.min(CHUNK_BYTES, photo.byte_size - offset);
        if (reply.sha256 !== photo.sha256 || reply.byte_size !== photo.byte_size || reply.offset !== offset + size
            || typeof reply.data !== 'string' || reply.data.length !== Math.ceil(size / 3) * 4) {
          throw new Error('照片下载确认无效');
        }
        chunks.push(reply.data);
        offset = reply.offset;
      }
    }
    let restored = false;
    await withLocalActivity(async () => {
      await this.assertContext(context);
      const livePhoto = () => db.getFirstAsync<Photo>(live + ' AND p.id=? AND p.sha256=? AND p.relative_path=?',
        [photoId, photo.sha256, photo.relative_path]);
      if (!await livePhoto()) return;
      if (chunks.length) await files.writeVerified!(target, chunks.join(''), photo.byte_size, photo.sha256);
      if (!await matches(target)) return;
      await files.rebuildThumbnail?.(target);
      await this.assertContext(context);
      await db.transaction(async tx => {
        this.assertOwner();
        await withRemoteApplyGuard(tx, async () => {
          const updated = await tx.runAsync(`UPDATE meal_photos SET status='local_saved',relative_path=?
            WHERE id=? AND sha256=? AND relative_path=? AND status!='deleted'
              AND EXISTS (SELECT 1 FROM meals WHERE id=meal_photos.meal_id AND deleted_at IS NULL)
              AND EXISTS (SELECT 1 FROM sync_state WHERE device_id=? AND generation=? AND reset_pending=0 AND disabled=0)`,
          [target, photoId, photo.sha256, photo.relative_path, context.device_id, context.generation]);
          if (!updated.changes) return;
          if (chunks.length) await tx.runAsync(`INSERT INTO meal_photo_backup(photo_id,generation,confirmed_sha256) VALUES(?,?,?)
            ON CONFLICT(photo_id) DO UPDATE SET generation=excluded.generation,confirmed_sha256=excluded.confirmed_sha256`,
          [photoId, context.generation, photo.sha256]);
          restored = true;
        });
      });
      // A delete completed after file publication may have recorded the former path.
      if (!restored && target !== photo.relative_path) await removePhotoFilesWithResult(files, target);
    }, true);
    if (restored) for (const listener of this.listeners) listener();
    return restored;
  }

  private async eligible(context: Context, tx: SqlExecutor) {
    const photos = await tx.getAllAsync<Photo>(live + available + `
      AND EXISTS (SELECT 1 FROM meal_photo_backup b WHERE b.photo_id=p.id AND b.generation=? AND b.confirmed_sha256=p.sha256)
      AND EXISTS (SELECT 1 FROM sync_state WHERE generation=? AND reset_pending=0 AND disabled=0)`,
    [context.generation, context.generation]);
    return photos.filter(photo => this.transferable(photo) && !this.active.has(photo.id) && !this.downloads.has(photo.id));
  }

  async confirmedCache(remote = true): Promise<{ context: Context; digests: Map<string, string> } | null> {
    try {
      const { db, files } = this.options;
      const context = await this.context();
      if (remote && this.options.online && !await this.options.online()) return null;
      const candidates = await this.eligible(context, db);
      if (!remote) return { context, digests: new Map(candidates.map(photo => [photo.id, photo.sha256])) };
      const present = [];
      for (const photo of candidates) {
        if (await files.exists(photo.relative_path) || await files.exists(thumbRelativePath(photo.relative_path))) present.push(photo);
      }
      const digests = new Map<string, string>();
      for (let offset = 0; offset < present.length; offset += 25) {
        const batch = present.slice(offset, offset + 25);
        const reply = await this.request('verify', batch.map(photo => this.ref(photo, context)), context) as { confirmed: string[] };
        const verified = new Set(reply.confirmed);
        for (const photo of batch) if (verified.has(photo.id)) digests.set(photo.id, photo.sha256);
      }
      return { context, digests };
    } catch { return null; }
  }

  async processCache(confirmation: Awaited<ReturnType<MealPhotoCloud['confirmedCache']>>, remove: boolean): Promise<number> {
    if (!confirmation) return 0;
    const { db, files } = this.options;
    let bytes = 0;
    let failed = false;
    this.assertOwner();
    for (const photo of await this.eligible(confirmation.context, db)) {
      if (confirmation.digests.get(photo.id) !== photo.sha256) continue;
      if (await files.exists(photo.relative_path)
        && (await files.size(photo.relative_path) !== photo.byte_size || await files.sha256(photo.relative_path) !== photo.sha256)) continue;
      const paths = new Set([photo.relative_path, thumbRelativePath(photo.relative_path)]);
      for (const path of paths) if (await files.exists(path)) bytes += await files.size(path);
      if (!remove) continue;
      await this.assertContext(confirmation.context);
      // Commit a recoverable cache miss before physical deletion. An interruption
      // leaves either a valid local file to adopt or a confirmed cloud copy to restore.
      let canRemove = false;
      await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
        const matches = await tx.getFirstAsync<Photo>(live + available + ` AND p.id=? AND p.relative_path=? AND p.sha256=?
          AND EXISTS (SELECT 1 FROM meal_photo_backup WHERE photo_id=p.id AND generation=? AND confirmed_sha256=p.sha256)
          AND EXISTS (SELECT 1 FROM sync_state WHERE generation=? AND reset_pending=0 AND disabled=0)`,
        [photo.id, photo.relative_path, photo.sha256, confirmation.context.generation, confirmation.context.generation]);
        if (!matches || this.active.has(photo.id) || this.downloads.has(photo.id)) return;
        await tx.runAsync("UPDATE meal_photos SET status='missing' WHERE id=? AND status='local_saved'", [photo.id]);
        canRemove = true;
      }));
      if (canRemove) {
        const result = await removePhotoFilesWithResult(files, photo.relative_path);
        failed ||= result.main === 'failed' || result.thumbnail === 'failed';
      }
    }
    if (remove) for (const listener of this.listeners) listener();
    if (failed) throw new Error('照片缓存清理未完成');
    return bytes;
  }

}

export async function removeMealPhoto({ db, files }: Pick<Options, 'db' | 'files'>, mealId: string, photoId: string) {
  assertEditingAvailable();
  await withPhotoScan(async () => {
    let path: string | undefined;
    await db.transaction(async tx => {
      const photo = await tx.getFirstAsync<Photo>(live + available + ' AND p.meal_id=? AND p.id=?', [mealId, photoId]);
      if (!photo) throw new Error('照片正在使用或已删除，请返回查看最新状态。');
      await tx.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [photoId]);
      path = photo.relative_path;
    });
    if (path) {
      const result = await removePhotoFilesWithResult(files, path);
      if (result.main !== 'failed' && result.thumbnail !== 'failed') {
        await db.runAsync('DELETE FROM meal_photo_file_deletions WHERE relative_path=?', [path]);
      }
    }
  });
}
