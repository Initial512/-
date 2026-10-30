import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import {
  claimNextJob,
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
