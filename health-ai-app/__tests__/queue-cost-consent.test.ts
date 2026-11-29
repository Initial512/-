import test from 'node:test';
import assert from 'node:assert/strict';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { authorizeJobs, claimNextJob, listActiveMeals, reserveRequest } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function verified(env: Awaited<ReturnType<typeof makeEnv>>) {
  env.enableAi();
  return (await env.deps.visionGateway?.identity())!;
}
async function photo(env: Awaited<ReturnType<typeof makeEnv>>, name: string, agreed = false) {
  const meal = await submitPhoto(env.deps, { clientOpId: name, sourceUri: await writeFakePhoto(env.srcDir, name), captureSource: 'camera', width: 10, height: 10 });
  if (agreed) await authorizeJobs(env.deps.db, [meal.jobId!], env.deps.visionGateway!.identity()!, env.clock.t, 'manual');
  return meal;
}

test('删除记录后不能授权或领取', async () => {
  const env = await makeEnv();
  try {
    const id = await verified(env); await photo(env, 'deleted.jpg', true);
    const row = (await listActiveMeals(env.deps.db))[0]!;
    await env.deps.db.runAsync('UPDATE meals SET deleted_at=? WHERE id=?', [env.clock.t, row.meal_id]);
    await assert.rejects(authorizeJobs(env.deps.db, [row.job_id], id, env.clock.t, 'manual'));
    await runPendingJobs(env.deps); assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('v3 升级 v5 保留历史餐食、照片、任务和档案，旧任务没有授权记录', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { join } = await import('node:path');
  const { MIGRATIONS } = await import('../src/infrastructure/persistence/migrations.ts');
  const { makeTempDir, openNodeDb } = await import('./helpers/nodeAdapters.ts');
  const tmp = makeTempDir('v3-v5-');
  const path = join(tmp.dir, 'test.sqlite');
  const raw = new DatabaseSync(path);
  try {
    raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);');
    for (const m of MIGRATIONS.filter((m) => m.version <= 3)) { raw.exec(m.sql); raw.prepare('INSERT INTO schema_migrations VALUES (?,?)').run(m.version, 1); }
    raw.exec(`INSERT INTO meals (id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at) VALUES ('m','op',1,0,'2026-10-01','queued',1,1);
      INSERT INTO meal_photos (id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at) VALUES ('p','m','photos/p.jpg','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',1,'camera','local_saved',1);
      INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,created_at,updated_at) VALUES ('j','i','recognize_photo','m','p','queued','p1',1,1);
      INSERT INTO health_profiles(id,revision,input_json,eligibility_status,updated_at) VALUES ('local',1,'{}','incomplete',1);`);
  } finally { raw.close(); }
  try {
    const migrated = await openNodeDb(path);
    try {
      assert.equal((await migrated.db.getFirstAsync<{ v: number }>('SELECT MAX(version) v FROM schema_migrations'))?.v, MIGRATIONS.length);
      for (const table of ['meals','meal_photos','ai_jobs','health_profiles']) assert.equal((await migrated.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`))?.n, 1);
      assert.equal((await migrated.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_cost_consents'))?.n, 0);
      assert.equal(await claimNextJob(migrated.db, 10, 'random', true), null);
    } finally { migrated.close(); }
  } finally { tmp.cleanup(); }
});

test('保存照片时任务写入失败，餐食、照片、任务和授权整体回滚', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const db = env.deps.db;
    const broken = { ...db, transaction: (task: Parameters<typeof db.transaction>[0]) => db.transaction((tx) => task({ ...tx,
      runAsync: async (sql, params) => { const out = await tx.runAsync(sql, params); if (sql.includes('INSERT INTO ai_jobs')) throw new Error('fault'); return out; },
    })) };
    const uri = await writeFakePhoto(env.srcDir, 'rollback.jpg');
    await assert.rejects(submitPhoto({ ...env.deps, db: broken }, { clientOpId: 'rollback', sourceUri: uri, captureSource: 'camera', width: 10, height: 10 }));
    for (const table of ['meals', 'meal_photos', 'ai_jobs', 'job_cost_consents']) assert.equal((await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`))?.n, 0);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('确认范围只覆盖所选任务，新加入的任务不继承授权', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env); await photo(env, 'selected.jpg');
    const selected = (await listActiveMeals(env.deps.db))[0]!.job_id;
    await photo(env, 'added-after-preview.jpg');
    await authorizeJobs(env.deps.db, [selected], instance, env.clock.t, 'manual');
    assert.equal((await runPendingJobs(env.deps, { targetJobId: selected })).completed, 1); assert.equal(env.calls.length, 1);
    const remaining = await env.deps.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM ai_jobs j LEFT JOIN job_cost_consents c ON c.job_id=j.id WHERE c.job_id IS NULL");
    assert.equal(remaining?.n, 1);
  } finally { env.cleanup(); }
});

test('领取事务内复核网络或 Key 失败时不领取；请求预留同样复核', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env); await photo(env, 'eligibility.jpg', true);
    assert.equal(await claimNextJob(env.deps.db, env.clock.t, instance, true, async () => false), null);
    const job = await claimNextJob(env.deps.db, env.clock.t, instance, true, async () => true); assert.ok(job);
    assert.equal(await reserveRequest(env.deps.db, job.jobId, instance, env.clock.t, true, async () => false), false);
    assert.equal((await env.deps.db.getFirstAsync<{ remaining_requests: number }>('SELECT remaining_requests FROM job_cost_consents'))?.remaining_requests, 3);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_request_attempts'))?.n, 0);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});
