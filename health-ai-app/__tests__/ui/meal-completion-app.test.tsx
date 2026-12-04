import { createRecognitionConsentIntent } from '../../src/application/recognitionConsentIntent.ts';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import App from '../../App.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { loadLocalSnapshot } from '../../src/application/homeSnapshot.ts';
import { appendMealPhoto } from '../../src/application/appendMealPhoto.ts';
import { runPendingJobs } from '../../src/application/jobRunner.ts';
import { createMealAppend } from '../helpers/legacyMealAppend.ts';
import { createRecordsDataSource } from '../../src/application/recordsData.ts';
import { deleteMeal } from '../../src/application/keyAndMaintenance.ts';
import { recoverRetakes } from '../../src/application/retakeRecovery.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { thumbRelativePath } from '../../src/domain/photos/photoPaths.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealCameraScreen } from '../../src/features/meals/MealCameraScreen.tsx';
import { makeEnv, okCompletion, VALID_RECOGNITION, openNodeDb, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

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
const today = '2026-10-26';
const photoDay = '2026-10-25';
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const snapshot = () => {
  const state = home().state;
  return state.kind === 'ready' ? state.data : null;
};

beforeEach(async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockReset();
  env = await makeEnv();
  env.enableAi();
  await env.deps.db.runAsync("INSERT OR IGNORE INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});
afterEach(() => env.cleanup());

async function pickerPhoto(exif?: { DateTimeOriginal: string; OffsetTimeOriginal: string }, name = 'meal-fixture.jpg', bytes = 2048) {
  const uri = await writeFakePhoto(env.srcDir, name, bytes);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri, width: 10, height: 10, exif }] });
}

async function startFromPlus(homeDay = today, initialDay = today) {
  const app = await render(<App />);
  await waitFor(() => expect(snapshot()?.statisticsDate).toBe(initialDay));
  if (homeDay !== initialDay) {
    await act(() => home().onSelectDate(homeDay));
    await waitFor(() => expect(snapshot()?.statisticsDate).toBe(homeDay));
  }
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(async () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onLibrary());
  return app;
}

async function complete() {
  await fireEvent.press(await screen.findByRole('button', { name: '完成记录' }));
}

async function persisted() {
  const rows = await env.deps.db.getAllAsync(
    `SELECT m.id, m.statistics_date, m.local_tz_offset_min, m.status, m.revision,
      p.relative_path, j.state, f.meal_revision, f.kcal_est
      FROM meals m JOIN meal_photos p ON p.meal_id=m.id
      JOIN ai_jobs j ON j.meal_id=m.id AND j.photo_id=p.id
      JOIN food_items f ON f.meal_id=m.id AND f.source_photo_id=p.id AND f.source_job_id=j.id AND f.status='active'`);
  expect(rows).toHaveLength(1);
  const row = rows[0] as { id: string; relative_path: string };
  expect(await env.deps.files.exists(row.relative_path)).toBe(true);
  return row;
}

test('album selection at 03:59 keeps its statistics day through completion and restart in another timezone', async () => {
  const afterCutoff = env.clock.t;
  env.clock.t = Date.UTC(2026, 9, 25, 19, 59);
  await pickerPhoto({ DateTimeOriginal: '2026:05:04 12:34:56', OffsetTimeOriginal: '+09:00' });
  const app = await startFromPlus(photoDay, photoDay);
  await screen.findAllByText('米饭');
  env.clock.t = afterCutoff;
  const beforeComplete = await persisted();
  await complete();
  const row = await persisted();
  expect(row).toEqual(beforeComplete);
  expect(row).toMatchObject({ statistics_date: photoDay, local_tz_offset_min: 480, status: 'completed', state: 'completed', revision: 2, meal_revision: 2, kcal_est: 195 });
  const local = await loadLocalSnapshot(env.deps, false, photoDay);
  expect(local.value.dashboard).toMatchObject({ status: 'fulfilled', value: { meals: [{ id: row.id }], total: { kcal: 195 } } });
  const source = createRecordsDataSource(env.deps);
  expect(await source.loadDashboard(photoDay)).toMatchObject({ meals: [{ id: row.id }], total: { kcal: 195 } });
  expect(await source.loadDashboard(today)).toMatchObject({ meals: [], total: { kcal: 0 } });
  await waitFor(() => expect(snapshot()).toMatchObject({ statisticsDate: photoDay, meals: [{ id: row.id }], total: { kcal: 195 } }));
  expect(await screen.findByText('米饭')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
  expect(await screen.findByText('米饭')).toBeTruthy();

  await app.unmount();
  env.nodeDb.close();
  env.nodeDb = await openNodeDb(env.dbPath);
  env.deps.db = env.nodeDb.db;
  env.deps.tzOffsetMin = () => 540;
  await render(<App />);
  await waitFor(() => expect(home().recordDates).toContain(photoDay));
  await act(() => home().onSelectDate(photoDay));
  expect(await screen.findByText('米饭')).toBeTruthy();
  expect(await persisted()).toEqual(row);
  expect(env.calls).toHaveLength(1);
});

test('different album photos with identical May 4 metadata use their separate selection times', async () => {
  const exif = { DateTimeOriginal: '2026:05:04 12:34:56', OffsetTimeOriginal: '+08:00' };
  const firstSelected = env.clock.t;
  await pickerPhoto(exif);
  await startFromPlus();
  await screen.findAllByText('米饭');
  await complete();
  await waitFor(() => expect(snapshot()?.meals).toHaveLength(1));

  env.clock.t += 60_000;
  await pickerPhoto(exif, 'second-meal-fixture.jpg', 3072);
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(async () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onLibrary());
  await screen.findAllByText('米饭');
  await complete();
  await waitFor(() => expect(snapshot()).toMatchObject({ statisticsDate: today, total: { kcal: 390 } }));
  expect(await env.deps.db.getAllAsync('SELECT captured_at_utc, statistics_date FROM meals ORDER BY captured_at_utc')).toEqual([
    { captured_at_utc: firstSelected, statistics_date: today },
    { captured_at_utc: firstSelected + 60_000, statistics_date: today },
  ]);
  expect((await createRecordsDataSource(env.deps).loadDashboard('2026-05-04')).meals).toHaveLength(0);
  expect(env.calls).toHaveLength(2);
});

test('camera shutter at 04:00 starts the new device statistics day', async () => {
  const shotAt = Date.UTC(2026, 9, 26, 11);
  const deviceOffset = -420;
  env.clock.t = shotAt + 60_000;
  env.deps.tzOffsetMin = () => deviceOffset;
  const timezone = jest.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-deviceOffset);
  try {
    const uri = await writeFakePhoto(env.srcDir, 'camera-cutoff.jpg');
    await render(<App />);
    await waitFor(() => expect(snapshot()?.statisticsDate).toBe(today));
    await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
    await act(() => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onCapture({ uri, capturedAtUtc: shotAt, width: 10, height: 10 }));
      await screen.findAllByText('米饭');
    await complete();
    await waitFor(() => expect(snapshot()).toMatchObject({ statisticsDate: today, meals: [{ capturedAt: shotAt, tzOffset: deviceOffset, captureSource: 'camera' }] }));
    expect(await env.deps.db.getAllAsync('SELECT captured_at_utc, local_tz_offset_min, statistics_date FROM meals')).toEqual([
      { captured_at_utc: shotAt, local_tz_offset_min: deviceOffset, statistics_date: today },
    ]);
    expect((await createRecordsDataSource(env.deps).loadDashboard(photoDay)).meals).toHaveLength(0);
    expect(env.calls).toHaveLength(1);
  } finally {
    timezone.mockRestore();
  }
});

test('P2-2 diet backfill opens its saved historical day from a different records day', async () => {
  await pickerPhoto({ DateTimeOriginal: '2026:05:04 12:34:56', OffsetTimeOriginal: '+09:00' });
  await render(<App />);
  await waitFor(() => expect(snapshot()?.statisticsDate).toBe(today));
  await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
  await fireEvent.press(await screen.findByRole('button', { name: '从相册补记' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^10月25日/ }));
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getByRole('button', { name: '确认补记 10月25日' }));
  await screen.findAllByText('米饭');
  await complete();
  expect(await screen.findByText('米饭')).toBeTruthy();
  expect(await persisted()).toMatchObject({ statistics_date: photoDay, state: 'completed', revision: 2 });
  expect(await env.deps.db.getFirstAsync('SELECT captured_at_utc, meal_type, local_tz_offset_min FROM meals')).toEqual({
    captured_at_utc: Date.UTC(2026, 9, 25, 10, 30), meal_type: '晚餐', local_tz_offset_min: 480,
  });
  expect(env.calls).toHaveLength(1);
});

test('an unrecognized record can be deleted by long-press from the diet page', async () => {
  env.deps.visionGateway = undefined;
  await pickerPhoto();
  await render(<App />);
  await waitFor(() => expect(snapshot()?.statisticsDate).toBe(today));
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(async () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onLibrary());
  expect(await screen.findByText('当前构建未连接 AI 服务')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '重试识别' })).toBeNull();
  const db = env.deps.db;
  const saved = await db.getFirstAsync<{ id: string }>('SELECT id FROM meals');
  await fireEvent.press(screen.getByRole('button', { name: '返回首页' }));
  await act(() => home().onOpenMeal(saved!.id));
  await screen.findByRole('header', { name: '餐食详情' });
  expect(screen.queryByRole('button', { name: '删除本次记录' })).toBeNull();
  const photo = (await db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos'))!;
  expect(await env.deps.files.exists(photo.relative_path)).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await fireEvent.press(await screen.findByRole('button', { name: '饮食' }));
  await fireEvent(await screen.findByRole('button', { name: /查看餐食详情/ }), 'longPress');
  await fireEvent.press(screen.getByRole('button', { name: '删除' }));
  await fireEvent.press(await screen.findByRole('button', { name: '保留' }));
  expect(await env.deps.files.exists(photo.relative_path)).toBe(true);
  await fireEvent.press(await screen.findByRole('button', { name: '删除' }));
  await fireEvent.press(await screen.findByRole('button', { name: '删除 1 条' }));
  await screen.findByText('这一天还没有记录');
  expect(await db.getFirstAsync('SELECT state FROM ai_jobs')).toEqual({ state: 'cancelled' });
  expect(await db.getFirstAsync('SELECT COUNT(*) n FROM meals WHERE deleted_at IS NULL')).toEqual({ n: 0 });
  expect(await db.getFirstAsync('SELECT COUNT(*) n FROM job_cost_consents')).toEqual({ n: 0 });
  expect(await env.deps.files.exists(photo.relative_path)).toBe(false);
  expect(await env.deps.files.exists(thumbRelativePath(photo.relative_path))).toBe(false);
  expect(env.calls).toHaveLength(0);
});

test('P2-3 a stale unapproved deletion cannot cancel an already authorized record', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('米饭');
  const row = await persisted();
  await expect(deleteMeal(env.deps, row.id, true)).rejects.toThrow('记录状态已变化');
  expect(await persisted()).toEqual(row);
  expect(env.calls).toHaveLength(1);
});

test.each([false, true])('F-05 incomplete retake reports whether recovery committed first (%s)', async (recoveryWins) => {
  const { db, files } = env.deps;
  const sourceUri = await writeFakePhoto(env.srcDir, 'pending-retake.jpg');
  const input = { sourceUri, captureSource: 'camera' as const, width: 10, height: 10 };
  const old = await submitPhoto(env.deps, { ...input, clientOpId: 'retake-old' });
  await db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [old.mealId]);
  await db.execAsync(`CREATE TRIGGER interrupt_retake BEFORE UPDATE OF status ON retake_operations
    WHEN NEW.status='completed' BEGIN SELECT RAISE(ABORT, 'fixture interruption'); END;`);
  env.clock.t += 60_000;
  const replacement = await submitPhoto(env.deps, { ...input, clientOpId: 'retake-new', retake: { oldMealId: old.mealId, mealType: null } });
  const path = (await db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE meal_id=?', [replacement.mealId]))!.relative_path;
  await files.remove(thumbRelativePath(path));
  await db.execAsync('DROP TRIGGER interrupt_retake');
  await render(<App />);
  await waitFor(() => expect(snapshot()?.meals).toHaveLength(2));
  await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
  await fireEvent.press((await screen.findAllByRole('button', { name: /查看餐食详情/ }))[0]!);
  expect(await screen.findByText(/重新拍摄尚未完成.*原记录已保留/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '重试完成重新拍摄' }));
  await screen.findByText(/新照片文件不完整/);
  await waitFor(() => expect(screen.getByRole('button', { name: '保留两条记录' }).props.accessibilityState.disabled).toBe(false));
  if (recoveryWins) {
    await files.copyIn(sourceUri, thumbRelativePath(path));
    await recoverRetakes(env.deps);
  }
  await fireEvent.press(screen.getByRole('button', { name: '保留两条记录' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '保留两条记录' })).toBeNull());
  if (recoveryWins) {
    expect(await screen.findByText(/原记录已不在列表中，无法再保留两条/)).toBeTruthy();
  }
  expect(await db.getFirstAsync('SELECT last_error FROM retake_operations')).toEqual({ last_error: recoveryWins ? null : 'kept_both' });
  expect(await db.getFirstAsync('SELECT COUNT(*) n FROM meals WHERE deleted_at IS NULL')).toEqual({ n: recoveryWins ? 1 : 2 });
  expect(await files.exists(path)).toBe(true);
  expect(env.calls).toHaveLength(0);
});

test('a current-day add returns from a historical home view and saves once despite repeated taps', async () => {
  await pickerPhoto();
  await startFromPlus(photoDay);
  await screen.findAllByText('米饭');
  const db = env.deps.db;
  const run = db.runAsync.bind(db);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const writes = jest.spyOn(db, 'runAsync').mockImplementation(async (sql, params) => {
    if (sql.startsWith('UPDATE meals SET meal_type=')) await gate;
    return run(sql, params);
  });
  try {
    await fireEvent.press(screen.getByRole('radio', { name: '照片 1 ½ 份' }));
    await screen.findByRole('radio', { name: '照片 1 ½ 份', checked: true });
    const button = screen.getByRole('button', { name: '完成记录' });
    await act(async () => { await Promise.all([fireEvent.press(button), fireEvent.press(button)]); });
    expect(screen.queryByRole('button', { name: '饮食' })).toBeNull();
    expect(writes.mock.calls.filter(([sql]) => sql.startsWith('UPDATE meals SET meal_type='))).toHaveLength(1);
    await act(() => release());
    await waitFor(() => expect(snapshot()?.total?.kcal).toBe(97.5));
    expect(await persisted()).toMatchObject({ statistics_date: today, revision: 2 });
    expect(await db.getFirstAsync('SELECT COUNT(*) n FROM meals')).toEqual({ n: 1 });
    expect(await db.getFirstAsync("SELECT intake_ratio FROM food_items WHERE status='active'")).toEqual({ intake_ratio: 0.5 });
    expect(env.calls).toHaveLength(1);
  } finally {
    release();
    writes.mockRestore();
  }
});

test('leaving the result during a slot write lets it commit without popping the new screen', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('米饭');
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));

  const db = env.deps.db;
  const run = db.runAsync.bind(db);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const writes = jest.spyOn(db, 'runAsync').mockImplementation(async (sql, params) => {
    if (sql.startsWith('UPDATE meals SET meal_type=')) await gate;
    return run(sql, params);
  });
  try {
    await complete();
    await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
    await fireEvent.press(await screen.findByRole('button', { name: '饮食' }));
    expect(await screen.findByRole('header', { name: '饮食' })).toBeTruthy();
    await act(() => release());
    await waitFor(async () => expect(await db.getFirstAsync('SELECT meal_type FROM meals')).toEqual({ meal_type: '晚餐' }));
    expect(await screen.findByText('晚餐')).toBeTruthy();
    expect(screen.getByRole('header', { name: '饮食' })).toBeTruthy();
    expect(env.calls).toHaveLength(1);
  } finally {
    release();
    writes.mockRestore();
  }
});

test('SQLite write failure keeps the recognized result visible and allows a local retry', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('米饭');
  const db = env.deps.db;
  await db.execAsync("CREATE TRIGGER fail_slot BEFORE UPDATE OF meal_type ON meals BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;");
  await complete();
  expect(await screen.findByRole('alert')).toHaveTextContent('餐次保存失败，请重试。');
  expect(screen.queryByRole('button', { name: '饮食' })).toBeNull();
  expect(await persisted()).toMatchObject({ state: 'completed', revision: 2 });
  await db.execAsync('DROP TRIGGER fail_slot');
  await complete();
  await waitFor(() => expect(snapshot()?.meals).toHaveLength(1));
  expect(env.calls).toHaveLength(1);
});

test('append and correction keep the same saved meal after plus completion', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('米饭');
  await complete();
  await waitFor(() => expect(snapshot()?.meals).toHaveLength(1));
  const original = await persisted();
  const { db, now, newId, visionGateway } = env.deps;
  const edit = createMealAppend({ db, now, newId, verifiedKeyInstance: async () => visionGateway?.identity() ?? null });
  const sourceUri = await writeFakePhoto(env.srcDir, 'meal-append.jpg', 3000);
  env.clock.t += 60_000;
  await edit.queueCorrection({ intent: createRecognitionConsentIntent(), mealId: original.id, description: '这是米饭' });
  const correctionJob = (await db.getFirstAsync<{ id: string }>("SELECT id FROM ai_jobs WHERE meal_id=? AND state='queued'", [original.id]))!;
  expect(await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: correctionJob.id })).toMatchObject({ completed: 1 });
  env.clock.t += 60_000;
  const added = await appendMealPhoto(env.deps, { mealId: original.id, sourceUri, clientOpId: newId(), captureSource: 'library', width: 10, height: 10 });
  expect(env.calls).toHaveLength(2);
  await edit.authorizeRetryJob({ intent: createRecognitionConsentIntent(), jobId: added.jobId });
  expect(await runPendingJobs(env.deps, { trigger: 'manual', acceptAppendFoods: true, targetJobId: added.jobId })).toMatchObject({ completed: 1 });
  expect(await db.getAllAsync('SELECT id FROM meals')).toEqual([{ id: original.id }]);
  expect(await db.getAllAsync('SELECT meal_id FROM meal_photos')).toEqual([{ meal_id: original.id }, { meal_id: original.id }]);
  expect(await db.getAllAsync('SELECT DISTINCT meal_id FROM ai_jobs')).toEqual([{ meal_id: original.id }]);
  expect(env.calls).toHaveLength(3);
});

test('evidence-only result is saved and listed without calories or active food rows', async () => {
  env.setResponder(async () => okCompletion(JSON.stringify({
    food_items: [], unreliable_image: false, shared_plate_or_portion_ambiguous: true, uncertainty_notes: [],
    excluded_items: [{ display_name: '香辣烤鱼', visual_evidence: '整鱼覆辣椒', preparation: '烤', exclusion_reason: '个人摄入不明',
      portion: { group: 'fish', region: '主盘', scope: 'shared', kind: 'mixed', size: 'large', basis: '多人共享' } }],
  })));
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('香辣烤鱼');
  await complete();
  await waitFor(() => expect(snapshot()).toMatchObject({ meals: [{ names: ['香辣烤鱼'], nutrition: null }], total: null }));
  expect(await env.deps.db.getAllAsync('SELECT status,revision FROM meals')).toEqual([{ status: 'completed', revision: 1 }]);
  expect(await env.deps.db.getAllAsync('SELECT state FROM ai_jobs')).toEqual([{ state: 'completed' }]);
  expect(await env.deps.db.getAllAsync('SELECT id FROM food_items')).toEqual([]);
  await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
  expect(await screen.findByText('已识别食物，营养未估算')).toBeTruthy();
  expect(env.calls).toHaveLength(1);
});

test.each(['library', 'camera', 'backfill', 'records-camera'] as const)('%s saves and enters the shared fullscreen recognition route', async source => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  env.setResponder(async () => { await pending; return okCompletion(VALID_RECOGNITION); });
  try {
    if (source === 'library' || source === 'backfill') await pickerPhoto();
    const uri = await writeFakePhoto(env.srcDir, 'fullscreen-camera.jpg');
    await render(<App />);
    await waitFor(() => expect(snapshot()?.statisticsDate).toBe(today));
    if (source === 'backfill' || source === 'records-camera') {
      await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
    }
    if (source === 'backfill') {
      await fireEvent.press(await screen.findByRole('button', { name: '从相册补记' }));
      await fireEvent.press(await screen.findByRole('button', { name: /^10月25日/ }));
      await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
      await fireEvent.press(screen.getByRole('button', { name: '确认补记 10月25日' }));
    } else {
      if (source === 'records-camera') expect(await screen.findByText('这一天还没有记录')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
      const camera = jest.mocked(MealCameraScreen).mock.calls.at(-1)![0];
      await act(() => source === 'library' ? camera.onLibrary() : camera.onCapture({ uri, width: 10, height: 10 }));
    }
    expect(await screen.findByText('AI 正在识别这张照片')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('重新识别这份餐食？')).toBeNull();
    await waitFor(() => expect(env.calls).toHaveLength(1));
    const meal = await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM meals');
    await fireEvent.press(screen.getByRole('button', { name: '返回首页' }));
    await act(() => home().onOpenMeal(meal!.id));
    expect(await screen.findByText('AI 正在识别这张照片')).toBeTruthy();
    expect(env.calls).toHaveLength(1);
    await act(() => release());
    expect((await screen.findAllByText('米饭')).length).toBeGreaterThan(0);
    expect(env.calls).toHaveLength(1);
  } finally { release(); }
});

test('rerun from meal menu uses the same fullscreen route and commits without a diff', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('米饭');
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  env.setResponder(async () => { await pending; return okCompletion(VALID_RECOGNITION); });
  try {
    await fireEvent.press(screen.getByRole('button', { name: '餐食更多操作' }));
    await fireEvent.press(screen.getByRole('button', { name: /^重新识别$/ }));
    expect(await screen.findByText('AI 正在识别这张照片')).toBeTruthy();
    expect(screen.queryByText('重新识别这份餐食？')).toBeNull();
    await waitFor(() => expect(env.calls).toHaveLength(2));
    await act(() => release());
    await screen.findAllByText('米饭');
    expect(screen.queryByText('待确认局部纠正')).toBeNull();
    expect(await persisted()).toMatchObject({ revision: 3, kcal_est: 195 });
  } finally { release(); }
});

test('recognized meals are deleted only from the diet page, including their photo files', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findByRole('header', { name: '识别结果' });
  const meal = await persisted();
  const thumbnail = thumbRelativePath(meal.relative_path);
  expect(await env.deps.files.exists(thumbnail)).toBe(true);

  await fireEvent.press(screen.getByRole('button', { name: '餐食更多操作' }));
  expect(await screen.findByRole('button', { name: '重新识别' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^删除/ })).toBeNull();
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭餐食操作' }).at(-1)!);
  await complete();

  await fireEvent.press(await screen.findByRole('button', { name: '饮食' }));
  await fireEvent(await screen.findByRole('button', { name: /195 kcal，查看餐食详情/ }), 'longPress');
  await fireEvent.press(screen.getByRole('button', { name: '删除' }));
  await fireEvent.press(await screen.findByRole('button', { name: '删除 1 条' }));
  await screen.findByText('这一天还没有记录');
  await fireEvent.press(screen.getByRole('button', { name: '首页' }));
  await waitFor(() => expect(snapshot()?.meals).toEqual([]));
  expect(await env.deps.db.getFirstAsync('SELECT deleted_at FROM meals WHERE id=?', [meal.id]))
    .toEqual({ deleted_at: env.clock.t });
  expect(await env.deps.files.exists(meal.relative_path)).toBe(false);
  expect(await env.deps.files.exists(thumbnail)).toBe(false);
  expect(env.calls).toHaveLength(1);
});

test('saved five-photo detail maps thumbnails through SQLite and MealRoute, including legacy and missing thumbnail', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('米饭');
  await complete();
  await waitFor(() => expect(snapshot()?.meals).toHaveLength(1));
  const original = await persisted();
  for (let i = 1; i < 5; i++) {
    const added = await appendMealPhoto(env.deps, { mealId: original.id,
      clientOpId: `thumb-${i}`, sourceUri: await writeFakePhoto(env.srcDir, `thumb-${i}.jpg`),
      captureSource: i % 2 ? 'camera' : 'library', width: 10, height: 10 });
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE id=?", [added.jobId]);
  }
  const rows = await env.deps.db.getAllAsync<{ id: string; relative_path: string }>(
    'SELECT id,relative_path FROM meal_photos WHERE meal_id=? ORDER BY created_at,id', [original.id]);
  const legacyPath = 'photos/legacy-format.png';
  await env.deps.files.copyIn(await writeFakePhoto(env.srcDir, 'legacy-format.png'), legacyPath);
  await env.deps.db.runAsync('UPDATE meal_photos SET relative_path=? WHERE id=?', [legacyPath, rows[0]!.id]);
  rows[0]!.relative_path = legacyPath;
  await env.deps.files.remove(thumbRelativePath(rows[1]!.relative_path));
  await act(() => home().onOpenMeal(original.id));
  expect(await screen.findByText('查看大图')).toBeTruthy();
  for (let i = 0; i < 5; i++) {
    expect((await screen.findByLabelText(`第 ${i + 1} 张照片缩略图`)).props.source.uri)
      .toBe(env.deps.files.toUri(thumbRelativePath(rows[i]!.relative_path)));
    await fireEvent.press(screen.getByRole('button', { name: `切换到第 ${i + 1} 张照片` }));
    expect(screen.queryByLabelText('完整餐食照片，未裁切')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
    expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe(env.deps.files.toUri(rows[i]!.relative_path));
    await fireEvent.press(screen.getByRole('button', { name: '关闭完整照片' }));
  }
  await fireEvent(screen.getByLabelText('第 2 张照片缩略图'), 'error');
  expect(screen.getByLabelText('第 2 张照片缩略图').props.source.uri).toBe(env.deps.files.toUri(rows[1]!.relative_path));
  await fireEvent.press(screen.getByRole('button', { name: '切换到第 5 张照片' }));
  await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe(env.deps.files.toUri(rows[4]!.relative_path));
  expect(env.calls).toHaveLength(1); // Only the existing fake completion; thumbnail selection sends no request.
});

test('deleting the first of two recognized photos takes the meal from 275 to 80 kcal', async () => {
  await pickerPhoto();
  await startFromPlus();
  await screen.findAllByText('米饭');
  await complete();
  await waitFor(() => expect(snapshot()?.total?.kcal).toBe(195));
  const original = await persisted();
  const { db, now, newId, visionGateway, files } = env.deps;
  const recognition = JSON.parse(VALID_RECOGNITION);
  env.setResponder(async () => okCompletion(JSON.stringify({
    ...recognition, food_items: [{ ...recognition.food_items[0], display_name: '炒杂蔬', kcal: 80, protein_g: 8, fat_g: 4, carbs_g: 3 }],
  })));
  env.clock.t += 60_000;
  const added = await appendMealPhoto(env.deps, { mealId: original.id, clientOpId: newId(),
    sourceUri: await writeFakePhoto(env.srcDir, 'mixed-vegetables.jpg', 3000), captureSource: 'library', width: 10, height: 10 });
  const edit = createMealAppend({ db, now, newId, verifiedKeyInstance: async () => visionGateway?.identity() ?? null });
  await edit.authorizeRetryJob({ intent: createRecognitionConsentIntent(), jobId: added.jobId });
  expect(await runPendingJobs(env.deps, { trigger: 'manual', acceptAppendFoods: true, targetJobId: added.jobId })).toMatchObject({ completed: 1 });
  expect((await createRecordsDataSource(env.deps).loadDashboard(today)).total?.kcal).toBe(275);

  await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
  await fireEvent.press(await screen.findByRole('button', { name: /275 kcal，查看餐食详情/ }));
  await fireEvent.press(await screen.findByRole('button', { name: '切换到第 1 张照片' }));
  await fireEvent.press(screen.getByRole('button', { name: '餐食更多操作' }));
  await fireEvent.press(screen.getByRole('button', { name: '删除当前照片' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^删除$/ }));

  await waitFor(() => expect(screen.queryByRole('header', { name: '删除这张餐食照片？' })).toBeNull());
  expect((await createRecordsDataSource(env.deps).loadDashboard(today)).total?.kcal).toBe(80);
  expect(await screen.findByText('炒杂蔬')).toBeTruthy();
  expect(screen.queryByText('米饭')).toBeNull();
  expect(screen.queryByRole('button', { name: '切换到第 2 张照片' })).toBeNull();
  expect(await files.exists(original.relative_path)).toBe(false);
  const remaining = await db.getFirstAsync<{ relative_path: string }>(
    'SELECT p.relative_path FROM meal_photos p JOIN ai_jobs j ON j.photo_id=p.id WHERE j.id=?', [added.jobId]);
  expect(await files.exists(remaining!.relative_path)).toBe(true);
  await fireEvent.press(await screen.findByRole('button', { name: '餐食更多操作' }));
  expect(await screen.findByRole('button', { name: '修改餐次' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^删除/ })).toBeNull();
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭餐食操作' }).at(-1)!);
  await fireEvent.press(await screen.findByRole('button', { name: '返回上一页' }));
  expect(await screen.findByRole('button', { name: /80 kcal，查看餐食详情/ })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '首页' }));
  await waitFor(() => expect(snapshot()).toMatchObject({ meals: [{ id: original.id, names: ['炒杂蔬'] }],
    total: { kcal: 80, protein: 8, fat: 4, carbs: 3 } }));
});
