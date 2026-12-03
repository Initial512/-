/**
 * 第二轮复核：从真实 UI 入口走到真实 application / jobRunner / SQLite 的集成链路。
 * 只 mock 原生模块、相机屏和 DeepSeek fetch；MealResultScreen、MealRoute、useJobQueue、jobRunner、仓储都是真实的。
 */
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { appendFileSync, readFileSync } from 'node:fs';
import { createAccountHttp } from '../../src/application/accounts/api.ts';
import { DatabaseSync } from 'node:sqlite';
import { AppState, BackHandler, type AppStateStatus } from 'react-native';
import App from '../../App.tsx';
import { AccountContext } from '../../src/application/accounts/context.tsx';
import { recoverOnStartup } from '../../src/application/keyAndMaintenance.ts';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { loadDashboard } from '../../src/infrastructure/persistence/dashboardRepository.ts';
import * as mealRepository from '../../src/infrastructure/persistence/mealRepository.ts';
import { applyRemoteRecord } from '../../src/infrastructure/persistence/cloudSyncRepository.ts';
import { createDatabaseScope } from '../../src/infrastructure/persistence/sqlDatabase.ts';
import { DatasetLease, guardDatabaseWithLease } from '../../src/application/accounts/datasets.ts';
import { createVisionGateway } from '../../src/application/accounts/visionGateway.ts';
import { instrumentCloudSyncWrites } from '../../src/application/cloudSync.ts';
import * as recognitionTiming from '../../src/application/recognitionTiming.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { getLogEntries } from '../../src/infrastructure/logging/logger.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealCameraScreen } from '../../src/features/meals/MealCameraScreen.tsx';
import { makeEnv, okCompletion, VALID_RECOGNITION, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('../../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../../src/features/dashboard/MoonlightHome.tsx', () => ({
  MoonlightHome: jest.fn(jest.requireActual<typeof import('../../src/features/dashboard/MoonlightHome.tsx')>('../../src/features/dashboard/MoonlightHome.tsx').MoonlightHome),
}));
jest.mock('../../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));

let env: TestEnv;
let initialAppState: typeof AppState.currentState;
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const body = (i: number) => JSON.stringify(env.calls[i]?.body ?? null);

beforeEach(async () => {
  initialAppState = AppState.currentState;
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockReset();
  jest.mocked(MealCameraScreen).mockClear();
  env = await makeEnv();
  env.enableAi();
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});
afterEach(() => {
  AppState.currentState = initialAppState;
  env.cleanup();
});

/** 经真实 UI（记录一餐 → 相册）保存并识别第一餐，然后点「完成记录」回到首页。 */
async function recordFirstMeal(name = '米饭') {
  await env.deps.db.runAsync("INSERT OR IGNORE INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
  const uri = await writeFakePhoto(env.srcDir, 'ui-first.jpg');
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri, width: 10, height: 10 }] });
  await render(<App />);
  await waitFor(() => expect(home().state.kind).toBe('ready'));
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(async () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onLibrary());
  await screen.findAllByText(name);
  const cameraStages = jest.mocked(MealCameraScreen).mock.calls.map(([props]) => props.stage);
  expect(cameraStages).not.toContain('review');
  await fireEvent.press(await screen.findByRole('button', { name: '完成记录' }));
  const mealIds = () => { const state = home().state; return state.kind === 'ready' ? state.data.meals.map(m => m.id) : []; };
  await waitFor(() => expect(mealIds()).toHaveLength(1));
  const id = mealIds()[0]!;
  return id;
}

async function correctThroughUi(id: string, text: string) {
  await act(async () => home().onOpenMeal(id));
  await fireEvent.press(await screen.findByRole('button', { name: '不对？补充说明' }));
  await fireEvent.changeText(await screen.findByLabelText('补充食物说明'), text);
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
}

test('UI 入口「不对？补充说明」：说明经 MealRoute → 真实队列 → 请求体；连续纠正不污染；无费用确认弹窗', async () => {
  const id = await recordFirstMeal();
  expect(env.calls).toHaveLength(1);

  await correctThroughUi(id, '这是一碗螺蛳粉');
  expect(screen.queryByText('确认费用并识别')).toBeNull();
  expect(screen.queryByText('重新识别这份餐食？')).toBeNull();
  await waitFor(() => expect(env.calls).toHaveLength(2));
  expect(body(1)).toContain('"user_description":"这是一碗螺蛳粉"');
  await waitFor(async () => {
    const row = await env.deps.db.getFirstAsync<{ state: string }>("SELECT state FROM ai_jobs WHERE meal_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1", [id]);
    expect(row?.state).toBe('completed');
  });
  await screen.findAllByText('米饭');

  // 返回首页后再次纠正，使用新文字
  await act(async () => { /* 让路由和刷新落定 */ });
  await waitFor(async () => {
    await act(async () => home().onOpenMeal(id));
    expect(await screen.findByRole('button', { name: '不对？补充说明' })).toBeTruthy();
  });
  await fireEvent.press(screen.getByRole('button', { name: '不对？补充说明' }));
  await fireEvent.changeText(await screen.findByLabelText('补充食物说明'), '这是一碗牛肉面');
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  await waitFor(() => expect(env.calls).toHaveLength(3));
  expect(body(2)).toContain('"user_description":"这是一碗牛肉面"');
  expect(body(2)).not.toContain('螺蛳粉');
  expect(env.calls).toHaveLength(3);
});

test('详情页不再显示食物行右侧三点编辑钮；调整摄入比例更新营养和汇总且不发新请求', async () => {
  const recognition = JSON.parse(VALID_RECOGNITION);
  recognition.food_items[0].display_name = '煎蛋';
  env.setResponder(async () => okCompletion(JSON.stringify(recognition)));
  const id = await recordFirstMeal('煎蛋');
  const original = await env.deps.db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE meal_id=?', [id]);
  await act(async () => home().onOpenMeal(id));
  await screen.findByText('煎蛋');
  expect(screen.queryByRole('button', { name: '编辑照片 1' })).toBeNull();

  await fireEvent.press(screen.getByRole('radio', { name: '照片 1 ½ 份' }));
  await screen.findByRole('radio', { name: '照片 1 ½ 份', checked: true });
  const dashboard = async () => (await loadDashboard(env.deps.db, env.clock.t, 480));
  const half = await dashboard();
  expect(half.total?.kcal).toBeCloseTo(97.5);
  expect(half.total).toEqual(half.meals[0]?.nutrition);
  expect(await env.deps.db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE meal_id=?', [id])).toEqual(original);
  expect(env.calls).toHaveLength(1);
});

test('UI 入口并发：A 在途时从首页拍/选 B，B 在 A 结束后经真实队列自动执行，各发送一次且不串写', async () => {
  const a = (await submitPhoto(env.deps, { clientOpId: 'ui-a', sourceUri: await writeFakePhoto(env.srcDir, 'ui-a.jpg'),
    captureSource: 'camera', width: 10, height: 10 })).mealId;
  let release!: () => void;
  let n = 0;
  const named = (name: string) => okCompletion(JSON.stringify({ ...JSON.parse(VALID_RECOGNITION),
    food_items: [{ ...JSON.parse(VALID_RECOGNITION).food_items[0], display_name: name }] }));
  env.setResponder(async () => {
    const mine = n++;
    if (mine === 0) await new Promise<void>(resolve => { release = resolve; });
    return named(mine === 0 ? '米饭' : '面条');
  });
  await render(<App />);
  await waitFor(() => expect(home().state.kind).toBe('ready'));

  // A：详情页「开始识别」→ 全屏识别页，请求悬挂
  await act(async () => home().onOpenMeal(a));
  await fireEvent.press(await screen.findByRole('button', { name: '开始识别' }));
  await waitFor(() => expect(env.calls).toHaveLength(1));
  expect(await screen.findByText('AI 正在识别这张照片')).toBeTruthy();
  expect(screen.queryByText('确认费用并识别')).toBeNull();

  // A 仍在途：回到首页，再选一张照片 B
  await fireEvent.press(screen.getByRole('button', { name: '返回首页' }));
  await waitFor(() => expect(screen.queryByText('AI 正在识别这张照片')).toBeNull());
  const uri = await writeFakePhoto(env.srcDir, 'ui-b.jpg', 3072);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri, width: 10, height: 10 }] });
  await fireEvent.press(await screen.findByRole('button', { name: '记录一餐' }));
  await act(async () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onLibrary());
  await waitFor(async () => expect((await env.deps.db.getAllAsync('SELECT id FROM ai_jobs')).length).toBe(2));
  expect(env.calls).toHaveLength(1);

  await act(async () => release());
  await waitFor(() => expect(env.calls).toHaveLength(2));
  await waitFor(async () => {
    const rows = await env.deps.db.getAllAsync<{ state: string }>('SELECT state FROM ai_jobs');
    expect(rows.map(r => r.state)).toEqual(['completed', 'completed']);
  });
  const foods = await env.deps.db.getAllAsync<{ meal_id: string; display_name: string }>(
    "SELECT f.meal_id,f.display_name FROM food_items f JOIN meals m ON m.id=f.meal_id WHERE f.meal_revision=m.revision AND f.status='active'");
  expect(foods).toHaveLength(2);
  expect(foods.find(f => f.meal_id === a)?.display_name).toBe('米饭');
  expect(foods.find(f => f.meal_id !== a)?.display_name).toBe('面条');
  expect(env.calls).toHaveLength(2);
});

type ManagedRequest = { method: string; operationId: string; intent?: string };

function useManagedGateway(respond: (request: ManagedRequest) => unknown | Promise<unknown>) {
  const requests: ManagedRequest[] = [];
  env.deps.visionGateway = createVisionGateway(() => 'synthetic-account', async (path, body, method, _signal, onHttpStart) => {
    const request = {
      method: method ?? 'GET',
      operationId: method === 'POST' ? (body as { operation_id: string }).operation_id : path.split('/').at(-1)!,
      intent: method === 'POST' ? (body as { intent?: string }).intent : undefined,
    };
    requests.push(request);
    if (method === 'POST') onHttpStart?.();
    return respond(request);
  });
  return requests;
}

async function selectManagedFirstMeal(name: string) {
  await env.deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
  const uri = await writeFakePhoto(env.srcDir, `${name}.jpg`);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri, width: 10, height: 10 }] });
  const app = await render(<App />);
  await screen.findByRole('button', { name: '记录一餐' });
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(async () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onLibrary());
  return app;
}

const managedSuccess = () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } });

test('托管识别在结果页记录分段耗时，保存实际 Provider 耗时且不增加发送', async () => {
  AppState.currentState = 'active';
  const before = getLogEntries().filter(entry => entry.event === 'recognition.timing' && JSON.parse(entry.detail!).phase === 'legacy_summary').length;
  const requests = useManagedGateway(request => request.method === 'POST' ? { state: 'queued' } : {
    state: 'succeeded',
    result: { content: VALID_RECOGNITION, usage: {
      provider_latency_ms: 321, completion_tokens: 140, prompt_cache_hit_tokens: 640,
    } },
  });
  await selectManagedFirstMeal('timing');
  await screen.findByRole('button', { name: '完成记录' });
  let timing: Record<string, number> = {};
  await waitFor(() => {
    const logs = getLogEntries().filter(entry => entry.event === 'recognition.timing' && JSON.parse(entry.detail!).phase === 'legacy_summary');
    expect(logs).toHaveLength(before + 1);
    timing = JSON.parse(logs.at(-1)!.detail!);
  });
  const stages = [timing.prepareStartedMs, timing.photoPreparedMs, timing.postSentMs, timing.postAcknowledgedMs,
    timing.successObservedMs, timing.persistedMs, timing.resultFrameMs];
  expect(stages.every(stage => Number.isInteger(stage) && stage! >= 0)).toBe(true);
  expect(stages).toEqual([...stages].sort((a, b) => a! - b!));
  expect(timing).toEqual(expect.objectContaining({ providerMs: 321, completionTokens: 140, promptCacheHitTokens: 640 }));
  expect((await env.deps.db.getFirstAsync<{ latency_ms: number }>('SELECT latency_ms FROM ai_jobs'))?.latency_ms).toBe(321);
  expect(requests.map(request => request.method)).toEqual(['POST', 'GET']);
  expect(requests[0]?.operationId).toBe(requests[1]?.operationId);
});

test('托管识别已成功但本地写入失败：重试只查询原任务并保存结果', async () => {
  const requests = useManagedGateway(request => request.method === 'POST' ? { state: 'queued' } : managedSuccess());
  await env.deps.db.runAsync(`CREATE TRIGGER fail_result_write BEFORE INSERT ON food_items
    BEGIN SELECT RAISE(ABORT, 'synthetic result write error'); END`);
  await selectManagedFirstMeal('managed-result-save');
  const retry = await screen.findByRole('button', { name: '重试识别' });
  const original = requests[0]!.operationId;
  expect(await env.deps.db.getFirstAsync('SELECT state,last_error_class FROM ai_jobs WHERE id=?', [original]))
    .toEqual({ state: 'failed_final', last_error_class: 'result_save' });
  await env.deps.db.runAsync('DROP TRIGGER fail_result_write');
  await fireEvent.press(retry);
  await screen.findByRole('header', { name: '识别结果' });
  expect(await screen.findByLabelText('约 195')).toBeTruthy();
  expect(requests.map(({ method, operationId }) => [method, operationId])).toEqual([
    ['POST', original], ['GET', original], ['GET', original],
  ]);
  expect(await env.deps.db.getAllAsync('SELECT id,state FROM ai_jobs')).toEqual([{ id: original, state: 'completed' }]);
  expect(await env.deps.db.getAllAsync('SELECT job_id FROM job_cost_consents')).toEqual([{ job_id: original }]);
  expect(await env.deps.db.getAllAsync('SELECT job_id,outcome FROM job_request_attempts'))
    .toEqual([{ job_id: original, outcome: 'succeeded' }]);
});

test('首识别结果页追加失败：返回后可重开同一张追加照片的失败状态并重试', async () => {
  const requests = useManagedGateway(request => {
    if (request.method === 'POST') return { state: 'queued' };
    return request.operationId === requests[2]?.operationId ? { state: 'failed' } : managedSuccess();
  });
  await selectManagedFirstMeal('initial-before-append-retry');
  await screen.findByRole('header', { name: '识别结果' });
  const uri = await writeFakePhoto(env.srcDir, 'appended-with-terminal-failure.jpg');
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri, width: 10, height: 10 }] });
  await fireEvent.press(await screen.findByRole('button', { name: '添加照片' }));
  await fireEvent.press(await screen.findByRole('button', { name: '从相册选择' }));
  await screen.findByRole('button', { name: '重试识别' });
  const failed = requests[2]!.operationId;
  expect(await env.deps.db.getFirstAsync('SELECT state,last_error_message FROM ai_jobs WHERE id=?', [failed]))
    .toEqual({ state: 'failed_final', last_error_message: '服务器识别失败' });
  const photoUri = screen.getByLabelText('餐食照片').props.source.uri;
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await screen.findByRole('header', { name: '识别结果' });
  await fireEvent.press(await screen.findByRole('button', { name: /查看新增照片/ }));
  expect((await screen.findByLabelText('餐食照片')).props.source.uri).toBe(photoUri);
  await fireEvent.press(await screen.findByRole('button', { name: '重试识别' }));
  await screen.findByRole('header', { name: '识别结果' });
  expect(requests.map(request => request.method)).toEqual(['POST', 'GET', 'POST', 'GET', 'POST', 'GET']);
  expect(requests[4]!.operationId).not.toBe(failed);
  expect(screen.queryByRole('button', { name: /查看新增照片/ })).toBeNull();
});

test('多图纠正等待期间餐食版本变化：丢弃过期结果并返回已保存结果', async () => {
  let startLookup!: () => void;
  let releaseLookup!: () => void;
  const lookupStarted = new Promise<void>(resolve => { startLookup = resolve; });
  const lookupGate = new Promise<void>(resolve => { releaseLookup = resolve; });
  const requests = useManagedGateway(async request => {
    if (request.method === 'POST') return { state: 'queued' };
    if (request.operationId === requests[4]?.operationId) {
      startLookup();
      await lookupGate;
    }
    return managedSuccess();
  });
  await selectManagedFirstMeal('initial-before-stale-correction');
  await screen.findByRole('header', { name: '识别结果' });
  const uri = await writeFakePhoto(env.srcDir, 'second-before-correction.jpg');
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri, width: 10, height: 10 }] });
  await fireEvent.press(await screen.findByRole('button', { name: '添加照片' }));
  await fireEvent.press(await screen.findByRole('button', { name: '从相册选择' }));
  await screen.findByRole('button', { name: '切换到第 2 张照片' });
  await fireEvent.press(await screen.findByRole('button', { name: '不对？补充说明' }));
  await fireEvent.changeText(await screen.findByLabelText('补充食物说明'), '这是糙米饭');
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  await lookupStarted;

  const correction = requests[4]!.operationId;
  const job = (await env.deps.db.getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [correction]))!;
  await env.deps.db.transaction(async tx => {
    await tx.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [job.meal_id]);
    await tx.runAsync("UPDATE food_items SET meal_revision=meal_revision+1 WHERE meal_id=? AND status='active'", [job.meal_id]);
  });
  await act(async () => releaseLookup());
  await screen.findByRole('header', { name: '识别结果' });
  expect(await screen.findByRole('button', { name: '不对？补充说明' })).toBeEnabled();
  expect(await env.deps.db.getFirstAsync('SELECT state FROM ai_jobs WHERE id=?', [correction])).toEqual({ state: 'cancelled' });
  expect(requests.filter(request => request.operationId === correction).map(request => request.method)).toEqual(['POST', 'GET']);
});

test('vc66 首识别固定原 jobId：占位任务插入和删除后仍显示原照片与完整结果', async () => {
  let releasePost!: () => void;
  let postStarted!: () => void;
  const started = new Promise<void>(resolve => { postStarted = resolve; });
  const postGate = new Promise<void>(resolve => { releasePost = resolve; });
  const requests = useManagedGateway(async request => {
    if (request.method === 'POST') { postStarted(); await postGate; return { state: 'queued' }; }
    return managedSuccess();
  });
  let remoteChanges = () => {};
  env.deps.sync = {
    start: () => undefined,
    pause: () => undefined,
    subscribeToRemoteChanges: (listener: () => void) => { remoteChanges = listener; return () => undefined; },
  } as unknown as NonNullable<typeof env.deps.sync>;

  await selectManagedFirstMeal('managed-placeholder');
  await started;
  const original = await createDatabaseScope(env.deps.db).getFirstAsync<{ id: string; meal_id: string; photo_id: string; relative_path: string; created_at: number; updated_at: number }>(
    'SELECT j.id,j.meal_id,j.photo_id,j.created_at,j.updated_at,p.relative_path FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id');
  expect(original).toBeDefined();
  const placeholderId = `cloud-sync-${original!.meal_id}`;
  await env.deps.db.transaction(async tx => {
    const meal = await tx.getFirstAsync<Record<string, unknown>>('SELECT * FROM meals WHERE id=?', [original!.meal_id]);
    const photo = await tx.getFirstAsync('SELECT * FROM meal_photos WHERE id=?', [original!.photo_id]);
    await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: original!.meal_id, revision: 1, deleted: false,
      payload: { schema_version: 1, meal: { ...meal, status: 'local_saved', updated_at: env.clock.t + 1000 }, photos: [photo], sources: [], foods: [] } }, env.clock.t, true);
  });
  await act(async () => { remoteChanges(); });
  await waitFor(() => expect(screen.getByText('AI 正在识别这张照片')).toBeTruthy());
  expect(screen.getByLabelText('餐食照片').props.source.uri).toBe(env.deps.files.toUri(original!.relative_path));
  const placeholder = await env.deps.db.getFirstAsync('SELECT id FROM ai_jobs WHERE id=?', [placeholderId]);

  await env.deps.db.transaction(async tx => {
    const meal = await tx.getFirstAsync<Record<string, unknown>>('SELECT * FROM meals WHERE id=?', [original!.meal_id]);
    const photo = await tx.getFirstAsync('SELECT * FROM meal_photos WHERE id=?', [original!.photo_id]);
    await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: original!.meal_id, revision: 2, deleted: false,
      payload: { schema_version: 1, meal: { ...meal, status: 'completed', revision: 2 }, photos: [photo], sources: [original],
        foods: [{ id: `${original!.id}:0`, meal_id: original!.meal_id, meal_revision: 2, display_name: '米饭', status: 'active',
          kcal_est: 195, kcal_low: 145, kcal_high: 260, protein_g: 4, fat_g: 0.4, carbs_g: 42, source_kind: 'ai_fallback',
          source_ref: 'mock-vision', source_version: 'food-portion-v8', updated_at: env.clock.t, candidate_index: 0,
          source_photo_id: original!.photo_id, source_job_id: original!.id }] } }, env.clock.t, true);
  });
  await act(async () => { remoteChanges(); });
  expect(screen.getByLabelText('餐食照片').props.source.uri).toBe(env.deps.files.toUri(original!.relative_path));

  await act(async () => releasePost());
  await waitFor(async () => {
    expect((await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [original!.id]))?.state).toBe('completed');
  });
  expect(await screen.findByRole('header', { name: '识别结果' })).toBeTruthy();
  expect(placeholder).toBeNull();
  expect(await env.deps.db.getAllAsync('SELECT id,meal_revision FROM food_items WHERE meal_id=?', [original!.meal_id]))
    .toEqual([{ id: `${original!.id}:0`, meal_revision: 2 }]);

  await env.deps.db.runAsync('DELETE FROM ai_jobs WHERE id=?', [placeholderId]);
  await act(async () => { remoteChanges(); });
  expect(await screen.findByRole('header', { name: '识别结果' })).toBeTruthy();
  expect(screen.getByLabelText('本机餐食照片').props.source.uri).toContain(original!.photo_id);
  expect(screen.getByText('查看大图')).toBeTruthy();
  expect(screen.getByText('估算热量')).toBeTruthy();
  expect(screen.getByRole('header', { name: '食物列表' })).toBeTruthy();
  expect(screen.getAllByText(/AI 估算，实际摄入/)).toHaveLength(1);
  expect(screen.getByLabelText('约 195')).toBeTruthy();
  expect(screen.getByText('蛋白质')).toBeTruthy();
  expect(screen.getByText(/4\.0/)).toBeTruthy();
  expect(screen.getByText('脂肪')).toBeTruthy();
  expect(screen.getByText(/0\.4/)).toBeTruthy();
  expect(screen.getByText('碳水')).toBeTruthy();
  expect(screen.getByText(/42\.0/)).toBeTruthy();
  expect(screen.getAllByText('米饭').length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await screen.findByRole('button', { name: '记录一餐' });
  await act(async () => home().onOpenMeal(original!.meal_id));
  expect(await screen.findByRole('header', { name: '餐食详情' })).toBeTruthy();
  expect(screen.getByText('本餐热量')).toBeTruthy();
  expect(screen.queryByText('查看大图')).toBeNull();
  expect(screen.getByLabelText('本机餐食照片').props.source.uri).toContain(original!.photo_id);
  expect(screen.getAllByText('米饭').length).toBeGreaterThan(0);
  expect(requests.map(request => request.operationId)).toEqual([original!.id, original!.id]);
});

test.each(['回前台', '重启重开'] as const)('%s只查询原识别，旧同步占位不影响照片或营养', async scenario => {
  const priorState = AppState.currentState;
  const priorSubscribe = AppState.addEventListener;
  const listeners = new Set<(state: AppStateStatus) => void>();
  AppState.addEventListener = (event, listener) => {
    const onChange = listener as (state: AppStateStatus) => void;
    if (event === 'change') listeners.add(onChange);
    return { remove: () => { listeners.delete(onChange); } };
  };
  AppState.currentState = 'active';
  try {
    let resultAvailable = false;
    const requests = useManagedGateway(request => {
      if (request.method === 'POST') return { state: 'queued' };
      return resultAvailable ? managedSuccess() : { state: 'delivery_uncertain' };
    });
    const app = await selectManagedFirstMeal(`resume-${scenario}`);
    await screen.findByRole('button', { name: '重试识别' });
    const original = (await env.deps.db.getFirstAsync<{ id: string; meal_id: string; photo_id: string }>('SELECT id,meal_id,photo_id FROM ai_jobs'))!;
    await env.deps.db.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,model,prompt_version,created_at,updated_at)
      VALUES (?,?,'recognize_photo',?,?,'cancelled',0,'cloud_sync','cloud_sync',?,?)`,
    [`cloud-sync-${original.meal_id}`, 'legacy-cloud-placeholder', original.meal_id, original.photo_id, env.clock.t + 1000, env.clock.t + 1000]);
    if (scenario === '回前台') {
      resultAvailable = true;
      await act(() => {
        for (const state of ['background', 'active'] as const) {
          AppState.currentState = state;
          for (const listener of listeners) listener(state);
        }
      });
      expect(await screen.findByRole('header', { name: '识别结果' })).toBeTruthy();
    } else {
      await app.unmount();
      resultAvailable = true;
      await render(<App />);
      await screen.findByRole('button', { name: '记录一餐' });
      await act(() => home().onOpenMeal(original.meal_id));
      expect(await screen.findByRole('header', { name: '餐食详情' })).toBeTruthy();
    }
    expect(await screen.findByLabelText('约 195')).toBeTruthy();
    expect(screen.getByLabelText('本机餐食照片').props.source.uri).toContain(original.photo_id);
    expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
    expect(requests.filter(request => request.method === 'GET').length).toBeGreaterThanOrEqual(2);
    expect(new Set(requests.map(request => request.operationId))).toEqual(new Set([original.id]));
    expect(await env.deps.db.getAllAsync('SELECT source_job_id FROM food_items WHERE meal_id=?', [original.meal_id])).toEqual([{ source_job_id: original.id }]);
  } finally {
    AppState.addEventListener = priorSubscribe;
    AppState.currentState = priorState;
  }
});

test('托管冷启动：已提交的在途识别首屏前不写库，首屏显示识别中，准入后只按原 operationId 查询', async () => {
  const requests = useManagedGateway(request => request.method === 'POST' ? { state: 'queued' } : managedSuccess());
  await env.deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
  const { mealId } = await submitPhoto(env.deps, { clientOpId: 'managed-cold-start',
    sourceUri: await writeFakePhoto(env.srcDir, 'managed-cold-start.jpg'), captureSource: 'camera', width: 10, height: 10 });
  const job = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!.id;
  await recoverOnStartup(env.deps);
  // 上一个进程已把请求交给网关并记下 operationId，等待结果时被杀。
  const submittedAt = env.clock.t - 5_000;
  await env.deps.db.transaction(async tx => {
    await tx.runAsync("UPDATE ai_jobs SET state='processing',attempts=1,locked_at=? WHERE id=?", [submittedAt, job]);
    await tx.runAsync("UPDATE meals SET status='processing' WHERE id=?", [mealId]);
    await tx.runAsync(`INSERT INTO job_cost_consents(job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
      VALUES(?,'granted',?,'manual','n1','r1',1,0,'synthetic-account')`, [job, submittedAt]);
    await tx.runAsync("INSERT INTO job_request_attempts(job_id,started_at,outcome) VALUES(?,?,'reserved')", [job, submittedAt]);
    await tx.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [`ai_gateway_operation:${job}`, String(submittedAt)]);
  });
  const consents = await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents');
  const writesBeforeLookup: number[] = [];
  env.deps.db = instrumentCloudSyncWrites(guardDatabaseWithLease(env.deps.db, new DatasetLease()), () => writesBeforeLookup.push(requests.length));
  jest.mocked(MoonlightHome).mockClear();

  const priorState = AppState.currentState;
  AppState.currentState = 'active';
  try {
    await render(<AccountContext.Provider value={{ open: jest.fn(), user: null, phase: 'ready', appVisible: true, profileSetupRequired: false }}><App /></AccountContext.Provider>);
    await waitFor(async () => expect((await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [job]))?.state).toBe('completed'),
      { timeout: 4_000 });
  } finally { AppState.currentState = priorState; }
  const firstReady = jest.mocked(MoonlightHome).mock.calls.map(([props]) => props.state).find(state => state.kind === 'ready');
  expect(firstReady?.kind === 'ready' && firstReady.data.meals.map(meal => [meal.id, meal.status])).toEqual([[mealId, 'processing']]);
  expect(requests).toEqual([{ method: 'GET', operationId: job, intent: undefined }]);
  expect(writesBeforeLookup.filter(count => count === 0)).toEqual([]);
  expect(await env.deps.db.getAllAsync('SELECT source_job_id FROM food_items WHERE meal_id=? AND status=?', [mealId, 'active'])).toEqual([{ source_job_id: job }]);
  expect((await env.deps.db.getFirstAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts WHERE job_id=?', [job]))?.outcome).toBe('succeeded');
  expect(await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents')).toEqual(consents);
});

for (const terminal of ['failed', 'cancelled', 'delivery_uncertain'] as const) test(`托管 ${terminal} 后手动重试：连点只按各自语义恢复并展示原照片结果`, async () => {
  const requests = useManagedGateway(request => {
    if (request.method === 'POST') return { state: 'queued' };
    const original = requests[0]!.operationId;
    return request.operationId === original && requests.filter(item => item.operationId === original).length === 2
      ? { state: terminal } : managedSuccess();
  });
  await selectManagedFirstMeal(`managed-${terminal}`);
  const retry = await screen.findByRole('button', { name: '重试识别' });
  const original = await env.deps.db.getFirstAsync<{ id: string; meal_id: string; photo_id: string }>('SELECT id,meal_id,photo_id FROM ai_jobs');
  expect(original).toBeDefined();
  const consentBefore = await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents ORDER BY job_id');
  const attemptsBefore = await env.deps.db.getAllAsync('SELECT * FROM job_request_attempts ORDER BY rowid');

  await act(async () => { fireEvent.press(retry); fireEvent.press(retry); });
  expect(await screen.findByRole('header', { name: '识别结果' }, { timeout: 4_000 })).toBeTruthy();
  expect(screen.getByLabelText('本机餐食照片')).toBeTruthy();
  expect(screen.getByLabelText('约 195')).toBeTruthy();
  expect(screen.getAllByText('米饭').length).toBeGreaterThan(0);

  const jobs = await env.deps.db.getAllAsync<{ id: string; meal_id: string; photo_id: string; state: string }>('SELECT id,meal_id,photo_id,state FROM ai_jobs ORDER BY created_at,id');
  const consents = await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents ORDER BY job_id');
  const attempts = await env.deps.db.getAllAsync('SELECT * FROM job_request_attempts ORDER BY rowid');
  if (terminal === 'delivery_uncertain') {
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ ...original, state: 'completed' });
    expect(requests.map(request => request.method)).toEqual(['POST', 'GET', 'GET']);
    expect(requests.map(request => request.operationId)).toEqual([original!.id, original!.id, original!.id]);
    expect(consents).toEqual(consentBefore);
    expect(attempts).toEqual(attemptsBefore);
  } else {
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ ...original, state: 'failed_final' });
    expect(jobs[1]).toMatchObject({ meal_id: original!.meal_id, photo_id: original!.photo_id, state: 'completed' });
    expect(jobs[1]!.id).not.toBe(original!.id);
    expect(requests.map(request => request.method)).toEqual(['POST', 'GET', 'POST', 'GET']);
    expect(requests.map(request => request.operationId)).toEqual([original!.id, original!.id, jobs[1]!.id, jobs[1]!.id]);
    expect(consents.slice(0, 1)).toEqual(consentBefore);
    expect(attempts.slice(0, 1)).toEqual(attemptsBefore);
    expect(consents).toHaveLength(2);
    expect(attempts).toHaveLength(2);
  }
});

test.each([
  { method: 'readTransaction' as const, rollback: false },
  { method: 'readTransaction' as const, rollback: true },
  { method: 'transaction' as const, rollback: false },
  { method: 'transaction' as const, rollback: true },
])('MealRoute 重试识别等待独立 $method（rollback=$rollback）', async ({ method, rollback }) => {
  const lease = new DatasetLease();
  const release = Promise.withResolvers<void>();
  let held: Promise<void> | undefined;
  let reader: DatabaseSync | undefined;
  AppState.currentState = 'active';
  const routeTiming = jest.spyOn(recognitionTiming, 'reportRecognitionTiming');
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(baseDb, () => { notifyCount += 1; });
    env.deps.db = appDb;
    const requests = useManagedGateway(request => {
      if (request.method === 'POST') return { state: 'queued' };
      const original = requests[0]?.operationId;
      if (request.operationId === original && requests.filter(item => item.operationId === original).length === 2) {
        return { state: 'failed' };
      }
      return managedSuccess();
    });
    await selectManagedFirstMeal(`managed-retry-${method}-${rollback}`);
    const retry = await screen.findByRole('button', { name: '重试识别' });
    const original = (await appDb.getFirstAsync<{
      id: string; meal_id: string; photo_id: string; state: string; last_error_class: string | null;
    }>('SELECT id,meal_id,photo_id,state,last_error_class FROM ai_jobs'))!;
    expect(original).toMatchObject({ state: 'failed_final' });
    expect(original.last_error_class).not.toBe('result_save');
    const originalRowBefore = await appDb.getFirstAsync('SELECT * FROM ai_jobs WHERE id=?', [original.id]);
    const operationKey = `ai_gateway_operation:${original.id}`;
    const gatewayBefore = await appDb.getFirstAsync('SELECT key,value FROM app_settings WHERE key=?', [operationKey]);
    expect(gatewayBefore).not.toBeNull();
    const consentsBefore = await appDb.getAllAsync<{ job_id: string }>('SELECT * FROM job_cost_consents ORDER BY job_id');
    const attemptsBefore = await appDb.getAllAsync<{ job_id: string }>('SELECT * FROM job_request_attempts ORDER BY id');
    expect(consentsBefore).toHaveLength(1);
    expect(attemptsBefore).toHaveLength(1);
    reader = new DatabaseSync(env.dbPath, { readOnly: true });

    const scope = createDatabaseScope(baseDb);
    const entered = Promise.withResolvers<void>();
    const heldKey = `route_retry_held_${method}`;
    held = method === 'readTransaction'
      ? scope.readTransaction(async tx => {
        await tx.getFirstAsync('SELECT 1');
        entered.resolve();
        await release.promise;
        if (rollback) throw new Error('route-retry-independent-rollback');
      })
      : scope.transaction(async tx => {
        await tx.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [heldKey, 'held']);
        entered.resolve();
        await release.promise;
        if (rollback) throw new Error('route-retry-independent-rollback');
      });
    await entered.promise;
    notifyCount = 0;
    await act(async () => {
      fireEvent.press(retry);
      fireEvent.press(retry);
      await new Promise<void>(resolve => setImmediate(resolve));
    });
    expect(screen.queryByText(/nested db access inside transaction/)).toBeNull();
    expect(reader.prepare('SELECT id FROM ai_jobs').all()).toEqual([{ id: original.id }]);
    expect(requests.map(request => request.operationId)).toEqual([original.id, original.id]);
    expect(notifyCount).toBe(0);

    await act(async () => {
      release.resolve();
      if (rollback) await expect(held!).rejects.toThrow('route-retry-independent-rollback');
      else await held;
    });
    expect(await screen.findByRole('header', { name: '识别结果' }, { timeout: 4_000 })).toBeTruthy();
    expect(screen.queryByText(/nested db access inside transaction/)).toBeNull();
    if (method === 'transaction') {
      expect(await baseDb.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [heldKey]) !== null).toBe(!rollback);
    }

    const jobs = await appDb.getAllAsync<{
      id: string; meal_id: string; photo_id: string; state: string;
    }>('SELECT id,meal_id,photo_id,state FROM ai_jobs ORDER BY created_at,id');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      id: original.id, meal_id: original.meal_id, photo_id: original.photo_id, state: 'failed_final',
    });
    const replacement = jobs.find(job => job.id !== original.id)!;
    expect(replacement).toMatchObject({ meal_id: original.meal_id, photo_id: original.photo_id, state: 'completed' });
    expect(replacement.id).not.toBe(original.id);
    expect(await appDb.getFirstAsync('SELECT * FROM ai_jobs WHERE id=?', [original.id])).toEqual(originalRowBefore);
    expect(requests.map(request => request.method)).toEqual(['POST', 'GET', 'POST', 'GET']);
    expect(requests.map(request => request.operationId)).toEqual([original.id, original.id, replacement.id, replacement.id]);
    await waitFor(() => expect(routeTiming.mock.calls.some(([, jobId]) => jobId === replacement.id)).toBe(true));

    expect(await appDb.getFirstAsync('SELECT key,value FROM app_settings WHERE key=?', [operationKey])).toEqual(gatewayBefore);
    expect(await appDb.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [`ai_gateway_operation:${replacement.id}`])).not.toBeNull();
    const consentsAfter = await appDb.getAllAsync<{ job_id: string }>('SELECT * FROM job_cost_consents ORDER BY job_id');
    const attemptsAfter = await appDb.getAllAsync<{ job_id: string }>('SELECT * FROM job_request_attempts ORDER BY id');
    expect(consentsAfter).toHaveLength(2);
    expect(attemptsAfter).toHaveLength(2);
    expect(consentsAfter.find(row => row.job_id === original.id)).toEqual(consentsBefore[0]);
    expect(attemptsAfter.filter(row => row.job_id === original.id)).toEqual(attemptsBefore);
    expect(consentsAfter.some(row => row.job_id === replacement.id)).toBe(true);
    expect(attemptsAfter.some(row => row.job_id === replacement.id)).toBe(true);
    expect(notifyCount).toBeGreaterThan(0);
  } finally {
    release.resolve();
    if (held) await Promise.allSettled([held]);
    routeTiming.mockRestore();
    reader?.close();
    await lease.close();
  }
});

for (const terminal of ['failed', 'cancelled', 'delivery_uncertain'] as const) test(`首识别 ${terminal} 重试遇到更新占位任务仍追踪目标 jobId`, async () => {
  let lookupStarted!: () => void;
  let releaseLookup!: () => void;
  const started = new Promise<void>(resolve => { lookupStarted = resolve; });
  const gate = new Promise<void>(resolve => { releaseLookup = resolve; });
  const requests = useManagedGateway(async request => {
    const original = requests[0]?.operationId;
    if (request.method === 'POST') return { state: 'queued' };
    if (request.operationId === original && requests.filter(item => item.operationId === original).length === 2) return { state: terminal };
    lookupStarted();
    await gate;
    return managedSuccess();
  });
  let remoteChanges = () => {};
  env.deps.sync = {
    start: () => undefined,
    pause: () => undefined,
    subscribeToRemoteChanges: (listener: () => void) => { remoteChanges = listener; return () => undefined; },
  } as unknown as NonNullable<typeof env.deps.sync>;
  await selectManagedFirstMeal(`managed-retry-placeholder-${terminal}`);
  const retry = await screen.findByRole('button', { name: '重试识别' });
  const original = await env.deps.db.getFirstAsync<{ id: string; meal_id: string; photo_id: string }>('SELECT id,meal_id,photo_id FROM ai_jobs');
  expect(original).toBeDefined();
  await act(async () => { fireEvent.press(retry); fireEvent.press(retry); });
  await started;

  const target = await env.deps.db.getFirstAsync<{ id: string; meal_id: string; photo_id: string }>(
    "SELECT id,meal_id,photo_id FROM ai_jobs WHERE id NOT LIKE 'cloud-sync-%' ORDER BY created_at DESC,id DESC LIMIT 1");
  expect(target).toBeDefined();
  expect(target!.photo_id).toBe(original!.photo_id);
  if (terminal === 'delivery_uncertain') expect(target!.id).toBe(original!.id);
  else expect(target!.id).not.toBe(original!.id);
  const placeholderId = `cloud-sync-${target!.meal_id}`;
  await env.deps.db.runAsync(`INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,created_at,updated_at)
    VALUES (?,?,'recognize_photo',?,?,'cancelled',0,'cloud_sync',?,?)`,
  [placeholderId, `cloud-sync:${target!.meal_id}`, target!.meal_id, target!.photo_id, env.clock.t + 1000, env.clock.t + 1000]);
  await act(async () => { remoteChanges(); });
  await waitFor(() => expect(screen.getByLabelText('餐食照片')).toBeTruthy());

  await act(async () => releaseLookup());
  await waitFor(async () => {
    expect((await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [target!.id]))?.state).toBe('completed');
  });
  expect(await screen.findByRole('header', { name: '识别结果' })).toBeTruthy();
  expect(screen.getByLabelText('本机餐食照片').props.source.uri).toContain(target!.photo_id);
  expect(screen.getByLabelText('约 195')).toBeTruthy();
  expect(screen.getByText(/4\.0/)).toBeTruthy();
  expect(screen.getByText(/0\.4/)).toBeTruthy();
  expect(screen.getByText(/42\.0/)).toBeTruthy();
  expect(screen.getAllByText('米饭').length).toBeGreaterThan(0);

  await env.deps.db.runAsync('DELETE FROM ai_jobs WHERE id=?', [placeholderId]);
  await act(async () => { remoteChanges(); });
  expect(await screen.findByRole('header', { name: '识别结果' })).toBeTruthy();
  expect(screen.getByLabelText('本机餐食照片').props.source.uri).toContain(target!.photo_id);
  expect(screen.getAllByText('米饭').length).toBeGreaterThan(0);
  const count = (operationId: string, method: string) => requests.filter(request => request.operationId === operationId && request.method === method).length;
  expect(count(original!.id, 'POST')).toBe(1);
  expect(count(original!.id, 'GET')).toBe(terminal === 'delivery_uncertain' ? 2 : 1);
  expect(count(target!.id, 'POST')).toBe(1);
  expect(count(target!.id, 'GET')).toBe(terminal === 'delivery_uncertain' ? 2 : 1);
  expect(requests).toHaveLength(terminal === 'delivery_uncertain' ? 3 : 4);
});

type TimingMock = {
  operationId: string;
  submit: { state?: string; request_id?: string; error?: { code: string } };
  submitStatus?: number;
  terminal: { state: string; request_id: string; error_code?: string } | null;
};

const timingCases = {
  control: ['camera', 2800, 'succeeded'],
  queue: ['album', 3000, 'succeeded'],
  provider: ['camera', 3001, 'succeeded'],
  poll: ['album', 3200, 'succeeded'],
  failed: ['album', 0, 'failed'],
  timeout: ['camera', 0, 'timeout'],
  cancelled: ['album', 0, 'cancelled'],
  missing: ['camera', 0, 'succeeded'],
  retry: ['album', 2700, 'succeeded'],
  left_back: ['camera', 0, 'left_page'],
  left_home: ['album', 0, 'left_page'],
  left_hardware: ['camera', 0, 'left_page'],
  rate_limited: ['album', 0, 'failed'],
} as const;
type TimingCase = keyof typeof timingCases;

test.each<[TimingCase[]]>([
  [['control', 'queue']], [['provider']], [['poll']], [['failed']], [['timeout']], [['cancelled']], [['missing']], [['retry']],
  [['left_back']], [['left_home']], [['left_hardware']], [['rate_limited']],
])('识别耗时隔离 Mock %j', async scenarios => {
  const evidence = process.env.RECOGNITION_TIMING_EVIDENCE;
  const detailReadMs = process.env.RECOGNITION_TIMING_COMPARE === '1' ? 25 : 0;
  const manifest = evidence
    ? JSON.parse(readFileSync(evidence + '/mock-responses.json', 'utf8')) as Record<TimingCase, TimingMock>
    : undefined;
  const events = () => getLogEntries().filter(e => e.event === 'recognition.timing')
    .map(e => ({ event: e.event, loggedAt: e.at, ...JSON.parse(e.detail!) }) as Record<string, unknown>);
  const priorAttempts = new Set(events().filter(e => e.phase === 'attempt').map(e => e.attemptId));
  const priorState = AppState.currentState;
  const listeners = new Set<(state: AppStateStatus) => void>();
  const subscription = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.add(listener);
    return { remove: () => { listeners.delete(listener); } } as ReturnType<typeof AppState.addEventListener>;
  });
  const moveTo = async (state: AppStateStatus) => {
    await act(() => {
      AppState.currentState = state;
      for (const listener of listeners) listener(state);
    });
  };
  AppState.currentState = 'active';
  let mono = 10_000;
  const hardwareBack = scenarios.includes('left_hardware')
    ? jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() })
    : undefined;
  const clock = jest.spyOn(performance, 'now').mockImplementation(() => mono);
  let fixture!: TimingMock;
  let releaseLookup: (() => void) | undefined;
  const mockObservations: Record<string, unknown>[] = [];
  const countReads: { operationId: string; attemptId: unknown; at: number }[] = [];
  const countMealPhotos = mealRepository.countMealPhotos;
  const countRead = jest.spyOn(mealRepository, 'countMealPhotos').mockImplementation(async (db, mealId) => {
    const count = await countMealPhotos(db, mealId);
    if (!detailReadMs) return count;
    const trace = events().filter(event => event.operationId === fixture?.operationId);
    const attemptId = trace.filter(event => event.phase === 'attempt').at(-1)?.attemptId;
    if (trace.some(event => event.attemptId === attemptId && event.phase === 'persisted')
      && !trace.some(event => event.attemptId === attemptId && event.phase === 'result_frame')
      && !countReads.some(read => read.attemptId === attemptId)) {
      mono += detailReadMs;
      countReads.push({ operationId: fixture.operationId, attemptId, at: mono });
    }
    return count;
  });
  try {
    let releasePost: () => void;
    let postGate: Promise<void>;
    let lookupGate: Promise<void> | undefined;
    const calls: { method: string; operationId: string }[] = [];
    const http = createAccountHttp('https://recognition.invalid', async (url, init) => {
      const method = init?.method ?? 'GET';
      const operationId = method === 'POST' ? JSON.parse(init?.body as string).operation_id : String(url).split('/').at(-1)!;
      calls.push({ method, operationId });
      if (method === 'POST') {
        await postGate;
        return new Response(JSON.stringify(fixture.submit), { status: fixture.submitStatus ?? 202 });
      }
      if (lookupGate) await lookupGate;
      // Yield after entering fetch so the HTTP start observer records the pre-RTT time.
      await Promise.resolve();
      mono += 17;
      return new Response(JSON.stringify(fixture.terminal));
    });
    env.deps.visionGateway = createVisionGateway(() => 'synthetic-account', (path, body, method, signal, onStart, onStatus) =>
      http.requestWithHttpStatus!(path, body, undefined, method, onStatus ?? (() => {}), signal, onStart), true);
    await env.deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
    const app = await render(<App />);

    for (const scenario of scenarios) {
      const callsBefore = calls.length;
      const [source, elapsed, outcome] = timingCases[scenario];
      const fromRecords = scenario === 'left_hardware';
      const uuid = '00000000-0000-4000-8000-' + String(Object.keys(timingCases).indexOf(scenario) + 1).padStart(12, '0');
      const requestId = uuid.replace('-8000-', '-9000-');
      fixture = manifest?.[scenario] ?? (scenario === 'rate_limited' ? {
        operationId: uuid, submitStatus: 429, submit: { error: { code: 'rate_limited' } }, terminal: null,
      } : {
        operationId: uuid,
        submit: { state: 'queued', request_id: requestId },
        terminal: {
          state: outcome === 'timeout' ? 'delivery_uncertain' : outcome === 'left_page' ? 'succeeded' : outcome, request_id: requestId,
          ...(outcome === 'timeout' ? { error_code: 'provider_timeout' } : {}),
          ...(outcome === 'cancelled' ? { error_code: 'user_cancelled' } : {}),
        },
      });
      if (!manifest && fixture.terminal?.state === 'succeeded') {
        Object.assign(fixture.terminal, { result: { content: VALID_RECOGNITION } });
      }
      const jobEvents = () => events().filter(event => event.operationId === fixture.operationId);
      if (scenario === 'retry') {
        await env.deps.db.runAsync(`CREATE TRIGGER timing_save_failure BEFORE INSERT ON food_items
          BEGIN SELECT RAISE(ABORT, 'synthetic result write error'); END`);
      }
      const start = mono += 100;
      postGate = new Promise<void>(resolve => { releasePost = resolve; });
      const uri = await writeFakePhoto(env.srcDir, `timing-${scenario}.jpg`, 2048 + Object.keys(timingCases).indexOf(scenario));
      if (fromRecords) {
        await fireEvent.press(await screen.findByRole('button', { name: '饮食' }));
        await fireEvent.press(await screen.findByRole('button', { name: '拍照记录' }));
      } else {
        await fireEvent.press(await screen.findByRole('button', { name: '记录一餐' }));
      }
      // Photo selection allocates client operation, photo, then job IDs.
      const newId = env.deps.newId;
      let nextId = 0;
      env.deps.newId = () => ++nextId === 3 ? fixture.operationId : newId();
      if (scenario === 'missing') await moveTo('background');
      if (source === 'camera') {
        await act(() => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onCapture({ uri, width: 10, height: 10 }));
      } else {
        jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri, width: 10, height: 10 }] });
        await act(() => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onLibrary());
      }
      await screen.findByText('正在识别');
      const assertProgress = async (count: number, at: number) => {
        await waitFor(() => {
          const frames = jobEvents().filter(event => event.phase === 'progress_frame');
          expect(frames).toHaveLength(count);
          expect(frames.at(-1)?.at).toBe(at);
        });
      };
      if (scenario !== 'missing') {
        await assertProgress(1, start);
        mono += 40;
        await app.rerender(<App />);
        if (scenario === 'control') {
          await moveTo('background');
          await moveTo('active');
        }
        await assertProgress(1, start);
      }
      if (outcome === 'left_page') {
        const back = scenario !== 'left_home';
        mono = start + 150;
        if (fromRecords) {
          lookupGate = new Promise<void>(resolve => { releaseLookup = resolve; });
          await act(() => releasePost!());
          await waitFor(() => expect(calls.slice(callsBefore).map(call => call.method)).toEqual(['POST', 'GET']));

          expect(hardwareBack?.mock.calls).toHaveLength(1);
          const [event, handleBack] = hardwareBack!.mock.calls[0]!;
          expect(event).toBe('hardwareBackPress');
          let handled: ReturnType<typeof handleBack>;
          await act(() => { handled = handleBack({ type: event, timeStamp: mono }); });
          expect(handled).toBe(true);
          await screen.findByRole('header', { name: '饮食' });
          expect(screen.queryByRole('header', { name: '正在识别' })).toBeNull();
          mockObservations.push({ event: 'mock.observation', phase: event, operationId: fixture.operationId,
            attemptId: jobEvents().find(e => e.phase === 'attempt')?.attemptId, at: mono, handled, returnedTo: 'records',
            requests: calls.slice(callsBefore) });
        } else {
          const button = screen.getByRole('button', { name: back ? '返回上一页' : '返回首页' });
          await act(() => { fireEvent.press(button); fireEvent.press(button); });
          await screen.findByRole('button', { name: '记录一餐' });
        }
        expect(jobEvents().filter(e => e.phase === 'outcome')).toEqual([
          expect.objectContaining({ outcome: 'left_page', reason: back ? 'back' : 'return_home', at: start + 150 }),
        ]);
        expect(jobEvents().filter(e => ['terminal_query', 'persisted', 'result_frame'].includes(String(e.phase)))).toHaveLength(0);
      }
      mono = start + (scenario === 'retry' ? 400 : elapsed || 600) - 17;
      if (outcome === 'succeeded' && scenario !== 'retry') mono -= detailReadMs;
      await act(() => { if (fromRecords) releaseLookup!(); else releasePost!(); });

      let successStart = start;
      if (scenario === 'retry') {
        const retryButton = await screen.findByRole('button', { name: '重试识别' });
        await env.deps.db.runAsync('DROP TRIGGER timing_save_failure');
        // Block the second lookup at the gateway boundary before measuring its HTTP RTT.
        lookupGate = new Promise<void>(resolve => { releaseLookup = resolve; });
        const lookup = env.deps.visionGateway.lookup;
        env.deps.visionGateway.lookup = async (operation, signal) => {
          await lookupGate;
          return lookup(operation, signal);
        };
        successStart = mono += 1000;
        await fireEvent.press(retryButton);
        await assertProgress(2, successStart);
        mono = successStart + elapsed - 17 - detailReadMs;
        await act(() => releaseLookup!());
      }
      if (outcome === 'left_page') {
        await waitFor(() => expect(jobEvents().find(e => e.phase === 'persisted')?.at).toBe(start + 600));
        expect(screen.queryByRole('header', { name: '识别结果' })).toBeNull();
        const meal = await env.deps.db.getFirstAsync<{ meal_id: string; state: string }>(
          'SELECT meal_id,state FROM ai_jobs WHERE id=?', [fixture.operationId]);
        expect(meal?.state).toBe('completed');
        mono += 10_000;
        if (fromRecords) {
          await fireEvent.press(await screen.findByRole('button', { name: /查看餐食详情/ }));
        } else {
          await act(() => home().onOpenMeal(meal!.meal_id));
        }
        await screen.findByRole('header', { name: '餐食详情' });
        await screen.findByLabelText('本机餐食照片');
        const visibleFoodName = fromRecords ? (manifest ? '水饺' : '米饭') : undefined;
        if (visibleFoodName) await screen.findAllByText(visibleFoodName);
        await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
        expect(jobEvents().filter(e => e.phase === 'outcome')).toHaveLength(1);
        expect(jobEvents().filter(e => ['result_frame', 'legacy_summary'].includes(String(e.phase)))).toHaveLength(0);
        mockObservations.push({ event: 'mock.observation', phase: 'reopened_result', operationId: fixture.operationId,
          attemptId: jobEvents().find(e => e.phase === 'attempt')?.attemptId, at: mono, localJobState: meal?.state, visibleFoodName });
      } else if (outcome === 'succeeded') {
        await screen.findByRole('header', { name: '识别结果' });
        if (scenario === 'missing') {
          expect(jobEvents().filter(event => ['progress_frame', 'result_frame'].includes(String(event.phase)))).toHaveLength(0);
          await moveTo('active');
        }
        await waitFor(() => expect(jobEvents().find(e => e.phase === 'result_frame')).toEqual(expect.objectContaining({
          elapsedMs: scenario === 'missing' ? null : elapsed - detailReadMs
            + detailReadMs * countReads.filter(read => read.operationId === fixture.operationId).length,
          missingReason: scenario === 'missing' ? 'progress_frame_unobserved' : null,
        })));
        await fireEvent.press(await screen.findByRole('button', { name: '完成记录' }));
      } else {
        await waitFor(() => expect(jobEvents().find(e => e.phase === 'outcome')?.outcome).toBe(outcome));
      }

      const recorded = jobEvents();
      const attempts = recorded.filter(event => event.phase === 'attempt');
      expect(attempts.map(e => e.source)).toEqual(scenario === 'retry' ? [source, 'retry'] : [source]);
      expect(new Set(attempts.map(e => e.attemptId)).size).toBe(attempts.length);
      const results = recorded.filter(e => e.phase === 'result_frame');
      if (results.length && scenario !== 'missing') {
        expect(recorded.find(e => e.phase === 'progress_frame' && e.attemptId === results[0]!.attemptId)?.at).toBe(successStart);
      }
      const queries = recorded.filter(e => e.phase === 'terminal_query');
      const requests = calls.slice(callsBefore);
      if (scenario === 'rate_limited') {
        expect(recorded.filter(e => e.phase === 'outcome')).toEqual([
          expect.objectContaining({ outcome: 'failed', reason: 'rate_limited', httpStatus: 429, at: start + 583 }),
        ]);
        await screen.findByRole('button', { name: '重试识别' });
        expect(queries).toHaveLength(0);
        expect(requests.map(e => e.method)).toEqual(['POST']);
        expect(recorded.filter(e => ['request_id', 'persisted', 'result_frame'].includes(String(e.phase)))).toHaveLength(0);
        mockObservations.push({ event: 'mock.observation', phase: 'http_calls', operationId: fixture.operationId,
          attemptId: attempts[0]?.attemptId, at: mono, requests });
      } else {
        const roundTripMs = fromRecords ? 450 : 17;
        expect(queries.map(e => [e.requestId, e.roundTripMs])).toEqual(Array.from({ length: attempts.length }, () => [fixture.submit.request_id, roundTripMs]));
        expect(recorded.filter(e => e.phase === 'request_id').map(e => e.requestId)).toEqual(queries.map(e => e.requestId));
      }
      expect(new Set(requests.map(request => request.operationId))).toEqual(new Set([fixture.operationId]));
      expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
      if (fromRecords) expect(requests.map(request => request.method)).toEqual(['POST', 'GET']);
      env.deps.newId = newId;
    }
    if (evidence) {
      const fresh = events().filter(e => !priorAttempts.has(e.attemptId));
      appendFileSync(evidence + '/client.jsonl', [...fresh, ...mockObservations].map(e => JSON.stringify(e)).join('\n') + '\n');
      if (detailReadMs) {
        const reads = countReads.map(read => JSON.stringify({ ...read, injectedMs: detailReadMs }));
        if (reads.length) appendFileSync(evidence + '/detail-count-reads.jsonl', reads.join('\n') + '\n');
      }
    }
  } finally {
    releaseLookup?.();
    hardwareBack?.mockRestore();
    countRead.mockRestore();
    clock.mockRestore();
    subscription.mockRestore();
    AppState.currentState = priorState;
  }
}, 25_000);

const waitScenarios = ['ready', 'commit', 'timeout', 'failure', 'leave', 'background', 'reopen',
  'duplicate', 'budget_timeout'] as const;
test.each(waitScenarios)(
  'foreground recognition wait uses one operation through %s',
  async scenario => {
    AppState.currentState = 'active';
    const startupRuns = () => getLogEntries().filter(entry => entry.event === 'queue.run' && entry.detail?.includes('app_start')).length;
    const earlierStartups = startupRuns();
    const operationId = '8fe18933-e224-4d6e-ba84-15b9fbbbd77' + waitScenarios.indexOf(scenario);
    const requestId = 'bb7e729c-af22-4801-821d-40ce263d2990';
    const terminal = { state: 'succeeded', request_id: requestId, result: { content: VALID_RECOGNITION } };
    const pending = { state: 'queued', request_id: requestId };
    const calls: { method: string; id: string; wait: string | null }[] = [];
    let releaseResult!: () => void;
    const provider = new Promise<void>(resolve => { releaseResult = resolve; });
    let releaseAbort!: () => void;
    const allowAbort = new Promise<void>(resolve => { releaseAbort = resolve; });
    const listeners = new Set<(state: AppStateStatus) => void>();
    const subscription = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.add(listener);
      return { remove: () => { listeners.delete(listener); } } as ReturnType<typeof AppState.addEventListener>;
    });
    const changeAppState = (state: AppStateStatus) => act(() => {
      AppState.currentState = state;
      for (const listener of listeners) listener(state);
    });
    env.deps.pollingActivity = {
      isActive: () => AppState.currentState === 'active',
      subscribe: listener => {
        const registered = AppState.addEventListener('change', listener);
        return () => registered.remove();
      },
    };
    let activeReads = 0;
    let maxReads = 0;
    let aborted = 0;
    const http = createAccountHttp('https://recognition.invalid', async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const id = method === 'POST' ? JSON.parse(String(init?.body)).operation_id : url.pathname.split('/').at(-1);
      const wait = url.searchParams.get('wait_ms');
      calls.push({ method, id, wait });
      if (method === 'POST') return Response.json(pending, { status: 202 });

      maxReads = Math.max(maxReads, ++activeReads);
      try {
        if (wait && calls.length === 2 && ['leave', 'background', 'reopen'].includes(scenario)) {
          await new Promise<void>((_, reject) => init?.signal?.addEventListener('abort', () => {
            aborted++;
            void allowAbort.then(() => reject(new Error('synthetic HTTP aborted')));
          }, { once: true }));
        }
        if (wait && scenario === 'timeout') return Response.json(pending);
        if (wait && scenario === 'failure') return Response.json({ error: { code: 'server' } }, { status: 503 });
        if (wait && scenario === 'duplicate') return Response.json({ error: { code: 'operation_wait_in_progress' } }, { status: 409 });
        if (wait && scenario === 'budget_timeout') return Response.json({ error: { code: 'operation_wait_timeout' } }, { status: 504 });
        if (scenario === 'reopen' && calls.length === 3) return Response.json({ error: { code: 'server' } }, { status: 503 });
        await provider;
        return Response.json(terminal);
      } finally {
        activeReads--;
      }
    });
    env.deps.visionGateway = createVisionGateway(() => 'synthetic-account', (path, body, method, signal, onStart, onStatus) =>
      http.requestWithHttpStatus!(path, body, undefined, method, onStatus ?? (() => {}), signal, onStart), true, { recognitionWait: true });
    const newId = env.deps.newId;
    let allocated = 0;
    env.deps.newId = () => ++allocated === 3 ? operationId : newId();
    await env.deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
    await render(<App />);
    await waitFor(() => expect(home().state.kind).toBe('ready'));
    if (scenario === 'reopen') await waitFor(() => expect(startupRuns()).toBeGreaterThan(earlierStartups));
    const uri = await writeFakePhoto(env.srcDir, 'foreground-wait.jpg');
    if (scenario === 'ready') releaseResult();
    try {
      await fireEvent.press(await screen.findByRole('button', { name: '记录一餐' }));
      await act(() => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onCapture({ uri, width: 10, height: 10 }));
      await waitFor(() => expect(calls[1]).toEqual({ method: 'GET', id: operationId, wait: '4000' }));
      if (scenario === 'leave' || scenario === 'reopen') {
        await screen.findByText('正在识别');
        await fireEvent.press(await screen.findByRole('button', { name: '返回首页' }));
        await waitFor(() => expect(aborted).toBe(1));
        expect(calls).toHaveLength(2);
        await act(() => releaseAbort());
      }
      if (scenario === 'background') {
        await waitFor(() => expect(getLogEntries().some(entry => entry.event === 'recognition.timing'
          && entry.detail?.includes(operationId) && entry.detail.includes('progress_frame'))).toBe(true));
        await changeAppState('background');
        await waitFor(() => expect(aborted).toBe(1));
        await act(() => releaseAbort());
        expect(calls).toHaveLength(2);
        await changeAppState('active');
      }
      const fallback = ['leave', 'timeout', 'failure', 'background', 'reopen', 'duplicate', 'budget_timeout'].includes(scenario);
      if (fallback) await waitFor(() => expect(calls[2]).toEqual({ method: 'GET', id: operationId, wait: null }));
      if (scenario === 'reopen') {
        const meal = await waitFor(async () => {
          const row = await env.deps.db.getFirstAsync<{ meal_id: string; last_error_message: string }>(
            'SELECT meal_id,last_error_message FROM ai_jobs WHERE id=?', [operationId]);
          expect(row?.last_error_message).toMatch(/等待服务器结果/);
          return row!;
        });
        await act(() => home().onOpenMeal(meal.meal_id));
        await waitFor(() => expect(calls[3]).toEqual(expect.objectContaining({ method: 'GET', id: operationId })));
      }
      await act(() => releaseResult());
      if (scenario === 'leave') {
        const saved = await waitFor(async () => {
          const row = await env.deps.db.getFirstAsync<{ meal_id: string; state: string }>(
            'SELECT meal_id,state FROM ai_jobs WHERE id=?', [operationId]);
          expect(row?.state).toBe('completed');
          return row!;
        });
        await act(() => home().onOpenMeal(saved.meal_id));
      }
      if (scenario === 'leave' || scenario === 'reopen') {
        await screen.findByRole('header', { name: '餐食详情' });
        await screen.findAllByText('米饭');
        const timing = getLogEntries().filter(entry => entry.event === 'recognition.timing')
          .map(entry => JSON.parse(entry.detail!)).filter(row => row.operationId === operationId);
        expect(timing.filter(row => row.phase === 'outcome').map(row => row.outcome)).toEqual(['left_page']);
        expect(timing.some(row => row.phase === 'result_frame')).toBe(false);
      } else {
        await screen.findByRole('header', { name: '识别结果' });
      }
      const reads = scenario === 'reopen' ? 3 : fallback ? 2 : 1;
      expect(calls.map(call => call.method)).toEqual(['POST', ...Array(reads).fill('GET')]);
      expect(new Set(calls.map(call => call.id))).toEqual(new Set([operationId]));
      expect(maxReads).toBe(1);
    } finally {
      releaseResult();
      releaseAbort();
      subscription.mockRestore();
    }
  },
);
