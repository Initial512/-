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
import type { KeyValidation } from '../infrastructure/secrets/apiKeyStore.ts';
import type { AppDeps } from './deps.ts';

export async function saveApiKey(deps: AppDeps, input: string): Promise<KeyValidation> {
  const r = await deps.keys.save(input);
  if (r.ok) {
    await setKeyPauseReason(deps.db, null);
    logger.info('key.saved');
  } else {
    logger.warn('key.rejected_format');
  }
  return r;
}

export async function deleteApiKey(deps: AppDeps): Promise<void> {
  await deps.keys.remove();
  // W1-11：「未验证」只属于刚删掉的这个 Key；Key 无效 / 余额不足的暂停照旧保留（原语义）
  if ((await getKeyPauseReason(deps.db)) === 'unverified') await setKeyPauseReason(deps.db, null);
  logger.info('key.deleted');
}

export async function deleteMeal(deps: AppDeps, mealId: string): Promise<void> {
  const paths = await cancelMeal(deps.db, mealId, deps.now());
  for (const p of paths) await deps.files.remove(p).catch(() => undefined);
  logger.info('meal.deleted', { mealId, photos: paths.length });
}

/** 冷启动：本进程内不可能有进行中的请求，所有 processing 都视为被中断 */
export async function startupRecovery(deps: AppDeps): Promise<{ recovered: number; orphansRemoved: number }> {
  const recovered = await recoverInterruptedJobs(deps.db, deps.now(), 0);
  const orphans = await findOrphanPhotos(deps.files, await listReferencedPhotoPaths(deps.db));
  for (const o of orphans) await deps.files.remove(o).catch(() => undefined);
  logger.info('startup.recovery', { recovered, orphansRemoved: orphans.length });
  return { recovered, orphansRemoved: orphans.length };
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
