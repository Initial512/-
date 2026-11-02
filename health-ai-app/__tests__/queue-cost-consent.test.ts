import test from 'node:test';
import assert from 'node:assert/strict';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { startupRecovery } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { authorizeJobs, claimNextJob, listActiveMeals, reserveRequest, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { createApiKeyStore, API_KEY_INSTANCE_STORAGE_KEY } from '../src/infrastructure/secrets/apiKeyStore.ts';
import { makeEnv, TEST_KEY, memorySecretStorage, okCompletion, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function verified(env: Awaited<ReturnType<typeof makeEnv>>) {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return (await env.deps.keys.verifiedInstance())!;
}
async function photo(env: Awaited<ReturnType<typeof makeEnv>>, name: string, agreed = false) {
  return submitPhoto(env.deps, { clientOpId: name, sourceUri: await writeFakePhoto(env.srcDir, name), captureSource: 'camera', width: 10, height: 10, recognizeWithConsent: agreed ? true : undefined });
}

test('v4 任务和逐张授权同事务创建，取消只保存照片且无请求', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    await photo(env, 'local.jpg');
    await photo(env, 'consented.jpg', true);
    const rows = await env.deps.db.getAllAsync<{ job_id: string; state: string; remaining_requests: number }>('SELECT job_id, state, remaining_requests FROM job_cost_consents');
    assert.equal(rows.length, 1); assert.equal(rows[0]?.state, 'granted'); assert.equal(rows[0]?.remaining_requests, 3);
    assert.equal((await runPendingJobs(env.deps)).completed, 1); assert.equal(env.calls.length, 1);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>("SELECT count(*) n FROM ai_jobs WHERE state='queued'"))?.n, 1);
  } finally { env.cleanup(); }
});

test('Key 更换不继承授权；暂停、离线及预算耗尽均不发请求', async () => {
  const env = await makeEnv();
  try {
    const id = await verified(env); await photo(env, 'photo.jpg', true);
    await setKeyPauseReason(env.deps.db, 'auth'); await runPendingJobs(env.deps);
    await setKeyPauseReason(env.deps.db, null); env.online.v = false; await runPendingJobs(env.deps);
    env.online.v = true;
    await env.deps.db.runAsync('UPDATE job_cost_consents SET remaining_requests=0'); await runPendingJobs(env.deps);
    await env.deps.db.runAsync('UPDATE job_cost_consents SET remaining_requests=1');
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    assert.notEqual(await env.deps.keys.verifiedInstance(), id); await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('明确授权的 11 项合并并发触发，持续处理而不重复', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    for (let i = 0; i < 11; i++) await photo(env, `batch-${i}.jpg`, true);
    const [a, b, c] = await Promise.all([runPendingJobs(env.deps), runPendingJobs(env.deps), runPendingJobs(env.deps)]);
    assert.equal(a.completed, 11); assert.equal(b.completed, 11); assert.equal(c.completed, 11); assert.equal(env.calls.length, 11);
  } finally { env.cleanup(); }
});

test('预留请求后进程中断：标记送达不确定，不自动重发；明确确认后继续', async () => {
  const env = await makeEnv();
  try {
    const id = await verified(env); await photo(env, 'interrupted.jpg', true);
    const job = await claimNextJob(env.deps.db, env.clock.t, id, true); assert.ok(job);
    assert.equal(await reserveRequest(env.deps.db, job.jobId, id, env.clock.t, true), true);
    await startupRecovery(env.deps);
    assert.equal((await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents'))?.state, 'delivery_uncertain');
    await runPendingJobs(env.deps); assert.equal(env.calls.length, 0);
    await authorizeJobs(env.deps.db, [job.jobId], id, env.clock.t, 'manual');
    assert.equal((await runPendingJobs(env.deps)).completed, 1); assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('真实发送后连接中断：不自动重发', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await photo(env, 'network.jpg', true);
    env.setResponder(async () => { throw new TypeError('network failed'); });
    await runPendingJobs(env.deps);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    await runPendingJobs(env.deps); assert.equal(env.calls.length, 1);
    assert.equal((await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents'))?.state, 'delivery_uncertain');
  } finally { env.cleanup(); }
});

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

test('安全存储写入中断后实例不可验证，旧授权无法继承', async () => {
  const storage = memorySecretStorage();
  const store = createApiKeyStore(storage, () => 'random-instance-a');
  await store.save(TEST_KEY); await store.markVerified(1000);
  const broken = createApiKeyStore({ ...storage, setItemAsync: async (key, value) => {
    if (key === API_KEY_INSTANCE_STORAGE_KEY && value !== 'pending') throw new Error('simulated write failure');
    await storage.setItemAsync(key, value);
  } }, () => 'random-instance-b');
  await assert.rejects(broken.save(TEST_KEY));
  assert.equal(await broken.verifiedInstance(), null);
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
      assert.equal((await migrated.db.getFirstAsync<{ v: number }>('SELECT MAX(version) v FROM schema_migrations'))?.v, 5);
      for (const table of ['meals','meal_photos','ai_jobs','health_profiles']) assert.equal((await migrated.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`))?.n, 1);
      assert.equal((await migrated.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_cost_consents'))?.n, 0);
      assert.equal(await claimNextJob(migrated.db, 10, 'random', true), null);
    } finally { migrated.close(); }
  } finally { tmp.cleanup(); }
});

test('创建任务与授权写入发生故障时整体回滚', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const db = env.deps.db;
    const broken = { ...db, transaction: (task: Parameters<typeof db.transaction>[0]) => db.transaction((tx) => task({ ...tx,
      runAsync: async (sql, params) => { const out = await tx.runAsync(sql, params); if (sql.includes('INSERT INTO job_cost_consents')) throw new Error('fault'); return out; },
    })) };
    const uri = await writeFakePhoto(env.srcDir, 'rollback.jpg');
    await assert.rejects(submitPhoto({ ...env.deps, db: broken }, { clientOpId: 'rollback', sourceUri: uri, captureSource: 'camera', width: 10, height: 10, recognizeWithConsent: true }));
    for (const table of ['meals', 'meal_photos', 'ai_jobs', 'job_cost_consents']) assert.equal((await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`))?.n, 0);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('冷启动读取持久授权后恢复，联网恢复只处理已授权项', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await photo(env, 'cold-authorized.jpg', true); await photo(env, 'cold-unknown.jpg');
    env.nodeDb.close();
    const { openNodeDb } = await import('./helpers/nodeAdapters.ts');
    const reopened = await openNodeDb(env.dbPath);
    try {
      const deps = { ...env.deps, db: reopened.db };
      env.online.v = false; await startupRecovery(deps); assert.equal((await runPendingJobs(deps)).stopReason, 'offline');
      env.online.v = true; assert.equal((await runPendingJobs(deps)).completed, 1);
      assert.equal(env.calls.length, 1);
      assert.equal((await reopened.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM ai_jobs WHERE state='queued'"))?.n, 1);
    } finally { reopened.close(); }
  } finally { env.cleanup(); }
});

test('确认范围只覆盖所选任务，新加入的任务不继承授权', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env); await photo(env, 'selected.jpg');
    const selected = (await listActiveMeals(env.deps.db))[0]!.job_id;
    await photo(env, 'added-after-preview.jpg');
    await authorizeJobs(env.deps.db, [selected], instance, env.clock.t, 'manual');
    assert.equal((await runPendingJobs(env.deps)).completed, 1); assert.equal(env.calls.length, 1);
    const remaining = await env.deps.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM ai_jobs j LEFT JOIN job_cost_consents c ON c.job_id=j.id WHERE c.job_id IS NULL");
    assert.equal(remaining?.n, 1);
  } finally { env.cleanup(); }
});

test('忙碌期间触发新任务不会丢失，且正在发送的任务不重复', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await photo(env, 'inflight.jpg', true);
    let release!: () => void;
    env.setResponder(() => new Promise((resolve) => { release = () => resolve(okCompletion(VALID_RECOGNITION)); }));
    const first = runPendingJobs(env.deps);
    while (!env.calls.length) await new Promise((r) => setTimeout(r, 1));
    await photo(env, 'added-while-busy.jpg', true);
    const second = runPendingJobs(env.deps);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION)); release();
    assert.equal((await first).completed, 2); assert.equal((await second).completed, 2); assert.equal(env.calls.length, 2);
  } finally { env.cleanup(); }
});

test('冷启动、后台返回和网络恢复触发已授权队列；重复 active 不触发', async () => {
  const env = await makeEnv();
  try {
    const { createQueueTriggers } = await import('../src/app/queueTriggers.ts');
    await verified(env); await photo(env, 'start-event.jpg', true);
    let triggers = 0;
    const lifecycle = createQueueTriggers(async () => { triggers++; await runPendingJobs(env.deps); }, 'active');
    await lifecycle.start(); assert.equal(env.calls.length, 1);
    await photo(env, 'resume-event.jpg', true);
    await lifecycle.appState('active'); assert.equal(env.calls.length, 1);
    await lifecycle.appState('background'); await lifecycle.appState('active'); assert.equal(env.calls.length, 2);
    await photo(env, 'network-event.jpg', true); env.online.v = false;
    await lifecycle.network(false); env.online.v = true;
    await lifecycle.network(true); assert.equal(env.calls.length, 3); assert.equal(triggers, 3);
  } finally { env.cleanup(); }
});

test('Key 写入后补偿也失败时保持暂停，不消费旧任务', async () => {
  const env = await makeEnv();
  try {
    const { confirmKeySetup } = await import('../src/application/keySetup.ts');
    await verified(env); await photo(env, 'compensation.jpg', true);
    const originalSave = env.deps.keys.save;
    env.deps.keys.save = async (key) => { await originalSave(key); throw new Error('模拟写入及恢复失败'); };
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    await assert.rejects(confirmKeySetup(env.deps, 'sk-replacement-test0000000000000002', { agreed: true }));
    assert.equal((await env.deps.db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='deepseek_key_paused_reason'"))?.value, 'unverified');
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 1, '仅测试请求，未发送照片');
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

test('P0：系统改字体后的前台恢复不得启动付费队列', async () => {
  const env = await makeEnv();
  try {
    const { createQueueTriggers } = await import('../src/app/queueTriggers.ts');
    await verified(env); await photo(env, 'font-change.jpg', true);
    const { createRecoveryCoordinator } = await import('../src/application/recoveryCoordinator.ts');
    let scale = 1;
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, async () => ({ scale, trusted: true }));
    await env.deps.recovery.permit('app_start'); // 首次可信读取建立基线，不发送
    const lifecycle = createQueueTriggers(async (trigger) => { await runPendingJobs(env.deps, { trigger }); }, 'active');
    scale = 1.3; // 明确的配置变化证据，与后台→前台事件一起输入
    await lifecycle.appState('background');
    await lifecycle.appState('active');
    assert.equal(env.calls.length, 0, '改字体返回前台不得启动付费请求');
  } finally { env.cleanup(); }
});

test('字体基线跨 runtime 保存：1→1.3→2 不发送，同时网络事件不能解锁，下次正常恢复可处理', async () => {
  const env = await makeEnv();
  try {
    const { createRecoveryCoordinator } = await import('../src/application/recoveryCoordinator.ts');
    let scale = 1;
    const read = async () => ({ scale, trusted: true });
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, read);
    await verified(env); await photo(env, 'persistent-font.jpg', true);
    await runPendingJobs(env.deps, { trigger: 'app_start' }); assert.equal(env.calls.length, 0);
    scale = 1.3;
    await Promise.all([runPendingJobs(env.deps, { trigger: 'app_resume' }), runPendingJobs(env.deps, { trigger: 'network_restored' })]);
    assert.equal(env.calls.length, 0);
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, read); // 新协调器模拟 JS runtime 重建
    scale = 2;
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    await runPendingJobs(env.deps, { trigger: 'network_restored' });
    await runPendingJobs(env.deps, { trigger: 'due_check' });
    assert.equal(env.calls.length, 0);
    await runPendingJobs(env.deps, { trigger: 'app_resume' });
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('正常同字体前台恢复可处理；未知、异常和不可信缓存不得自动请求，明确手动仍可继续', async () => {
  const env = await makeEnv();
  try {
    const { createRecoveryCoordinator } = await import('../src/application/recoveryCoordinator.ts');
    let mode = 'known';
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, async () => {
      if (mode === 'error') throw new Error('read failed');
      if (mode === 'unknown') return null;
      return { scale: 1, trusted: mode !== 'cached' };
    });
    await verified(env); await photo(env, 'same-font.jpg', true);
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    await runPendingJobs(env.deps, { trigger: 'app_resume' }); assert.equal(env.calls.length, 1);
    await photo(env, 'unknown-font.jpg', true);
    for (mode of ['error', 'unknown', 'cached']) {
      await runPendingJobs(env.deps, { trigger: 'app_resume' });
      await runPendingJobs(env.deps, { trigger: 'network_restored' });
    }
    assert.equal(env.calls.length, 1);
    await runPendingJobs(env.deps, { trigger: 'manual' }); assert.equal(env.calls.length, 2);
  } finally { env.cleanup(); }
});

test('图片准备期间字体变化：网络请求前门禁复核阻断，不丢失任务', async () => {
  const env = await makeEnv();
  try {
    const { createRecoveryCoordinator } = await import('../src/application/recoveryCoordinator.ts');
    let scale = 1;
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, async () => ({ scale, trusted: true }));
    await verified(env); await photo(env, 'race-font.jpg', true);
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    const prepare = env.deps.prepareImage;
    env.deps.prepareImage = async (uri) => { scale = 1.3; return prepare(uri); };
    await runPendingJobs(env.deps, { trigger: 'app_resume' }); assert.equal(env.calls.length, 0);
    assert.equal((await listActiveMeals(env.deps.db)).length, 1);
    assert.equal((await env.deps.db.getFirstAsync<{ remaining_requests: number }>('SELECT remaining_requests FROM job_cost_consents'))?.remaining_requests, 3);
  } finally { env.cleanup(); }
});

test('配置门禁放行也不能发送未知授权或送达不确定任务', async () => {
  const env = await makeEnv();
  try {
    const { createRecoveryCoordinator } = await import('../src/application/recoveryCoordinator.ts');
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, async () => ({ scale: 1, trusted: true }));
    await verified(env); await photo(env, 'gate-unknown.jpg'); await photo(env, 'gate-uncertain.jpg', true);
    await env.deps.db.runAsync("UPDATE job_cost_consents SET state='delivery_uncertain'");
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    await runPendingJobs(env.deps, { trigger: 'app_resume' });
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('预算预留后配置变化：确认未发送并退还预算，不留下送达不确定', async () => {
  const env = await makeEnv();
  try {
    const { createRecoveryCoordinator } = await import('../src/application/recoveryCoordinator.ts');
    let reads = -100;
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, async () => ({ scale: ++reads >= 4 ? 1.3 : 1, trusted: true }));
    await verified(env); await photo(env, 'post-reserve-font.jpg', true);
    await runPendingJobs(env.deps, { trigger: 'app_start' }); reads = 0;
    await runPendingJobs(env.deps, { trigger: 'app_resume' });
    assert.equal(env.calls.length, 0);
    assert.equal((await env.deps.db.getFirstAsync<{ remaining_requests: number }>('SELECT remaining_requests FROM job_cost_consents'))?.remaining_requests, 3);
    assert.equal((await env.deps.db.getFirstAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts'))?.outcome, 'not_sent');
  } finally { env.cleanup(); }
});
