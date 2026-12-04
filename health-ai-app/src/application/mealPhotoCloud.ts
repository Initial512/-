import { AccountError } from './accounts/api.ts';
import { MealPhotoRemovalError } from '../domain/meals/mealEditError.ts';
import { assertPhotoNutritionAttribution, clearRemovedPhotoResult, retirePhotoNutrition } from '../infrastructure/persistence/mealPhotoRemovalRepository.ts';
import { syncMealStatusFromJobs } from '../infrastructure/persistence/mealStatusSync.ts';
import { getSyncState, withRemoteApplyGuard } from '../infrastructure/persistence/cloudSyncRepository.ts';
import { officialPhoto, retiredReplaceJob } from '../infrastructure/persistence/jobFilters.ts';
import { mealPhotoDeletionNeedsServerResult } from '../infrastructure/persistence/cloudSyncSql.ts';
import {
  asDatabaseScopeSource, createDatabaseScope,
  type DatabaseScopeSource, type SqlDatabase, type SqlDatabaseSource, type SqlExecutor,
} from '../infrastructure/persistence/sqlDatabase.ts';
import { assertEditingAvailable, withLocalActivity, withPhotoScan } from '../infrastructure/maintenanceLock.ts';
import { type FileOps, removePhotoFilesWithResult } from '../infrastructure/photos/photoStore.ts';
import { thumbRelativePath } from '../domain/photos/photoPaths.ts';

export const PHOTO_ACCOUNT_CONSENT_SETTING = 'meal_photo_account_consent';
const CHUNK_BYTES = 192 * 1024;
const MAX_BYTES = 8 * 1024 * 1024;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
type Photo = { status: string; id: string; meal_id: string; relative_path: string; sha256: string; byte_size: number };
type PendingPhoto = Photo & { failures: number; retry_after: number; consent_receipt: string | null };
type Context = { device_id: string; generation: number };
type Options = {
  db: SqlDatabaseSource; files: FileOps; now: () => number; ownerCurrent: () => boolean; online?: () => Promise<boolean>;
  requiredHealthPrivacyVersion?: string;
  authorized: (path: string, body: unknown) => Promise<unknown>;
};

const live = `SELECT p.* FROM meal_photos p JOIN meals m ON m.id=p.meal_id
  WHERE m.deleted_at IS NULL AND p.status!='deleted' AND ${officialPhoto('p')}`;
const backupAllowed = `
  AND NOT EXISTS (SELECT 1 FROM app_settings WHERE key='meal_photo_backup_consent' AND value LIKE 'paused:%')
  AND EXISTS (SELECT 1 FROM app_settings WHERE
    (key='meal_photo_account_consent' AND value=b.consent_receipt)
    OR (b.consent_receipt IS NULL AND key='meal_photo_backup_consent' AND value='meal-photos-2026-11-26.1'))`;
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
  private rerun = false;
  private closed = false;
  private readonly active = new Set<string>();
  private readonly downloads = new Map<string, Promise<boolean>>();
  private readonly listeners = new Set<() => void>();

  private readonly options: Omit<Options, 'db'>;
  private readonly dbSource: DatabaseScopeSource;
  private readonly cycleDb: SqlDatabase;

  constructor(options: Options) {
    const { db, ...rest } = options;
    this.options = rest;
    this.dbSource = asDatabaseScopeSource(db);
    this.cycleDb = this.dbSource.openScope();
  }

  subscribeToChanges(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private assertOwner() {
    if (this.closed || !this.options.ownerCurrent()) throw new AccountError(401, 'account_mismatch');
  }

  private async context(db: SqlExecutor = this.cycleDb): Promise<Context> {
    this.assertOwner();
    const state = await getSyncState(db);
    if (!state || state.disabled || !state.bootstrap_complete || state.generation < 1 || state.reset_pending
      || (this.options.requiredHealthPrivacyVersion && state.privacy_version !== this.options.requiredHealthPrivacyVersion)) {
      throw new AccountError(409, 'sync_unavailable');
    }
    return { device_id: state.device_id, generation: state.generation };
  }

  private async assertContext(expected: Context, db: SqlExecutor = this.cycleDb) {
    const current = await this.context(db);
    if (current.device_id !== expected.device_id || current.generation !== expected.generation) {
      throw new AccountError(409, 'generation_changed');
    }
  }

  private async request(action: string, body: unknown, context: Context, db: SqlExecutor = this.cycleDb) {
    await this.assertContext(context, db);
    this.assertOwner();
    const result = await this.options.authorized('/v1/sync/photos/' + action, body);
    await this.assertContext(context, db);
    return result;
  }

  private ref(photo: Photo, context: Context) {
    return { ...context, meal_id: photo.meal_id, photo_id: photo.id, sha256: photo.sha256, byte_size: photo.byte_size };
  }

  private transferable(photo: Photo): boolean {
    return UUID.test(photo.id) && /^[a-f0-9]{64}$/.test(photo.sha256) && photo.byte_size > 0 && photo.byte_size <= MAX_BYTES;
  }

  start(delay = 0): void {
    if (this.closed) return;
    if (this.flight) {
      this.rerun = true;
      return;
    }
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
      if (this.rerun) {
        this.rerun = false;
        this.start();
      } else if (next !== undefined) this.start(next);
    });
    return this.flight;
  }

  private async cycle(): Promise<number | undefined> {
    const { files, now } = this.options;
    const db = this.cycleDb;
    this.assertOwner();
    const deletions = await db.getAllAsync<{ relative_path: string }>(`SELECT d.relative_path FROM meal_photo_file_deletions d
      WHERE NOT EXISTS (SELECT 1 FROM meal_photos p JOIN sync_outbox o ON o.entity_type='meal' AND o.entity_id=p.meal_id
        WHERE p.relative_path=d.relative_path AND p.status='deleted' AND p.nutrition_deleted=1 AND p.deletion_confirmed=0 AND o.state IN ('pending','isolated') AND ${mealPhotoDeletionNeedsServerResult('p.meal_id')}) LIMIT 25`);
    if (deletions.length) await withPhotoScan(async () => {
      this.assertOwner();
      for (const { relative_path: path } of deletions) {
        const pending = await db.getFirstAsync(`SELECT 1 FROM meal_photos p JOIN sync_outbox o ON o.entity_type='meal' AND o.entity_id=p.meal_id
          WHERE p.relative_path=? AND p.status='deleted' AND p.nutrition_deleted=1 AND p.deletion_confirmed=0 AND o.state IN ('pending','isolated') AND ${mealPhotoDeletionNeedsServerResult('p.meal_id')}`, [path]);
        if (pending) continue;
        const referenced = await db.getFirstAsync("SELECT 1 FROM meal_photos WHERE relative_path=? AND status!='deleted'", [path]);
        if (!referenced) {
          const result = await removePhotoFilesWithResult(files, path);
          if (result.main === 'failed' || result.thumbnail === 'failed') continue;
        }
        await db.runAsync('DELETE FROM meal_photo_file_deletions WHERE relative_path=?', [path]);
      }
    });

    if (!files.readBase64 || this.options.online && !await this.options.online()) {
      return deletions.length ? 30_000 : undefined;
    }
    const photo = await db.getFirstAsync<PendingPhoto>(`SELECT p.*,b.failures,b.retry_after,b.consent_receipt
      FROM meal_photo_backup b JOIN meal_photos p ON p.id=b.photo_id JOIN meals m ON m.id=p.meal_id
      WHERE m.deleted_at IS NULL AND p.status='local_saved' AND p.remote_photo_json IS NULL AND ${officialPhoto('p')}
        AND b.confirmed_sha256 IS NULL AND p.byte_size<=?
        AND NOT EXISTS (SELECT 1 FROM sync_outbox o WHERE o.entity_type='meal' AND o.entity_id=m.id)
        ${backupAllowed}
      ORDER BY b.retry_after,p.created_at LIMIT 1`, [MAX_BYTES]);
    if (!photo) return deletions.length ? 30_000 : undefined;
    if (photo.retry_after > now()) return photo.retry_after - now();
    const context = await this.context();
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

  private async upload(photo: PendingPhoto, context: Context, base64: string) {
    if (!this.transferable(photo)) throw new Error('照片标识无效');
    const db = this.cycleDb;
    const ref = { ...this.ref(photo, context), ...(photo.consent_receipt ? { consent_receipt: photo.consent_receipt } : {}) };
    let offset = 0;
    // Probe the server's committed offset first. Lost receipts and process death share this path.
    let data = '';
    for (;;) {
      if (!await db.getFirstAsync(`SELECT 1 FROM meal_photo_backup b WHERE photo_id=? AND confirmed_sha256 IS NULL
        AND EXISTS (SELECT 1 FROM meal_photos p WHERE p.id=b.photo_id AND p.sha256=? AND p.remote_photo_json IS NULL)
        AND b.consent_receipt IS ? ${backupAllowed}`, [photo.id, photo.sha256, photo.consent_receipt])) return;
      const reply = await this.request('upload', { ...ref, offset, data }, context) as {
        offset: number; complete: boolean; sha256: string; byte_size: number;
      };
      if (reply.sha256 !== photo.sha256 || reply.byte_size !== photo.byte_size || !Number.isInteger(reply.offset)
          || reply.offset > photo.byte_size || reply.offset < offset || (data && reply.offset === offset)) {
        throw new Error('照片备份确认无效');
      }
      if (reply.complete === true && reply.offset === photo.byte_size) {
        await db.runAsync(`UPDATE meal_photo_backup SET generation=?,confirmed_sha256=?
          WHERE photo_id=? AND EXISTS (SELECT 1 FROM meal_photos WHERE id=? AND status!='deleted' AND sha256=? AND remote_photo_json IS NULL)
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
    const { files } = this.options;
    const db = this.dbSource.openScope();
    this.assertOwner();
    const photo = await db.getFirstAsync<Photo>(live + ' AND p.id=?', [photoId]);
    if (!photo) return false;
    const matches = async (path: string) => await files.exists(path) &&
      await files.size(path) === photo.byte_size && await files.sha256(path) === photo.sha256;
    const hasThumb = async (path: string) => {
      const thumb = thumbRelativePath(path);
      return await files.exists(thumb) && await files.size(thumb) > 0;
    };
    const exists = await files.exists(photo.relative_path);
    if (photo.status === 'local_saved' && exists) {
      if (!files.rebuildThumbnail || await hasThumb(photo.relative_path)) return false;
      if (!await matches(photo.relative_path)) return false;
      let rebuilt = false;
      await withLocalActivity(async () => {
        this.assertOwner();
        const current = await db.getFirstAsync<Photo>(live + ' AND p.id=? AND p.sha256=? AND p.relative_path=?',
          [photoId, photo.sha256, photo.relative_path]);
        if (!current || current.status !== 'local_saved' || !await matches(current.relative_path)) return;
        if (await hasThumb(current.relative_path)) return;
        await files.rebuildThumbnail!(current.relative_path);
        rebuilt = await hasThumb(current.relative_path);
      }, true);
      if (rebuilt) for (const listener of this.listeners) listener();
      return rebuilt;
    }
    if (!files.writeVerified || !UUID.test(photoId) || !this.transferable(photo)) return false;
    const context = await this.context(db);
    const existingAny = exists || await files.exists(thumbRelativePath(photo.relative_path));
    // Preserve any unexpected pre-existing file. Publish to a separate scoped name.
    const scoped = `photos/cloud-sync/${photo.id}-${photo.sha256.slice(0, 16)}.jpg`;
    const target = existingAny && !await matches(photo.relative_path)
      ? (scoped === photo.relative_path ? `photos/cloud-sync/${photo.id}-${photo.sha256}.jpg` : scoped)
      : photo.relative_path;
    const chunks: string[] = [];
    if (!await matches(target)) {
      if (this.options.online && !await this.options.online()) return false;
      const ref = this.ref(photo, context);
      let offset = 0;
      while (offset < photo.byte_size) {
        const reply = await this.request('download', { ...ref, offset }, context, db) as {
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
      await this.assertContext(context, db);
      const livePhoto = () => db.getFirstAsync<Photo>(live + ' AND p.id=? AND p.sha256=? AND p.relative_path=?',
        [photoId, photo.sha256, photo.relative_path]);
      if (!await livePhoto()) return;
      if (chunks.length) await files.writeVerified!(target, chunks.join(''), photo.byte_size, photo.sha256);
      if (!await matches(target)) return;
      await files.rebuildThumbnail?.(target);
      await this.assertContext(context, db);
      await db.transaction(async tx => {
        this.assertOwner();
        await withRemoteApplyGuard(tx, async () => {
          const updated = await tx.runAsync(`UPDATE meal_photos SET status='local_saved',relative_path=?
            WHERE id=? AND sha256=? AND relative_path=? AND status!='deleted'
              AND EXISTS (SELECT 1 FROM meals WHERE id=meal_photos.meal_id AND deleted_at IS NULL)
              AND EXISTS (SELECT 1 FROM sync_state WHERE device_id=? AND generation=? AND reset_pending=0 AND disabled=0)`,
          [target, photoId, photo.sha256, photo.relative_path, context.device_id, context.generation]);
          if (!updated.changes) return;
          if (target !== photo.relative_path) {
            await tx.runAsync('INSERT OR IGNORE INTO meal_photo_file_deletions(relative_path) VALUES(?)', [photo.relative_path]);
            await tx.runAsync('DELETE FROM meal_photo_file_deletions WHERE relative_path=?', [target]);
          }
          if (chunks.length) await tx.runAsync(`INSERT INTO meal_photo_backup(photo_id,generation,confirmed_sha256) VALUES(?,?,?)
            ON CONFLICT(photo_id) DO UPDATE SET generation=excluded.generation,confirmed_sha256=excluded.confirmed_sha256`,
          [photoId, context.generation, photo.sha256]);
          restored = true;
        });
      });
      if (restored && target !== photo.relative_path) {
        const referenced = await db.getFirstAsync(`SELECT 1 FROM meal_photos p
          WHERE p.relative_path=? AND (p.status!='deleted' OR (p.nutrition_deleted=1 AND p.deletion_confirmed=0
            AND EXISTS (SELECT 1 FROM sync_outbox o WHERE o.entity_type='meal' AND o.entity_id=p.meal_id AND o.state IN ('pending','isolated'))
            AND ${mealPhotoDeletionNeedsServerResult('p.meal_id')}))`, [photo.relative_path]);
        if (!referenced) {
          const removed = await removePhotoFilesWithResult(files, photo.relative_path);
          if (removed.main !== 'failed' && removed.thumbnail !== 'failed') {
            await db.runAsync('DELETE FROM meal_photo_file_deletions WHERE relative_path=?', [photo.relative_path]);
          }
        }
      }
      // A delete completed after file publication may have recorded the former path.
      if (!restored && target !== photo.relative_path) await removePhotoFilesWithResult(files, target);
    }, true);
    if (restored) for (const listener of this.listeners) listener();
    return restored;
  }

  private async eligible(context: Context, tx: SqlExecutor) {
    const photos = await tx.getAllAsync<Photo>(live + available + `
      AND p.remote_photo_json IS NULL
      AND EXISTS (SELECT 1 FROM meal_photo_backup b WHERE b.photo_id=p.id AND b.generation=? AND b.confirmed_sha256=p.sha256)
      AND EXISTS (SELECT 1 FROM sync_state WHERE generation=? AND reset_pending=0 AND disabled=0)`,
    [context.generation, context.generation]);
    return photos.filter(photo => this.transferable(photo) && !this.active.has(photo.id) && !this.downloads.has(photo.id));
  }

  async confirmedCache(remote = true): Promise<{ context: Context; digests: Map<string, string> } | null> {
    try {
      const { files } = this.options;
      const db = this.dbSource.openScope();
      const context = await this.context(db);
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
        const reply = await this.request('verify', batch.map(photo => this.ref(photo, context)), context, db) as { confirmed: string[] };
        const verified = new Set(reply.confirmed);
        for (const photo of batch) if (verified.has(photo.id)) digests.set(photo.id, photo.sha256);
      }
      return { context, digests };
    } catch { return null; }
  }

  async processCache(confirmation: Awaited<ReturnType<MealPhotoCloud['confirmedCache']>>, remove: boolean): Promise<number> {
    if (!confirmation) return 0;
    const { files } = this.options;
    const db = this.dbSource.openScope();
    let bytes = 0;
    let failed = false;
    this.assertOwner();
    for (const photo of await this.eligible(confirmation.context, db)) {
      if (confirmation.digests.get(photo.id) !== photo.sha256) continue;
      if (await files.exists(photo.relative_path)
        && (await files.size(photo.relative_path) !== photo.byte_size
          || (remove && await files.sha256(photo.relative_path) !== photo.sha256))) continue;
      const paths = new Set([photo.relative_path, thumbRelativePath(photo.relative_path)]);
      for (const path of paths) if (await files.exists(path)) bytes += await files.size(path);
      if (!remove) continue;
      await this.assertContext(confirmation.context, db);
      // Commit a recoverable cache miss before physical deletion. An interruption
      // leaves either a valid local file to adopt or a confirmed cloud copy to restore.
      let canRemove = false;
      await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
        const matches = await tx.getFirstAsync<Photo>(live + available + ` AND p.id=? AND p.relative_path=? AND p.sha256=?
          AND p.remote_photo_json IS NULL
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

export async function removeMealPhoto({ db, files, now }: Pick<Options, 'db' | 'files' | 'now'>, mealId: string, photoId: string) {
  const scopedDb = createDatabaseScope(db);
  assertEditingAvailable();
  await withPhotoScan(async () => {
    let path: string | undefined;
    let awaitSyncResult = false;
    await scopedDb.transaction(async tx => {
      const photo = await tx.getFirstAsync<Photo>(live + available + ' AND p.meal_id=? AND p.id=?', [mealId, photoId]);
      const meal = await tx.getFirstAsync<{ revision: number; user_description: string | null; photo_removal_blocked: number | null }>(
        "SELECT revision,user_description,photo_removal_blocked FROM meals WHERE id=? AND deleted_at IS NULL AND status!='cancelled'", [mealId]);
      if (!photo || !meal) throw new MealPhotoRemovalError('照片正在使用或已删除，请返回查看最新状态。');
      const otherPhoto = await tx.getFirstAsync(`SELECT 1 FROM meal_photos p
        WHERE p.meal_id=? AND p.id!=? AND p.status!='deleted' AND ${officialPhoto('p')} LIMIT 1`, [mealId, photoId]);
      if (!otherPhoto) throw new MealPhotoRemovalError('这餐只剩一张照片。可到饮食页长按删除记录。');

      await assertPhotoNutritionAttribution(tx, mealId, meal.revision, meal.user_description, meal.photo_removal_blocked);
      const deletedAt = now();
      await retirePhotoNutrition(tx, mealId, meal.revision, photoId, deletedAt);
      await tx.runAsync("UPDATE meal_photos SET status='deleted',nutrition_deleted=1,deletion_confirmed=0 WHERE meal_id=? AND id=?", [mealId, photoId]);
      await syncMealStatusFromJobs(tx, deletedAt, [mealId]);
      path = photo.relative_path;
      awaitSyncResult = !!await tx.getFirstAsync(`SELECT 1 FROM sync_outbox o
        WHERE o.entity_type='meal' AND o.entity_id=? AND o.state='pending'
          AND ${mealPhotoDeletionNeedsServerResult('o.entity_id')}`, [mealId]);
      if (!awaitSyncResult) await clearRemovedPhotoResult(tx, mealId, photoId);
    });
    // A rejected photo deletion must be able to restore the only local bytes.
    if (path && !awaitSyncResult) {
      const result = await removePhotoFilesWithResult(files, path);
      if (result.main !== 'failed' && result.thumbnail !== 'failed') {
        await scopedDb.runAsync('DELETE FROM meal_photo_file_deletions WHERE relative_path=?', [path]);
      }
    }
  });
}
