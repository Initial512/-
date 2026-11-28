import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Animated, DeviceEventEmitter, Keyboard } from 'react-native';
import App from '../../App.tsx';
import { AccountContext } from '../../src/application/accounts/context.tsx';
import { askRecipeAssistant, type RecipeAskResult } from '../../src/application/recipeAssistant.ts';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { RECIPE_CATEGORIES, RECIPES } from '../../src/domain/recipes/catalog.ts';
import { saveHealthProfile } from '../../src/infrastructure/persistence/healthRepository.ts';
import { makeEnv, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../../src/application/recipeAssistant.ts', () => ({ askRecipeAssistant: jest.fn() }));
jest.mock('../../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('../../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: () => null }));

let env: TestEnv;
const ask = jest.mocked(askRecipeAssistant);
const input = () => screen.getByTestId('recipe-assistant-input');
const hidden = { includeHiddenElements: true };
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(async () => {
  env = await makeEnv();
  await saveHealthProfile(env.deps.db, {
    sex: 'male', age: 30, heightCm: 170, weightKg: 70, activity: 'moderate', goal: 'maintain', healthScope: 'general',
  }, null, env.clock.t);
  await env.deps.keys.save('synthetic-ui-test-key-value');
  await env.deps.keys.markVerified(env.clock.t);
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});

afterEach(() => {
  jest.restoreAllMocks();
  env.cleanup();
});

test('切换底栏页面时收起；重选当前页与键盘变化时保留面板', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: '食谱' }));
  await fireEvent.press(button('AI 推荐食谱'));
  await fireEvent.changeText(input(), '晚餐草稿');
  await act(() => {
    const endCoordinates = { screenX: 0, screenY: 544, width: 390, height: 300 };
    DeviceEventEmitter.emit('keyboardWillShow', { endCoordinates });
    DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates });
  });
  expect(input().props.value).toBe('晚餐草稿');
  await act(() => {
    const endCoordinates = { screenX: 0, screenY: 844, width: 390, height: 0 };
    DeviceEventEmitter.emit('keyboardWillHide', { endCoordinates });
    DeviceEventEmitter.emit('keyboardDidHide', { endCoordinates });
  });
  await fireEvent.press(button('食谱'));
  expect(input().props.value).toBe('晚餐草稿');
  expect(dismiss).not.toHaveBeenCalled();

  await fireEvent.press(button('首页'));
  expect(dismiss).toHaveBeenCalledTimes(1);
  await fireEvent.press(button('食谱'));
  expect(screen.queryByTestId('recipe-assistant-input', hidden)).toBeNull();
  await fireEvent.press(button('AI 推荐食谱'));
  expect(input().props.value).toBe('晚餐草稿');
  expect(ask).not.toHaveBeenCalled();
});

test('从推荐卡进入详情时暂停显示，返回后恢复原对话、推荐和草稿', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  const egg = RECIPES.find(recipe => recipe.name === '炒滑蛋')!;
  const cucumber = RECIPES.find(recipe => recipe.name === '凉拌黄瓜')!;
  let finish!: (result: RecipeAskResult) => void;
  ask.mockResolvedValueOnce({ kind: 'ok', answer: { reply: '先试试这两道。', picks: [
    { id: egg.id, reason: '做法简单' }, { id: cucumber.id, reason: '清爽开胃' },
  ] } })
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: '食谱' }));
  await fireEvent.press(button('AI 推荐食谱'));
  await fireEvent.changeText(input(), '推荐一道快手菜');
  await fireEvent.press(button('发送'));
  const recipe = await screen.findByRole('button', { name: '炒滑蛋，做法简单' });
  await fireEvent.changeText(input(), '今晚吃什么');
  await fireEvent.press(button('发送'));
  await fireEvent.changeText(input(), '下一个问题的草稿');
  expect(screen.getByTestId('thinking-wave', hidden)).toBeTruthy();

  await fireEvent.press(recipe);
  expect(screen.getByRole('header', { name: '炒滑蛋' })).toBeTruthy();
  expect(screen.queryByTestId('recipe-assistant-input', hidden)).toBeNull();
  expect(screen.queryByTestId('recipe-assistant-chat', hidden)).toBeNull();
  expect(screen.queryByTestId('thinking-wave', hidden)).toBeNull();
  expect(dismiss).toHaveBeenCalledTimes(1);
  const signal = ask.mock.calls[1]![3];
  expect(signal?.aborted).toBe(false);
  await act(async () => { finish({ kind: 'ok', answer: { reply: '可以做炒滑蛋。', picks: [] } }); });

  await fireEvent.press(button('返回上一页'));
  await waitFor(() => expect(screen.queryByRole('header', { name: '炒滑蛋' })).toBeNull());
  expect(input().props.value).toBe('下一个问题的草稿');
  expect(screen.getByText('今晚吃什么')).toBeTruthy();
  expect(screen.getByText('可以做炒滑蛋。')).toBeTruthy();
  expect(ask.mock.calls.map(([, , question]) => question)).toEqual(['推荐一道快手菜', '今晚吃什么']);

  await fireEvent.press(button('凉拌黄瓜，清爽开胃'));
  expect(screen.getByRole('header', { name: '凉拌黄瓜' })).toBeTruthy();
  await fireEvent.press(button('返回上一页'));
  await waitFor(() => expect(screen.queryByRole('header', { name: '凉拌黄瓜' })).toBeNull());
  expect(input().props.value).toBe('下一个问题的草稿');
  ask.mockResolvedValueOnce({ kind: 'ok', answer: { reply: '可以少放一点盐。', picks: [] } });
  await fireEvent.press(button('发送'));
  expect(await screen.findByLabelText('可以少放一点盐。')).toBeTruthy();
  expect(ask.mock.calls[2]![1].map(exchange => exchange.question)).toEqual(['推荐一道快手菜', '今晚吃什么']);
  expect(ask.mock.calls.map(([, , question]) => question)).toEqual(['推荐一道快手菜', '今晚吃什么', '下一个问题的草稿']);
});

test('账号页覆盖主应用时卸载 AI 入口，返回后仍可恢复草稿', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  const open = jest.fn();
  const app = (appVisible: boolean) => <AccountContext.Provider value={{ open, user: null, appVisible }}><App /></AccountContext.Provider>;
  const view = await render(app(true));
  await fireEvent.press(await screen.findByRole('button', { name: '食谱' }));
  await fireEvent.press(button('AI 推荐食谱'));
  await fireEvent.changeText(input(), '账号页返回后的草稿');

  await view.rerender(app(false));
  expect(screen.queryByTestId('recipe-assistant-input', hidden)).toBeNull();
  expect(screen.queryByRole('button', { name: 'AI 推荐食谱', ...hidden })).toBeNull();
  expect(dismiss).toHaveBeenCalledTimes(1);

  await view.rerender(app(true));
  expect(screen.queryByTestId('recipe-assistant-input', hidden)).toBeNull();
  await fireEvent.press(button('AI 推荐食谱'));
  expect(input().props.value).toBe('账号页返回后的草稿');
  expect(ask).not.toHaveBeenCalled();
});

test('连续切换首页、饮食、食谱与我的及进出食谱详情时，分类栏连续显示并保留选中和横向滚动位置', async () => {
  const springSpy = jest.spyOn(Animated, 'spring');
  const chipLabels = ['全部', ...RECIPE_CATEGORIES.map(c => c.label)];
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: '食谱' }));

  // 首次完成所有分类芯片测量，然后选中靠后的「素菜」并横向滚动分类栏。
  let x = 20;
  for (const label of chipLabels) {
    const width = label.length * 16 + 28;
    await fireEvent(button(`类别：${label}`), 'layout', { nativeEvent: { layout: { x, y: 6, width, height: 36 } } });
    x += width + 8;
  }
  await fireEvent.press(button('类别：素菜'));
  await fireEvent.scroll(screen.getByTestId('recipe-category-scroll'), {
    nativeEvent: { contentOffset: { x: 180, y: 0 }, contentSize: { width: 900, height: 54 }, layoutMeasurement: { width: 390, height: 54 } },
  });

  // 连续在首页、饮食、我的与食谱间切换：每次回到食谱页首帧即完整显示分类栏、保留选中与滚动位置、不播放分类初始化弹簧动画。
  for (const otherTab of ['首页', '饮食', '我的'] as const) {
    await fireEvent.press(button(otherTab));
    springSpy.mockClear();
    await fireEvent.press(button('食谱'));
    expect(screen.getByTestId('recipe-categories')).toBeVisible();
    expect(screen.getByTestId('category-pill', hidden)).toBeTruthy();
    expect(button('类别：素菜').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('recipe-category-scroll').props.contentOffset).toEqual({ x: 180, y: 0 });
    // 只允许底部 tab 栏本身滑动（1 次 spring），食谱分类胶囊不重播初始化动画（不会额外 +2 次）。
    expect(springSpy.mock.calls.length).toBeLessThanOrEqual(1);
  }

  // 进入食谱详情并返回：分类栏保持连续挂载与显示，选中项与滚动位置不变。
  const pillBeforeDetail = screen.getByTestId('category-pill', hidden);
  const firstVeg = RECIPES.find(r => r.category === 'vegetable_dish')!;
  await fireEvent.press(button(`${firstVeg.name}，素菜`));
  expect(screen.getByRole('header', { name: firstVeg.name })).toBeTruthy();
  springSpy.mockClear();
  await fireEvent.press(button('返回上一页'));
  await waitFor(() => expect(screen.queryByRole('header', { name: firstVeg.name })).toBeNull());
  expect(screen.getByTestId('recipe-categories')).toBeVisible();
  expect(screen.getByTestId('category-pill', hidden)).toBe(pillBeforeDetail);
  expect(button('类别：素菜').props.accessibilityState.selected).toBe(true);
  expect(springSpy).not.toHaveBeenCalled();
});
