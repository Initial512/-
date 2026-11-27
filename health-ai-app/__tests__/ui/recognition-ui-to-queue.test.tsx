/**
 * 第二轮复核：从真实 UI 入口走到真实 application / jobRunner / SQLite 的集成链路。
 * 只 mock 原生模块、相机屏和 DeepSeek fetch；MealResultScreen、MealRoute、useJobQueue、jobRunner、仓储都是真实的。
 */
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import App from '../../App.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { loadDashboard } from '../../src/infrastructure/persistence/dashboardRepository.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealCameraScreen } from '../../src/features/meals/MealCameraScreen.tsx';
import { makeEnv, okCompletion, TEST_KEY, VALID_RECOGNITION, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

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
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const body = (i: number) => JSON.stringify(env.calls[i]?.body ?? null);

beforeEach(async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockReset();
  jest.mocked(MealCameraScreen).mockClear();
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});
afterEach(() => env.cleanup());

/** 经真实 UI（记录一餐 → 相册）保存并识别第一餐，然后点「完成记录」回到首页。 */
async function recordFirstMeal(name = '米饭') {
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
  expect(body(1)).toContain('用户补充线索：这是一碗螺蛳粉');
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
  expect(body(2)).toContain('用户补充线索：这是一碗牛肉面');
  expect(body(2)).not.toContain('螺蛳粉');
  expect(env.calls).toHaveLength(3);
});

test('本地更正与补录更新营养、摄入比例和汇总，保留原识别并且不发新请求', async () => {
  const recognition = JSON.parse(VALID_RECOGNITION);
  recognition.food_items[0].display_name = '煎蛋';
  env.setResponder(async () => okCompletion(JSON.stringify(recognition)));
  const id = await recordFirstMeal('煎蛋');
  const original = await env.deps.db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE meal_id=?', [id]);
  await act(async () => home().onOpenMeal(id));
  const openPhotoEdit = async () => fireEvent.press(await screen.findByRole('button', { name: '编辑照片 1' }));
  await openPhotoEdit();
  await fireEvent.press(await screen.findByRole('button', { name: '更正煎蛋' }));
  await fireEvent.changeText(await screen.findByLabelText('食物名称'), '米饭');
  await fireEvent.changeText(screen.getByLabelText('数量或份量'), '1 碗');
  await fireEvent.press(screen.getByRole('button', { name: '保存食物' }));
  await screen.findByText('米饭');
  expect(screen.queryByText('煎蛋')).toBeNull();

  await openPhotoEdit();
  await fireEvent.press(await screen.findByRole('button', { name: '补录漏识别食物' }));
  await fireEvent.changeText(await screen.findByLabelText('食物名称'), '苹果');
  await fireEvent.changeText(screen.getByLabelText('数量或份量'), '1 个');
  await fireEvent.press(screen.getByRole('button', { name: '保存食物' }));
  await screen.findByText('苹果');
  expect(screen.getByText('未关联照片')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: '照片 1 ½ 份' }));
  await screen.findByRole('radio', { name: '照片 1 ½ 份', checked: true });
  expect(screen.getByRole('radio', { name: '未关联照片 整份', checked: true })).toBeTruthy();
  const dashboard = async () => (await loadDashboard(env.deps.db, env.clock.t, 480));
  const withApple = await dashboard();
  expect(withApple.total?.kcal).toBeCloseTo(192.14);
  expect(withApple.total).toEqual(withApple.meals[0]?.nutrition);
  expect(withApple.total?.carbs).toBeCloseTo(46.2617);

  await fireEvent.press(screen.getByRole('button', { name: '编辑未关联照片' }));
  await fireEvent.press(await screen.findByRole('button', { name: '更正苹果' }));
  await fireEvent.press(await screen.findByRole('button', { name: '从本餐移除' }));
  await waitFor(() => expect(screen.queryByText('苹果')).toBeNull());
  expect((await dashboard()).total?.kcal).toBe(97.5);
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
