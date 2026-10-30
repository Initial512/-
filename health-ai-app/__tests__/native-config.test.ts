import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeConfigReader } from '../src/infrastructure/config/nativeConfig.ts';
import { createRecoveryCoordinator } from '../src/application/recoveryCoordinator.ts';
import { makeEnv } from './helpers/nodeAdapters.ts';

function nativeFixture() {
  const value = { version: 1, processId: 'process-a', activitySequence: 1, lifecycleSequence: 2, resumeSequence: 1,
    configurationSequence: 1, state: 'resumed', fontScale: 1, valid: true, capturedAtElapsedMs: 10 };
  let failed = false;
  const module = { getSnapshot: async (requestId: string) => { if (failed) throw new Error('native read failure'); return { ...value, requestId }; } };
  return { value, module, fail: () => { failed = true; } };
}

test('原生适配器：模块缺失、无 Activity、异常、非前台、无效序号均拒绝', async () => {
  assert.equal(await createNativeConfigReader(null)(), null);
  const f = nativeFixture();
  for (const overrides of [{ valid: false }, { state: 'paused' }, { resumeSequence: 0 }, { fontScale: NaN }, { processId: '' }]) {
    const read = createNativeConfigReader({ getSnapshot: async (requestId) => ({ ...f.value, ...overrides, requestId }) });
    assert.equal(await read(), null);
  }
  f.fail(); assert.equal(await createNativeConfigReader(f.module)(), null);
});

test('原生适配器：旧请求快照、倒退序号、同 runtime 进程不匹配拒绝', async () => {
  const f = nativeFixture();
  let cached: unknown;
  const read = createNativeConfigReader({ getSnapshot: async (requestId) => { cached ??= { ...f.value, requestId }; return cached; } });
  assert.ok(await read()); assert.equal(await read(), null);
  const live = createNativeConfigReader(f.module); assert.ok(await live());
  f.value.lifecycleSequence = 1; assert.equal(await live(), null);
  f.value.lifecycleSequence = 2; f.value.processId = 'process-b'; assert.equal(await live(), null);
});

test('原生令牌：同字体正常恢复、Activity 重建不销毁 JS、配置后许可立即失效', async () => {
  const env = await makeEnv();
  try {
    const f = nativeFixture(); const c = createRecoveryCoordinator(env.deps.db, createNativeConfigReader(f.module));
    assert.equal(await c.permit('app_start'), null);
    f.value.resumeSequence++; f.value.lifecycleSequence += 2;
    const permit = await c.permit('app_resume'); assert.ok(permit); assert.equal(await permit.check(), true);
    f.value.activitySequence++; f.value.resumeSequence++; f.value.lifecycleSequence += 3;
    assert.equal(await permit.check(), false);
    const rebuilt = await c.permit('app_resume'); assert.ok(rebuilt);
    f.value.configurationSequence++; // 即使字体未变，原生配置版本变化也使旧许可失效
    assert.equal(await rebuilt.check(), false);
  } finally { env.cleanup(); }
});

test('原生字体 1→1.3→2、网络并发、JS runtime 重建，后续正常恢复可放行', async () => {
  const env = await makeEnv();
  try {
    const f = nativeFixture(); let c = createRecoveryCoordinator(env.deps.db, createNativeConfigReader(f.module));
    await c.permit('app_start');
    for (const scale of [1.3, 2]) {
      f.value.fontScale = scale; f.value.configurationSequence++; f.value.resumeSequence++; f.value.lifecycleSequence += 2;
      c = createRecoveryCoordinator(env.deps.db, createNativeConfigReader(f.module));
      const [resume, network] = await Promise.all([c.permit('app_resume'), c.permit('network_restored')]);
      assert.equal(resume, null); assert.equal(network, null);
      assert.equal(await c.permit('due_check'), null);
      assert.equal(await c.permit('app_resume'), null, '同一个恢复序号不能反复解锁');
    }
    f.value.resumeSequence++; f.value.lifecycleSequence += 2;
    assert.ok(await c.permit('network_restored') === null, '新恢复的网络事件不能先清除阻止标记');
    assert.ok(await c.permit('app_resume'));
  } finally { env.cleanup(); }
});

test('整个原生进程重启：持久基线不授予首事件许可，下一次正常恢复再确认', async () => {
  const env = await makeEnv();
  try {
    const f = nativeFixture(); let c = createRecoveryCoordinator(env.deps.db, createNativeConfigReader(f.module));
    await c.permit('app_start'); f.value.resumeSequence++; f.value.lifecycleSequence += 2;
    const permit = await c.permit('app_resume'); assert.ok(permit);
    f.value.processId = 'process-b'; f.value.resumeSequence = 1; f.value.lifecycleSequence = 2;
    assert.equal(await permit.check(), false);
    c = createRecoveryCoordinator(env.deps.db, createNativeConfigReader(f.module));
    assert.equal(await c.permit('app_start'), null);
    assert.equal(await c.permit('network_restored'), null);
    f.value.resumeSequence++; f.value.lifecycleSequence += 2;
    assert.ok(await c.permit('app_resume'));
  } finally { env.cleanup(); }
});

test('原生快照读取失败或退后台使已发放许可无效', async () => {
  const env = await makeEnv();
  try {
    const f = nativeFixture(); const c = createRecoveryCoordinator(env.deps.db, createNativeConfigReader(f.module));
    await c.permit('app_start'); f.value.resumeSequence++; f.value.lifecycleSequence += 2;
    const permit = await c.permit('app_resume'); assert.ok(permit);
    f.value.state = 'paused'; assert.equal(await permit.check(), false);
    f.fail(); assert.equal(await c.permit('network_restored'), null); assert.equal(await permit.check(), false);
  } finally { env.cleanup(); }
});
