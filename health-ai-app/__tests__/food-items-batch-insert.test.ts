import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insertActiveFoodRows } from '../src/infrastructure/persistence/recognitionFoodValues.ts';
import type { SqlExecutor, SqlValue } from '../src/infrastructure/persistence/sqlDatabase.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

type Ids = { meal: string; job: string; photo: string };
const row = (ids: Ids, i: number): SqlValue[] => [`${ids.job}:${i}`, ids.meal, 1, `食物${i}`,
  100, 90, 110, 1, 2, 3, 'ai_fallback', 'deepseek:test', 'v1', '[]', 1000, ids.photo, ids.job, i, 1];

function counting(tx: SqlExecutor) {
  let statements = 0;
  return { tx: { ...tx, runAsync: (sql: string, params?: SqlValue[]) => { statements += 1; return tx.runAsync(sql, params); } } as SqlExecutor, count: () => statements };
}

test('food_items 批量插入：按 40 行分批，一条语句插多行，列值与逐行插入一致', async () => {
  const env = await makeEnv();
  try {
    const { mealId } = await submitPhoto(env.deps, { clientOpId: 'batch', sourceUri: await writeFakePhoto(env.srcDir, 'batch.jpg'), captureSource: 'camera', width: 10, height: 10 });
    const job = (await env.deps.db.getFirstAsync<{ id: string; photo_id: string }>('SELECT id, photo_id FROM ai_jobs WHERE meal_id=?', [mealId]))!;
    const ids: Ids = { meal: mealId, job: job.id, photo: job.photo_id };
    await env.deps.db.transaction(async (tx) => {
      const c = counting(tx);
      await insertActiveFoodRows(c.tx, Array.from({ length: 41 }, (_, i) => row(ids, i)));
      assert.equal(c.count(), 2);
      await insertActiveFoodRows(c.tx, []);
      assert.equal(c.count(), 2, '空列表不发语句');
    });
    const rows = await env.deps.db.getAllAsync<{ id: string; status: string; candidate_index: number; intake_ratio: number; kcal_low: number }>(
      "SELECT id,status,candidate_index,intake_ratio,kcal_low FROM food_items WHERE meal_id=? ORDER BY candidate_index", [mealId]);
    assert.equal(rows.length, 41);
    assert.deepEqual({ ...rows[40] }, { id: `${job.id}:40`, status: 'active', candidate_index: 40, intake_ratio: 1, kcal_low: 90 });
    await assert.rejects(env.deps.db.transaction((tx) => insertActiveFoodRows(tx, [row(ids, 99).slice(1)])), /参数数量/);
  } finally { env.cleanup(); }
});
