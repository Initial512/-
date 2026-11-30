/**
 * 软删除数据的保留策略。
 *
 * 只回收「用户已经删除的餐食」留下的子行：任务、请求审计、食物快照、照片元数据。
 * 正常餐食的历史一律不动 —— `ai_jobs` / `food_items` 是识别与纠正的审计记录（含计费与
 * 图像来源），删掉会破坏「当前 revision 的食物来自哪张照片/哪次任务」的追溯。
 *
 * `meals` 行本身保留删除痕迹，用户说明由删餐和启动维护清除；
 * 而占空间的是 `ai_jobs.result_json` / `raw_content_excerpt` 和每次纠正复制的 `food_items`。
 *
 * 删除顺序受外键约束：
 *   job_request_attempts → food_items → ai_jobs → meal_photos（meals 不动）
 * 食物来源外键使用 RESTRICT，请求尝试和费用授权则在删除任务时级联删除。
 */
import { createDatabaseScope, type SqlDatabaseSource } from './sqlDatabase.ts';
import { clearMealTaskText } from './mealTaskPrivacy.ts';
import { withRemoteApplyGuard } from './cloudSyncRepository.ts';

/** 每 7 天最多扫一次：这是维护动作，不值得每次冷启动都跑。 */
export const RETENTION_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
/** 删除满 24 小时才回收：刚删完还在页面上看着的那一餐不要立刻动。 */
export const DELETED_MEAL_RETENTION_MS = 24 * 60 * 60 * 1000;
/** 单次最多处理的餐食数：把长事务切小，避免拖慢冷启动。 */
const BATCH = 50;

const SETTING = 'meal_retention_last_run_v1';

/** 不受子行清理节流和批次限制，清除旧墓碑中的用户说明。 */
export async function clearDeletedMealDescriptions(rawDb: SqlDatabaseSource): Promise<void> {
  const db = createDatabaseScope(rawDb);
  await db.transaction(async tx => {
    await withRemoteApplyGuard(tx, async () => {
      await tx.runAsync('UPDATE meals SET user_description = NULL WHERE deleted_at IS NOT NULL AND user_description IS NOT NULL');
    });
  });
}

/** 独立于保留清理节流，收敛历史任务中的直接说明和失败摘录。 */
export async function clearDeletedMealTaskText(rawDb: SqlDatabaseSource): Promise<void> {
  const db = createDatabaseScope(rawDb);
  await db.transaction(tx => withRemoteApplyGuard(tx, () => clearMealTaskText(tx)));
}

export interface PurgeResult {
  /** 本次清理了子行的餐食数量 */
  purged: number;
  /** 未到扫描周期，本次跳过 */
  skipped: boolean;
}

export async function purgeDeletedMealRemnants(
  rawDb: SqlDatabaseSource,
  now: number,
  options: { intervalMs?: number; retentionMs?: number; batch?: number } = {},
): Promise<PurgeResult> {
  const db = createDatabaseScope(rawDb);
  const intervalMs = options.intervalMs ?? RETENTION_INTERVAL_MS;
  const retentionMs = options.retentionMs ?? DELETED_MEAL_RETENTION_MS;
  const batch = options.batch ?? BATCH;

  const last = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTING]);
  const lastRun = Number(last?.value);
  if (Number.isFinite(lastRun) && lastRun > 0 && now - lastRun < intervalMs) return { purged: 0, skipped: true };

  let purged = 0;
  await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    // 只选过保留期、无在途任务且仍有子行的已删除餐食，避免已清空的墓碑占用批次名额。
    const meals = await tx.getAllAsync<{ id: string }>(
      `SELECT m.id FROM meals m
        WHERE m.deleted_at IS NOT NULL AND m.deleted_at <= ?
          AND NOT EXISTS (SELECT 1 FROM sync_outbox o WHERE o.entity_type='meal' AND o.entity_id=m.id)
          AND NOT EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id = m.id AND j.state IN ('queued','processing','retry_wait'))
          AND (
            EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id = m.id)
            OR EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id = m.id)
            OR EXISTS (SELECT 1 FROM meal_photos p WHERE p.meal_id = m.id)
          )
        ORDER BY m.deleted_at
        LIMIT ?`,
      [now - retentionMs, batch],
    );

    for (const meal of meals) {
      const id = meal.id;
      // 在途任务受到候选查询保护。reserved 是本地额度预留，不能证明请求送达或产生费用。
      // 此处先删除其他尝试；任务物理删除时，剩余 reserved 尝试也会级联删除。
      await tx.runAsync(
        `DELETE FROM job_request_attempts WHERE outcome != 'reserved'
          AND job_id IN (SELECT id FROM ai_jobs WHERE meal_id = ?)`, [id]);
      await tx.runAsync('DELETE FROM food_items WHERE meal_id = ?', [id]);
      await tx.runAsync('DELETE FROM ai_jobs WHERE meal_id = ?', [id]);
      await tx.runAsync('DELETE FROM meal_photos WHERE meal_id = ?', [id]);
    }
    // 没有候选也要记时间戳：否则每次冷启动都会重复做一次范围查询。
    await tx.runAsync(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [SETTING, String(now)]);

    purged = meals.length;
  }));
  return { purged, skipped: false };
}
