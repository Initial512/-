import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import { syncMealStatusFromJobs } from '../src/infrastructure/persistence/mealStatusSync.ts';
import { MealEditDeletedError } from '../src/domain/meals/mealEditError.ts';
import {
  claimNextJob,
  setMealType,
  updateMealDate,
  findMealRecord,
  listActiveMeals,
  authorizeJobs,
  createMealWithPhotoAndJob,
  recoverInterruptedJobs,
  type NewMealInput,
} from '../src/infrastructure/persistence/mealRepository.ts';
import { makeTempDir, openNodeDb } from './helpers/nodeAdapters.ts';

const input = (over: Partial<NewMealInput> = {}): NewMealInput => ({
  clientOpId: 'op-1',
  mealId: 'meal-1',
  photoId: 'photo-1',
  jobId: 'job-1',
  relativePath: 'photos/photo-1.jpg',
  sha256: 'a'.repeat(64),
  byteSize: 1234,
  width: 4000,
  height: 3000,
  captureSource: 'library',
  capturedAtUtc: 1_000,
  tzOffsetMin: 480,
  statisticsDate: '2026-10-26',
  promptVersion: 'm0-food-v1',
  now: 1_000,
  ...over,
});

describe('SQLite 迁移与约束（node:sqlite 实际执行同一套 SQL）', () => {
  test('迁移幂等，外键开启', async () => {
    const tmp = makeTempDir('m0-db-');
    try {
      const { db, close } = await openNodeDb(join(tmp.dir, 'a.sqlite'));
      assert.equal(await migrate(db), MIGRATIONS.length);
      const fk = await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
      assert.equal(fk?.foreign_keys, 1);
      const jm = await db.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode');
      assert.equal(jm?.journal_mode, 'wal');
      assert.equal((await db.getFirstAsync<{ synchronous: number }>('PRAGMA synchronous'))?.synchronous, 2);
      assert.equal((await db.getFirstAsync<{ timeout: number }>('PRAGMA busy_timeout'))?.timeout, 4000);
      assert.equal((await db.getFirstAsync<{ cache_size: number }>('PRAGMA cache_size'))?.cache_size, -8000);
      await assert.rejects(
        db.runAsync(
          `INSERT INTO meal_photos (id, meal_id, relative_path, sha256, byte_size, capture_source, status, created_at)
           VALUES ('p', 'no-such-meal', 'photos/p.jpg', ?, 1, 'camera', 'local_saved', 0)`,
          ['b'.repeat(64)],
        ),
        /FOREIGN KEY/,
      );
      close();
    } finally {
      tmp.cleanup();
    }
  });

  test('v8 索引：任务按 photo_id 反查走索引，不再全表扫描 ai_jobs', async () => {
    const tmp = makeTempDir('m0-db-');
    try {
      const { db, close } = await openNodeDb(join(tmp.dir, 'a.sqlite'));
      const index = await db.getFirstAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_ai_jobs_photo'");
      assert.equal(index?.name, 'idx_ai_jobs_photo');
      // 读取路径（loadDashboard / listActiveMeals）都用 officialPhoto() 的这个反查；
      // 计划里出现 SCAN 就说明索引失效了。
      const plan = await db.getAllAsync<{ detail: string }>(
        `EXPLAIN QUERY PLAN SELECT 1 FROM ai_jobs replacement WHERE replacement.photo_id = 'photo-1'`);
      assert.ok(plan.some((row) => /idx_ai_jobs_photo/.test(row.detail)), JSON.stringify(plan));
      close();
    } finally {
      tmp.cleanup();
    }
  });

  test('路径约束：拒绝目录穿越与私有目录外路径', async () => {
    const tmp = makeTempDir('m0-db-');
    try {
      const { db, close } = await openNodeDb(join(tmp.dir, 'a.sqlite'));
      await assert.rejects(createMealWithPhotoAndJob(db, input({ relativePath: 'photos/../secret.jpg' })), /CHECK/);
      await assert.rejects(
        createMealWithPhotoAndJob(db, input({ clientOpId: 'op-2', relativePath: '/sdcard/x.jpg' })),
        /CHECK/,
      );
      // 事务回滚：失败的插入不能留下半条餐食
      const n = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM meals');
      assert.equal(n?.n, 0);
      close();
    } finally {
      tmp.cleanup();
    }
  });

  test('同一 clientOpId 只生成一条 Meal / Photo / Job', async () => {
    const tmp = makeTempDir('m0-db-');
    try {
      const { db, close } = await openNodeDb(join(tmp.dir, 'a.sqlite'));
      const a = await createMealWithPhotoAndJob(db, input());
      const b = await createMealWithPhotoAndJob(
        db,
        input({ mealId: 'meal-2', photoId: 'photo-2', jobId: 'job-2', relativePath: 'photos/photo-2.jpg' }),
      );
      assert.deepEqual(a, { created: true, mealId: 'meal-1' });
      assert.deepEqual(b, { created: false, mealId: 'meal-1' });
      for (const t of ['meals', 'meal_photos', 'ai_jobs']) {
        const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`);
        assert.equal(r?.n, 1, t);
      }
      close();
    } finally {
      tmp.cleanup();
    }
  });

  test('关闭数据库后重新打开（模拟 App 进程重启）数据仍在，processing 任务被恢复', async () => {
    const tmp = makeTempDir('m0-db-');
    const path = join(tmp.dir, 'restart.sqlite');
    try {
      const first = await openNodeDb(path);
      await createMealWithPhotoAndJob(first.db, input());
      await authorizeJobs(first.db, ['job-1'], 'instance-a', 1_000, 'manual');
      const claimed = await claimNextJob(first.db, 2_000, 'instance-a', true);
      assert.equal(claimed?.jobId, 'job-1');
      first.close(); // 进程在请求途中被杀

      const second = await openNodeDb(path);
      const before = await second.db.getFirstAsync<{ state: string; attempts: number }>(
        'SELECT state, attempts FROM ai_jobs',
      );
      assert.deepEqual({ ...before }, { state: 'processing', attempts: 1 });
      assert.equal(await recoverInterruptedJobs(second.db, 3_000, 0), 1);
      const after = await second.db.getFirstAsync<{ state: string; attempts: number }>(
        'SELECT state, attempts FROM ai_jobs',
      );
      assert.deepEqual({ ...after }, { state: 'queued', attempts: 1 }, '已发出的请求可能已计费，次数不回退');
      const meal = await second.db.getFirstAsync<{ status: string }>('SELECT status FROM meals');
      assert.equal(meal?.status, 'queued');
      second.close();
    } finally {
      tmp.cleanup();
    }
  });

  test('餐食状态镜像只在状态真的变化时写库，不白刷 updated_at', async () => {
    const tmp = makeTempDir('m0-db-');
    try {
      const { db, close } = await openNodeDb(join(tmp.dir, 'mirror.sqlite'));
      try {
        await createMealWithPhotoAndJob(db, input()); // meals.status='queued'，任务 queued
        const created = await db.getFirstAsync<{ status: string; updated_at: number }>('SELECT status, updated_at FROM meals');
        assert.equal(created?.status, 'queued');

        // 状态没变：整行不写，updated_at 保持创建时间
        await syncMealStatusFromJobs(db, 5_000, ['meal-1']);
        const untouched = await db.getFirstAsync<{ updated_at: number }>('SELECT updated_at FROM meals');
        assert.equal(untouched?.updated_at, created?.updated_at);

        // 任务进入 processing：状态跟着变，时间戳一起更新
        await db.runAsync("UPDATE ai_jobs SET state='processing' WHERE id='job-1'");
        await syncMealStatusFromJobs(db, 6_000, ['meal-1']);
        const moved = await db.getFirstAsync<{ status: string; updated_at: number }>('SELECT status, updated_at FROM meals');
        assert.deepEqual({ ...moved }, { status: 'processing', updated_at: 6_000 });

        // 再同步一次：状态相同，不再改动
        await syncMealStatusFromJobs(db, 7_000, ['meal-1']);
        const stable = await db.getFirstAsync<{ updated_at: number }>('SELECT updated_at FROM meals');
        assert.equal(stable?.updated_at, 6_000);
      } finally {
        close();
      }
    } finally {
      tmp.cleanup();
    }
  });

  test('镜像算不出状态（任务全被 cancelled/retired 过滤）时不写 NULL、不抛约束错误', async () => {
    const tmp = makeTempDir('m0-db-');
    try {
      const { db, close } = await openNodeDb(join(tmp.dir, 'mirror-null.sqlite'));
      try {
        await createMealWithPhotoAndJob(db, input());
        // 病态数据：唯一任务被取消，但餐食没被软删除（例如历史上的异常中断）
        await db.runAsync("UPDATE ai_jobs SET state='cancelled' WHERE id='job-1'");
        await syncMealStatusFromJobs(db, 8_000, ['meal-1']);
        const row = await db.getFirstAsync<{ status: string; updated_at: number }>('SELECT status, updated_at FROM meals');
        assert.equal(row?.status, 'queued', '状态算不出来时保持原值，不能写成 NULL');
      } finally {
        close();
      }
    } finally {
      tmp.cleanup();
    }
  });

  test('claim 是原子的：同一任务不会被领取两次', async () => {
    const tmp = makeTempDir('m0-db-');
    try {
      const { db, close } = await openNodeDb(join(tmp.dir, 'a.sqlite'));
      try {
        await createMealWithPhotoAndJob(db, input());
        await authorizeJobs(db, ['job-1'], 'instance-a', 1_000, 'manual');
        assert.equal(await claimNextJob(db, 999, 'instance-a', true), null, '未到 next_attempt_at 不可领取');
        const [x, y] = await Promise.all([claimNextJob(db, 2_000, 'instance-a', true), claimNextJob(db, 2_000, 'instance-a', true)]);
        assert.equal([x, y].filter(Boolean).length, 1);
      } finally {
        close();
      }
    } finally {
      tmp.cleanup();
    }
  });
});


test('setMealType changes only meal_type and updated_at, preserves related rows, and rejects deleted meals', async () => {
  const tmp = makeTempDir('meal-slot-');
  const { db, close } = await openNodeDb(join(tmp.dir, 'a.sqlite'));
  try {
    await createMealWithPhotoAndJob(db, input({ consent: { keyInstanceId: 'test-instance', source: 'new_photo', allowedRequests: 3 } }));
    const before = await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM meals WHERE id=?', ['meal-1']);
    const related = async () => Promise.all(['ai_jobs', 'meal_photos', 'food_items', 'job_cost_consents'].map(t => db.getAllAsync(`SELECT * FROM ${t}`)));
    const relatedBefore = await related();
    await setMealType(db, 'meal-1', '晚餐', 2000);
    const after = await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM meals WHERE id=?', ['meal-1']);
    assert.deepEqual({ ...after }, { ...before, meal_type: '晚餐', updated_at: 2000 });
    assert.deepEqual(await related(), relatedBefore);
    assert.equal((await findMealRecord(db, 'meal-1'))?.meal_type, '晚餐');
    assert.equal((await listActiveMeals(db))[0]?.meal_type, '晚餐');
    assert.equal((await findMealRecord(db, 'meal-1'))?.local_tz_offset_min, 480);
    await db.runAsync('UPDATE meals SET deleted_at=3000 WHERE id=?', ['meal-1']);
    await assert.rejects(setMealType(db, 'meal-1', '早餐', 4000), /记录不可用/);
    assert.equal((await db.getFirstAsync<{ meal_type: string }>('SELECT meal_type FROM meals'))?.meal_type, '晚餐');
    await assert.rejects(setMealType(db, 'missing', '早餐', 4000), /记录不可用/);
  } finally { close(); tmp.cleanup(); }
});

for (const mealType of [null, 'legacy', '晚餐']) {
  test(`updateMealDate preserves snapshot/related rows and original displayed slot (${mealType})`, async () => {
    const tmp = makeTempDir('meal-date-');
    const { db, close } = await openNodeDb(join(tmp.dir, 'a.sqlite'));
    try {
      await createMealWithPhotoAndJob(db, input({ capturedAtUtc: Date.UTC(2026, 9, 31, 19, 59), statisticsDate: '2026-10-31',
        consent: { keyInstanceId: 'local', source: 'new_photo', allowedRequests: 3 } }));
      await db.runAsync('UPDATE meals SET meal_type=? WHERE id=?', [mealType, 'meal-1']);
      await db.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,
        protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
        VALUES ('food','meal-1',1,'米饭','active',100,90,110,1,1,20,'ai_fallback','local','v1','',1000,'photo-1','job-1',0)`);
      const before = await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM meals');
      const related = async () => Promise.all(['food_items', 'meal_photos', 'ai_jobs', 'job_cost_consents', 'job_request_attempts']
        .map(table => db.getAllAsync(`SELECT * FROM ${table}`)));
      const relatedBefore = await related();
      const args = { selectedDate: '2026-11-01', today: '2026-11-03', minDate: '2026-10-01', now: Date.UTC(2026, 10, 3) };
      await updateMealDate(db, 'meal-1', args);
      const after = await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM meals');
      assert.deepEqual({ ...after }, { ...before, captured_at_utc: Date.UTC(2026, 10, 1, 19, 59),
        statistics_date: args.selectedDate, updated_at: args.now, meal_type: mealType === '晚餐' ? mealType : '加餐' });
      assert.deepEqual(await related(), relatedBefore);
      await updateMealDate(db, 'meal-1', { ...args, now: args.now + 1000 });
      assert.deepEqual(await db.getFirstAsync('SELECT * FROM meals'), after, 'same day is a no-op');
      await assert.rejects(updateMealDate(db, 'meal-1', { ...args, selectedDate: '2026-11-04' }));
      assert.deepEqual(await db.getFirstAsync('SELECT * FROM meals'), after);
      // Force a failure after the SQL update, so rollback must undo every changed column.
      const failingDb: typeof db = { ...db, transaction: task => db.transaction(txn => task({ ...txn,
        runAsync: async (sql, params) => { await txn.runAsync(sql, params); throw new Error('disk failure'); },
      })) };
      await assert.rejects(updateMealDate(failingDb, 'meal-1', { ...args, selectedDate: '2026-11-02' }), /disk failure/);
      assert.deepEqual(await db.getFirstAsync('SELECT * FROM meals'), after);
      const noChangesDb: typeof db = { ...db, transaction: task => db.transaction(txn => task({ ...txn,
        runAsync: async (sql, params) => { await txn.runAsync(sql, params); return { changes: 0 }; },
      })) };
      await assert.rejects(updateMealDate(noChangesDb, 'meal-1', { ...args, selectedDate: '2026-11-02' }), MealEditDeletedError);
      assert.deepEqual(await db.getFirstAsync('SELECT * FROM meals'), after);
      await db.runAsync('UPDATE meals SET deleted_at=1 WHERE id=?', ['meal-1']);
      await assert.rejects(updateMealDate(db, 'meal-1', args), MealEditDeletedError);
      await assert.rejects(updateMealDate(db, 'missing', args), MealEditDeletedError);
      assert.deepEqual(await related(), relatedBefore);
    } finally { close(); tmp.cleanup(); }
  });
}
