import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { createMealAppend } from '../src/application/mealAppend.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { authorizeJobs, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { pendingAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { TEST_KEY, makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let env: TestEnv;
let input: { sourceUri: string; captureSource: 'camera'; width: number; height: number };

beforeEach(async () => {
  env = await makeEnv();
  input = { sourceUri: await writeFakePhoto(env.srcDir, 'append-case.jpg'), captureSource: 'camera', width: 10, height: 10 };
});
afterEach(() => {
  env.cleanup();
  jest.restoreAllMocks();
});

const useCase = () => createMealAppend({ db: env.deps.db, now: env.deps.now, newId: env.deps.newId, verifiedKeyInstance: () => env.deps.keys.verifiedInstance() });

async function verifiedInstance() {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return (await env.deps.keys.verifiedInstance())!;
}

/** 建一餐并完成首次识别；返回 mealId 与已完成任务的 jobId。 */
async function completedMeal(clientOpId = 'base') {
  const instance = await verifiedInstance();
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId, recognizeWithConsent: true });
  await runPendingJobs(env.deps);
  const row = await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=? ORDER BY created_at,id LIMIT 1', [mealId]);
  return { mealId, jobId: row!.id, instance };
}

/** 追加一张照片并完成识别，留下待确认的 append_review。 */
async function pendingAppendJob(mealId: string, instance: string, clientOpId = 'append') {
  const appended = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId });
  await authorizeJobs(env.deps.db, [appended.jobId], instance, env.clock.t, 'manual');
  await runPendingJobs(env.deps);
  return appended.jobId;
}

const revisionOf = async (mealId: string) => (await env.deps.db.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=?', [mealId]))!.revision;
const consentOf = async (jobId: string) => env.deps.db.getFirstAsync<{ state: string; remaining_requests: number }>('SELECT state,remaining_requests FROM job_cost_consents WHERE job_id=?', [jobId]);

test('resolvePendingAppend 正常采纳：合并候选食物、推进一次 revision、清除待确认', async () => {
  const { mealId, instance } = await completedMeal();
  const jobId = await pendingAppendJob(mealId, instance);
  expect((await pendingAppend(env.deps.db, mealId))?.jobId).toBe(jobId);
  const before = await revisionOf(mealId);

  await useCase().resolvePendingAppend({ mealId, jobId, indices: [0] });

  expect(await pendingAppend(env.deps.db, mealId)).toBeNull();
  expect(await revisionOf(mealId)).toBe(before + 1);
  const foods = await env.deps.db.getAllAsync<{ n: number }>('SELECT count(*) n FROM food_items WHERE meal_id=? AND meal_revision=? AND status=\'active\'', [mealId, before + 1]);
  expect(foods[0]!.n).toBeGreaterThan(0);
});

test('resolvePendingAppend 没有待确认 review 时拒绝', async () => {
  const { mealId, instance } = await completedMeal();
  const jobId = await pendingAppendJob(mealId, instance);
  await useCase().resolvePendingAppend({ mealId, jobId, indices: [0] });
  await expect(useCase().resolvePendingAppend({ mealId, jobId, indices: [0] })).rejects.toThrow('待确认结果已变化，请刷新');
});

test('resolvePendingAppend 餐食 revision 变化时拒绝且不写入', async () => {
  const { mealId, instance } = await completedMeal();
  const jobId = await pendingAppendJob(mealId, instance);
  await env.deps.db.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [mealId]);
  const bumped = await revisionOf(mealId);

  await expect(useCase().resolvePendingAppend({ mealId, jobId, indices: [0] })).rejects.toThrow('餐食已变化，请放弃本次结果后重试');
  expect(await revisionOf(mealId)).toBe(bumped);
  expect((await pendingAppend(env.deps.db, mealId))?.jobId).toBe(jobId);
});

test('resolvePendingAppend 选择无效时整笔拒绝，任务仍保持待确认', async () => {
  const { mealId, instance } = await completedMeal();
  const jobId = await pendingAppendJob(mealId, instance);
  const before = await revisionOf(mealId);

  await expect(useCase().resolvePendingAppend({ mealId, jobId, indices: [99] })).rejects.toThrow('食物选择无效');
  expect(await revisionOf(mealId)).toBe(before);
  expect((await pendingAppend(env.deps.db, mealId))?.jobId).toBe(jobId);
});

test('authorizeRetryJob 有有效实例时授权本次任务并入队', async () => {
  const instance = await verifiedInstance();
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'retry-ok' });
  const jobId = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!.id;

  expect(await useCase().authorizeRetryJob({ jobId })).toBe(1);
  expect((await consentOf(jobId))?.state).toBe('granted');
  expect((await consentOf(jobId))?.remaining_requests).toBe(3);
  const row = await env.deps.db.getFirstAsync<{ state: string; attempts: number }>('SELECT state,attempts FROM ai_jobs WHERE id=?', [jobId]);
  expect(row).toEqual({ state: 'queued', attempts: 0 });
  expect(await env.deps.keys.verifiedInstance()).toBe(instance);
});

test('authorizeRetryJob 没有 Key 实例时抛原有错误', async () => {
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'retry-no-key' });
  const jobId = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!.id;
  await expect(useCase().authorizeRetryJob({ jobId })).rejects.toThrow('请先重新测试 Key');
});

test('确认等待 Key 期间切换餐食不会授权旧任务', async () => {
  const instance = await verifiedInstance();
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'retry-stale' });
  const jobId = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!.id;
  let release!: (value: string) => void;
  let started!: () => void;
  const entered = new Promise<void>(resolve => { started = resolve; });
  const key = new Promise<string>(resolve => { release = resolve; });
  const editing = createMealAppend({ db: env.deps.db, now: env.deps.now, newId: env.deps.newId,
    verifiedKeyInstance: () => { started(); return key; } });
  let current = true;
  const result = editing.authorizeRetryJob({ jobId, assertCurrent: () => { if (!current) throw new Error('餐食已切换'); } });
  await entered;
  current = false;
  release(instance);
  await expect(result).rejects.toThrow('餐食已切换');
  expect(await consentOf(jobId)).toBeNull();
  expect(env.calls).toHaveLength(0);
});

test('Key 暂停时授权照常完成，但队列不领取发送', async () => {
  await verifiedInstance();
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'retry-paused' });
  const jobId = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!.id;
  await setKeyPauseReason(env.deps.db, 'auth');

  expect(await useCase().authorizeRetryJob({ jobId })).toBe(1);
  expect((await consentOf(jobId))?.state).toBe('granted');
  const run = await runPendingJobs(env.deps);
  expect(run.stopReason).toBe('key_paused');
  expect(env.calls.length).toBe(0);
  expect((await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [jobId]))?.state).toBe('queued');
});

test('重复授权不产生重复请求，预算按原规则重置', async () => {
  await verifiedInstance();
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'retry-twice' });
  const jobId = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!.id;

  expect(await useCase().authorizeRetryJob({ jobId })).toBe(1);
  expect(await useCase().authorizeRetryJob({ jobId })).toBe(1);
  expect((await consentOf(jobId))?.remaining_requests).toBe(3);

  await runPendingJobs(env.deps);
  expect(env.calls.length).toBe(1);
  expect((await consentOf(jobId))?.remaining_requests).toBe(2);
});

test('再次授权把剩余预算重置为 3', async () => {
  await verifiedInstance();
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'retry-budget' });
  const jobId = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!.id;

  await useCase().authorizeRetryJob({ jobId });
  await env.deps.db.runAsync('UPDATE job_cost_consents SET remaining_requests=1 WHERE job_id=?', [jobId]);
  expect((await consentOf(jobId))?.remaining_requests).toBe(1);

  await useCase().authorizeRetryJob({ jobId });
  expect((await consentOf(jobId))?.remaining_requests).toBe(3);
});

// —— authorizeAppendJob（手动追加授权）——

async function queuedAppendFor(mealId: string, clientOpId = 'manual-append') {
  return (await appendMealPhoto(env.deps, { ...input, mealId, clientOpId })).jobId;
}

const jobRowOf = (jobId: string) => env.deps.db.getFirstAsync<{ state: string; result_json: string | null }>(
  'SELECT state,result_json FROM ai_jobs WHERE id=?', [jobId]);
const consentCountOf = async (jobId: string) => (await env.deps.db.getAllAsync<{ job_id: string }>(
  'SELECT job_id FROM job_cost_consents WHERE job_id=?', [jobId]).then((rows) => rows.length));
const taskDescriptionOf = async (jobId: string) => {
  const raw = (await jobRowOf(jobId))?.result_json;
  return raw ? JSON.parse(raw).task_description ?? null : null;
};

const assertPass = () => undefined;

test('authorizeAppendJob 正常流程：写入说明并授权，job 回到 queued', async () => {
  const { mealId } = await completedMeal();
  await verifiedInstance();
  const jobId = await queuedAppendFor(mealId);
  let asserts = 0;

  expect(await useCase().authorizeAppendJob({ mealId, jobId, description: '少油', assertCurrent: () => { asserts += 1; } })).toBe(1);

  expect(asserts).toBe(2);
  expect(await taskDescriptionOf(jobId)).toBe('少油');
  expect((await consentOf(jobId))?.state).toBe('granted');
  expect((await jobRowOf(jobId))?.state).toBe('queued');
});

test('第一次 assertCurrent 失败：不写说明、不授权', async () => {
  const { mealId } = await completedMeal();
  await verifiedInstance();
  const jobId = await queuedAppendFor(mealId);
  let asserts = 0;

  await expect(useCase().authorizeAppendJob({ mealId, jobId, description: '少油',
    assertCurrent: () => { asserts += 1; throw new Error('餐食已切换，请回到对应餐食重新确认。'); } }))
    .rejects.toThrow('餐食已切换，请回到对应餐食重新确认。');

  expect(asserts).toBe(1);
  expect(await taskDescriptionOf(jobId)).toBeNull();
  expect(await consentCountOf(jobId)).toBe(0);
});

test('任务不属于当前餐食：拒绝且不授权', async () => {
  const { mealId } = await completedMeal();
  await verifiedInstance();
  const jobId = await queuedAppendFor(mealId);

  await expect(useCase().authorizeAppendJob({ mealId: 'other-meal', jobId, description: '少油', assertCurrent: assertPass }))
    .rejects.toThrow('任务不属于当前餐食，未授权。');
  expect(await taskDescriptionOf(jobId)).toBeNull();
  expect(await consentCountOf(jobId)).toBe(0);
});

test('Key 未验证：明确拒绝且不写说明', async () => {
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'append-no-key' });
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [mealId]);
  const jobId = await queuedAppendFor(mealId);

  await expect(useCase().authorizeAppendJob({ mealId, jobId, description: '少油', assertCurrent: assertPass }))
    .rejects.toThrow('请先重新测试或恢复 AI Key，照片已保存但未授权');
  expect(await taskDescriptionOf(jobId)).toBeNull();
  expect(await consentCountOf(jobId)).toBe(0);
});

test('Key 暂停：保持原行为，不写说明、不授权', async () => {
  const { mealId } = await completedMeal();
  await verifiedInstance();
  await setKeyPauseReason(env.deps.db, 'auth');
  const jobId = await queuedAppendFor(mealId);

  await expect(useCase().authorizeAppendJob({ mealId, jobId, description: '少油', assertCurrent: assertPass }))
    .rejects.toThrow('请先重新测试或恢复 AI Key，照片已保存但未授权');
  expect(await taskDescriptionOf(jobId)).toBeNull();
  expect(await consentCountOf(jobId)).toBe(0);
});

test('第二次 assertCurrent 失败：说明保留、不授权，重新确认后可恢复', async () => {
  const { mealId } = await completedMeal();
  await verifiedInstance();
  const jobId = await queuedAppendFor(mealId);
  let asserts = 0;

  await expect(useCase().authorizeAppendJob({ mealId, jobId, description: '少油',
    assertCurrent: () => { asserts += 1; if (asserts === 2) throw new Error('餐食已切换，请回到对应餐食重新确认。'); } }))
    .rejects.toThrow('餐食已切换，请回到对应餐食重新确认。');

  expect(asserts).toBe(2);
  expect(await taskDescriptionOf(jobId)).toBe('少油');
  expect(await consentCountOf(jobId)).toBe(0);
  expect((await jobRowOf(jobId))?.state).toBe('queued');

  expect(await useCase().authorizeAppendJob({ mealId, jobId, description: '少油', assertCurrent: assertPass })).toBe(1);
  expect((await consentOf(jobId))?.state).toBe('granted');
});

test('说明写入事务失败：不执行授权', async () => {
  const { mealId } = await completedMeal();
  await verifiedInstance();
  const jobId = await queuedAppendFor(mealId);
  let transactions = 0;
  const failingDb = { ...env.deps.db, transaction: async (task: Parameters<typeof env.deps.db.transaction>[0]) => {
    transactions += 1;
    if (transactions === 1) throw new Error('transaction A failed');
    return env.deps.db.transaction(task);
  } };

  const failingUseCase = createMealAppend({ db: failingDb, now: env.deps.now, newId: env.deps.newId, verifiedKeyInstance: () => env.deps.keys.verifiedInstance() });
  await expect(failingUseCase.authorizeAppendJob({ mealId, jobId, description: '少油', assertCurrent: assertPass }))
    .rejects.toThrow('transaction A failed');
  expect(await consentCountOf(jobId)).toBe(0);
});

test('授权事务失败：保留已写入的说明，不产生授权', async () => {
  const { mealId } = await completedMeal();
  await verifiedInstance();
  const jobId = await queuedAppendFor(mealId);
  let transactions = 0;
  const failingDb = { ...env.deps.db, transaction: async (task: Parameters<typeof env.deps.db.transaction>[0]) => {
    transactions += 1;
    if (transactions === 2) throw new Error('transaction B failed');
    return env.deps.db.transaction(task);
  } };

  const failingUseCase = createMealAppend({ db: failingDb, now: env.deps.now, newId: env.deps.newId, verifiedKeyInstance: () => env.deps.keys.verifiedInstance() });
  await expect(failingUseCase.authorizeAppendJob({ mealId, jobId, description: '少油', assertCurrent: assertPass }))
    .rejects.toThrow('transaction B failed');
  expect(transactions).toBe(2);
  expect(await taskDescriptionOf(jobId)).toBe('少油');
  expect(await consentCountOf(jobId)).toBe(0);
  expect((await jobRowOf(jobId))?.state).toBe('queued');
});

// —— queueCorrection（餐食纠正）——

const jobsOf = (mealId: string) => env.deps.db.getAllAsync<{ id: string; state: string; idempotency_key: string }>(
  'SELECT id,state,idempotency_key FROM ai_jobs WHERE meal_id=?', [mealId]);
const userDescriptionOf = async (mealId: string) => (await env.deps.db.getFirstAsync<{ user_description: string | null }>(
  'SELECT user_description FROM meals WHERE id=?', [mealId]))?.user_description;

test('queueCorrection 单图：写入整餐说明并在同一事务内入队+授权', async () => {
  const { mealId } = await completedMeal();
  const before = await jobsOf(mealId);

  await useCase().queueCorrection({ mealId, description: '多了米饭' });

  const added = (await jobsOf(mealId)).filter((job) => !before.some((old) => old.id === job.id));
  expect(added).toHaveLength(1);
  expect(added[0]!.state).toBe('queued');
  expect((await consentOf(added[0]!.id))?.state).toBe('granted');
  expect((await consentOf(added[0]!.id))?.remaining_requests).toBe(3);
  expect(await userDescriptionOf(mealId)).toBe('多了米饭');
});

test('queueCorrection 多图未选照片：拒绝且不创建任务', async () => {
  const { mealId } = await completedMeal();
  const appended = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'multi-photo' });
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE id=?", [appended.jobId]);
  const before = await jobsOf(mealId);

  await expect(useCase().queueCorrection({ mealId, description: '多了米饭' })).rejects.toThrow('请选择要补充说明的照片');
  expect((await jobsOf(mealId)).filter((job) => !before.some((old) => old.id === job.id))).toHaveLength(0);
  expect(await consentCountOf(appended.jobId)).toBe(0);
});

test('queueCorrection 无 Key 实例：抛原有提示且不创建任务', async () => {
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'correction-no-key' });
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [mealId]);
  const before = await jobsOf(mealId);

  await expect(useCase().queueCorrection({ mealId, description: '多了米饭' })).rejects.toThrow('请先在「我的」配置并验证 AI Key');
  expect((await jobsOf(mealId)).filter((job) => !before.some((old) => old.id === job.id))).toHaveLength(0);
});

test('queueCorrection Key 暂停：照常入队并授权，但队列不发送', async () => {
  const { mealId } = await completedMeal();
  await setKeyPauseReason(env.deps.db, 'auth');
  const before = await jobsOf(mealId);

  await useCase().queueCorrection({ mealId, description: '多了米饭' });
  const added = (await jobsOf(mealId)).filter((job) => !before.some((old) => old.id === job.id));
  expect(added).toHaveLength(1);
  expect((await consentOf(added[0]!.id))?.state).toBe('granted');

  const callsBefore = env.calls.length;
  const run = await runPendingJobs(env.deps);
  expect(run.stopReason).toBe('key_paused');
  expect(env.calls.length).toBe(callsBefore);
});

test('queueCorrection 记录已删除：拒绝且不写库', async () => {
  const { mealId } = await completedMeal();
  await env.deps.db.runAsync('UPDATE meals SET deleted_at=? WHERE id=?', [env.clock.t, mealId]);

  await expect(useCase().queueCorrection({ mealId, description: '多了米饭' })).rejects.toThrow('记录已删除，无法添加照片');
});

test('queueCorrection 事务失败：任务与授权都不落库', async () => {
  const { mealId } = await completedMeal();
  const before = await jobsOf(mealId);
  let transactions = 0;
  const failingDb = { ...env.deps.db, transaction: async (task: Parameters<typeof env.deps.db.transaction>[0]) => {
    transactions += 1;
    throw new Error('transaction failed');
  } };

  const failingUseCase = createMealAppend({ db: failingDb, now: env.deps.now, newId: env.deps.newId, verifiedKeyInstance: () => env.deps.keys.verifiedInstance() });
  await expect(failingUseCase.queueCorrection({ mealId, description: '多了米饭' })).rejects.toThrow('transaction failed');
  expect(transactions).toBe(1);
  expect((await jobsOf(mealId)).filter((job) => !before.some((old) => old.id === job.id))).toHaveLength(0);
  expect(await userDescriptionOf(mealId)).toBeNull();
});

// —— tryAuthorizeAppendedJob（自动追加授权）——

test('tryAuthorizeAppendedJob 有效 Key：授权成功并返回 true', async () => {
  const { mealId } = await completedMeal();
  const jobId = await queuedAppendFor(mealId);

  expect(await useCase().tryAuthorizeAppendedJob({ jobId })).toBe(true);
  expect((await consentOf(jobId))?.state).toBe('granted');
  expect((await consentOf(jobId))?.remaining_requests).toBe(3);
  expect((await jobRowOf(jobId))?.state).toBe('queued');
});

test('tryAuthorizeAppendedJob 无 Key：返回 false 且不授权', async () => {
  const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'auto-no-key' });
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [mealId]);
  const jobId = await queuedAppendFor(mealId);

  expect(await useCase().tryAuthorizeAppendedJob({ jobId })).toBe(false);
  expect(await consentCountOf(jobId)).toBe(0);
});

test('tryAuthorizeAppendedJob Key 暂停：返回 false 且不授权', async () => {
  const { mealId } = await completedMeal();
  await setKeyPauseReason(env.deps.db, 'auth');
  const jobId = await queuedAppendFor(mealId);

  expect(await useCase().tryAuthorizeAppendedJob({ jobId })).toBe(false);
  expect(await consentCountOf(jobId)).toBe(0);
});

test('tryAuthorizeAppendedJob 任务不存在或已删除：捕获异常并返回 false', async () => {
  const { mealId } = await completedMeal();

  expect(await useCase().tryAuthorizeAppendedJob({ jobId: 'missing-job' })).toBe(false);

  const jobId = await queuedAppendFor(mealId);
  await deleteMeal(env.deps, mealId);
  expect(await useCase().tryAuthorizeAppendedJob({ jobId })).toBe(false);
  expect(await consentCountOf(jobId)).toBe(0);
});

test('tryAuthorizeAppendedJob 换 Key 后旧授权不能让任务被领取', async () => {
  const { mealId } = await completedMeal();
  const jobId = await queuedAppendFor(mealId);
  expect(await useCase().tryAuthorizeAppendedJob({ jobId })).toBe(true);

  const callsBefore = env.calls.length;
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  await runPendingJobs(env.deps);
  expect(env.calls.length).toBe(callsBefore);
});

test('tryAuthorizeAppendedJob 重复调用：不产生重复请求，预算按原规则重置', async () => {
  const { mealId } = await completedMeal();
  const jobId = await queuedAppendFor(mealId);

  expect(await useCase().tryAuthorizeAppendedJob({ jobId })).toBe(true);
  expect(await useCase().tryAuthorizeAppendedJob({ jobId })).toBe(true);
  expect((await consentOf(jobId))?.remaining_requests).toBe(3);

  const callsBefore = env.calls.length;
  await runPendingJobs(env.deps);
  expect(env.calls.length).toBe(callsBefore + 1);
  expect((await consentOf(jobId))?.remaining_requests).toBe(2);
});



