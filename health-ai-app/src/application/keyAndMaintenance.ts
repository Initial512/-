import { withLocalActivity } from './maintenanceLock.ts';
/**
 * 用例：Key 保存/删除（同时管理暂停标记）、删除餐食、启动时一致性修复、Key 泄露自检。
 */
import { logger, getLogEntries } from '../infrastructure/logging/logger.ts';
import {
  cancelMeal,
  getKeyPauseReason,
  listReferencedPhotoPaths,
  recoverInterruptedJobs,
  setKeyPauseReason,
} from '../infrastructure/persistence/mealRepository.ts';
import { findOrphanPhotos } from '../infrastructure/photos/photoStore.ts';
import { purgeDeletedMealRemnants } from '../infrastructure/persistence/retention.ts';
import { validateApiKeyFormat, type KeyValidation } from '../infrastructure/secrets/apiKeyStore.ts';
import type { AppDeps } from './deps.ts';
import { isQueueRunActive } from './jobRunner.ts';
import { withKeyGate } from './keyGate.ts';

export async function saveApiKey(deps: AppDeps, input: string): Promise<KeyValidation> {
  const validation = validateApiKeyFormat(input);
  if (!validation.ok) return validation;
  return withKeyGate(async () => {
  await setKeyPauseReason(deps.db, 'unverified');
  const r = await deps.keys.save(input);
  if (r.ok) {
    logger.info('key.saved');
  } else {
    logger.warn('key.rejected_format');
  }
  return r;
  });
}

export async function deleteApiKey(deps: AppDeps): Promise<void> {
  await withKeyGate(async () => {
  await setKeyPauseReason(deps.db, 'unverified');
  await deps.keys.remove();
  // W1-11：「未验证」只属于刚删掉的这个 Key；Key 无效 / 余额不足的暂停照旧保留（原语义）
  if ((await getKeyPauseReason(deps.db)) === 'unverified') await setKeyPauseReason(deps.db, null);
  logger.info('key.deleted');
  });
}

export async function deleteMeal(deps: AppDeps, mealId: string): Promise<void> {
  return withLocalActivity(async () => {
  const paths = await cancelMeal(deps.db, mealId, deps.now());
  for (const p of paths) await deps.files.remove(p).catch(() => undefined);
  logger.info('meal.deleted', { mealId, photos: paths.length });
  });
}

/** 仅在本进程没有活动队列时恢复中断任务；界面重建可能与既有请求重叠。 */
export async function startupRecovery(deps: AppDeps): Promise<{ recovered: number; orphansRemoved: number; purged: number }> {
  // 冷启动额外做一次全表餐食状态修复：旧版本升级可能留下与任务不一致的 meals.status。
  const recovered = isQueueRunActive() ? 0 : await recoverInterruptedJobs(deps.db, deps.now(), 0, true);
  const orphans = await findOrphanPhotos(deps.files, await listReferencedPhotoPaths(deps.db));
  for (const o of orphans) await deps.files.remove(o).catch(() => undefined);
  // 软删除残留的回收（7 天一次，内部自带节流）。维护失败绝不能阻断启动。
  let purged = 0;
  try {
    purged = (await purgeDeletedMealRemnants(deps.db, deps.now())).purged;
  } catch (error) {
    logger.warn('startup.retention_failed', { message: error instanceof Error ? error.message : 'unknown' });
  }
  logger.info('startup.recovery', { recovered, orphansRemoved: orphans.length, purged });
  return { recovered, orphansRemoved: orphans.length, purged };
}

export interface LeakScanResult {
  scannedTables: number;
  scannedLogEntries: number;
  hits: string[];
}

/**
 * Key 泄露自检：在 SQLite 全部文本列与内存日志中查找当前 Key 原文。
 * 只返回命中的位置名，不返回内容。
 */
export async function scanForKeyLeak(deps: AppDeps): Promise<LeakScanResult | null> {
  const key = await deps.keys.load();
  if (!key) return null;
  const hits: string[] = [];
  const tables = await deps.db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  for (const t of tables) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t.name)) continue;
    const cols = await deps.db.getAllAsync<{ name: string }>(`PRAGMA table_info(${t.name})`);
    for (const c of cols) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(c.name)) continue;
      const r = await deps.db.getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM ${t.name} WHERE instr(CAST(${c.name} AS TEXT), ?) > 0`,
        [key],
      );
      if ((r?.n ?? 0) > 0) hits.push(`sqlite:${t.name}.${c.name}`);
    }
  }
  const logs = getLogEntries();
  logs.forEach((e, i) => {
    if (e.event.includes(key) || (e.detail ?? '').includes(key)) hits.push(`log:#${i}`);
  });
  return { scannedTables: tables.length, scannedLogEntries: logs.length, hits };
}
