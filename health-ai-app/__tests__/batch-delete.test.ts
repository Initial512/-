import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteMeals } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import type { SqlValue } from '../src/infrastructure/persistence/sqlDatabase.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('批量删除：引用照片只扫一次，部分失败不影响其余，文件随之清理', async () => {
  const env = await makeEnv();
  try {
    const photo = await writeFakePhoto(env.srcDir, 'batch.jpg');
    const ids: string[] = [];
    for (const op of ['a', 'b', 'c', 'd']) {
      ids.push((await submitPhoto(env.deps, { clientOpId: op, sourceUri: photo, captureSource: 'camera', width: 10, height: 10 })).mealId);
      env.clock.t += 1000;
    }
    const paths = await env.deps.db.getAllAsync<{ meal_id: string; relative_path: string }>('SELECT meal_id, relative_path FROM meal_photos');
    await env.deps.db.execAsync(`CREATE TRIGGER fail_c BEFORE UPDATE OF deleted_at ON meals WHEN NEW.id='${ids[2]}' BEGIN SELECT RAISE(ABORT,'synthetic'); END`);
    let scans = 0;
    const getAllAsync = env.deps.db.getAllAsync.bind(env.deps.db);
    const db = { ...env.deps.db, getAllAsync: <T>(sql: string, params?: SqlValue[]) => {
      if (/SELECT relative_path FROM meal_photos p WHERE p.status != 'deleted'/.test(sql)) scans += 1;
      return getAllAsync<T>(sql, params);
    } };
    const result = await deleteMeals({ ...env.deps, db }, [ids[0]!, ids[1]!, ids[2]!]);
    assert.deepEqual(result, { deleted: [ids[0], ids[1]], failed: [ids[2]] });
    assert.equal(scans, 1);
    for (const p of paths) {
      const gone = p.meal_id === ids[0] || p.meal_id === ids[1];
      assert.equal(await env.deps.files.exists(p.relative_path), !gone, p.meal_id);
    }
    assert.deepEqual(await deleteMeals(env.deps, []), { deleted: [], failed: [] });
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});
