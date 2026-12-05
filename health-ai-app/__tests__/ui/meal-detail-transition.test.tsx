import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, BackHandler, Dimensions, StyleSheet } from 'react-native';
import App from '../../App.tsx';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { MealCameraScreen } from '../../src/features/meals/MealCameraScreen.tsx';
import { makeEnv, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('../../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));
jest.mock('../../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);

let env: TestEnv;
const historyDay = '10月26日 周一';
const detailTitle = '餐食详情';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(async () => {
  env = await makeEnv();
  await env.deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
  const capturedAtUtc = env.clock.t;
  env.clock.t += 86_400_000;
  await submitPhoto(env.deps, { clientOpId: 'history', sourceUri: await writeFakePhoto(env.srcDir, 'history.jpg'),
    captureSource: 'camera', width: 10, height: 10, capturedAtUtc });
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  env.cleanup();
});

async function startApp(reduceMotion: boolean) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  const listen = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  const originalTiming = Animated.timing;
  const timing = jest.spyOn(Animated, 'timing').mockImplementation((value, config) =>
    originalTiming(value, config.duration === 250 ? { ...config, useNativeDriver: false } : config));
  await render(<App />);
  await screen.findByRole('header', { name: '今天' });
  const back = listen.mock.calls.find(([event]) => event === 'hardwareBackPress')![1];
  return {
    back: () => back({ type: 'hardwareBackPress', timeStamp: 0 }),
    slides: () => timing.mock.calls.map(([, config]) => config).filter(config => config.duration === 250),
  };
}

const findDetail = () => screen.findByRole('header', { name: detailTitle });
const hiddenDetail = () => screen.queryByRole('header', { name: detailTitle, includeHiddenElements: true });

function pageLayer(element: ReturnType<typeof button>) {
  let node = element.parent;
  while (node && !StyleSheet.flatten(node.props.style)?.transform?.some((entry: object) => 'translateX' in entry)) node = node.parent;
  expect(node).not.toBeNull();
  return node!;
}

function translateX(layer: ReturnType<typeof pageLayer>) {
  return StyleSheet.flatten(layer.props.style).transform[0].translateX;
}

async function selectRecord(tab: '首页' | '饮食') {
  const name = tab === '首页' ? /^查看最近一餐/ : /查看餐食详情$/;
  if (tab === '首页') await fireEvent.press(await screen.findByRole('button', { name: `${historyDay}，有记录` }));
  else {
    await fireEvent.press(button(tab));
    await fireEvent.press(button('前一天'));
  }
  await screen.findByRole('button', { name });
  return name;
}

test.each(['首页', '饮食'] as const)('%s 的历史餐食详情与设置使用相同整页横向进出场，退场立即交还触摸和返回', async tab => {
  const { slides, back } = await startApp(false);
  jest.useFakeTimers();

  await fireEvent.press(button('我的'));
  await fireEvent.press(button('设置'));
  const startX = Dimensions.get('window').width;
  const settings = pageLayer(screen.getByRole('header', { name: '设置' }));
  expect(translateX(settings)).toBe(startX);
  await advance(282);
  expect(translateX(settings)).toBe(0);
  await fireEvent.press(button('返回我的'));
  await advance(112);
  const settingsExitX = translateX(settings);
  expect(settingsExitX).toBeGreaterThan(0);
  expect(settingsExitX).toBeLessThan(startX);
  await advance(170);
  const settingsSlides = slides();
  expect(settingsSlides.map(config => config.toValue)).toEqual([1, 0]);

  await fireEvent.press(button('首页'));
  const rowName = await selectRecord(tab);
  const row = button(rowName);
  const tabs = screen.getByTestId('tab-row');
  await fireEvent.press(row);
  const detail = pageLayer(button('返回上一页'));
  expect(translateX(detail)).toBe(startX);
  await findDetail();
  expect(screen.queryByTestId('tab-row')).toBeNull();
  expect(screen.getByTestId('tab-row', { includeHiddenElements: true })).toBe(tabs);
  expect(screen.queryByRole('button', { name: rowName })).toBeNull();
  await advance(282);
  expect(translateX(detail)).toBe(0);

  if (tab === '首页') await fireEvent.press(button('返回上一页'));
  else await act(() => { expect(back()).toBe(true); });
  expect(screen.queryByRole('header', { name: detailTitle })).toBeNull();
  expect(hiddenDetail()).toBeTruthy();
  expect(detail.props).toMatchObject({ pointerEvents: 'none', accessibilityElementsHidden: true });
  expect(screen.getByTestId('tab-row')).toBe(tabs);
  expect(button(rowName)).toBe(row);
  await advance(112);
  expect(translateX(detail)).toBeGreaterThan(0);
  expect(translateX(detail)).toBeLessThan(startX);
  expect(slides().slice(-2)).toEqual(settingsSlides);

  if (tab === '首页') {
    expect(screen.getByRole('header', { name: historyDay })).toBeTruthy();
    await act(() => { expect(back()).toBe(false); });
  } else {
    expect(button('选择日期').props.accessibilityValue.text).toBe(historyDay);
    await fireEvent(row, 'longPress');
    expect(screen.getByText('已选 1 条')).toBeTruthy();
    await act(() => { expect(back()).toBe(true); });
    expect(screen.queryByText('已选 1 条')).toBeNull();
  }
  expect(hiddenDetail()).toBeTruthy();

  await fireEvent.press(button(rowName));
  await advance(282);
  expect(pageLayer(screen.getByRole('header', { name: detailTitle }))).toBe(detail);
  if (tab === '首页') await act(() => { expect(back()).toBe(true); });
  else await fireEvent.press(button('返回上一页'));
  await advance(282);
  expect(hiddenDetail()).toBeNull();
  expect(screen.getByTestId('tab-row')).toBe(tabs);
  expect(button(rowName)).toBeTruthy();

  if (tab === '饮食') {
    await fireEvent.press(button(rowName));
    await findDetail();
    await fireEvent.press(button('返回上一页'));
    expect(hiddenDetail()).toBeTruthy();
    await fireEvent.press(button('前一天'));
    expect(button('选择日期').props.accessibilityValue.text).toBe('10月25日 周日');
    expect(hiddenDetail()).toBeNull();
    expect(screen.getByTestId('tab-row')).toBe(tabs);
  }
});

test.each(['首页', '饮食'] as const)('%s 的餐食详情遵循减少动态效果，返回立即卸载详情', async tab => {
  const { slides, back } = await startApp(true);
  const rowName = await selectRecord(tab);
  const tabs = screen.getByTestId('tab-row');
  await fireEvent.press(button(rowName));
  expect(translateX(pageLayer(await findDetail()))).toBe(0);
  if (tab === '首页') await fireEvent.press(button('返回上一页'));
  else await act(() => { expect(back()).toBe(true); });
  expect(hiddenDetail()).toBeNull();
  expect(slides()).toEqual([]);
  expect(screen.getByTestId('tab-row')).toBe(tabs);
  expect(button(rowName)).toBeTruthy();
});

test('首页退场中打开另一餐时丢弃旧详情层', async () => {
  await submitPhoto(env.deps, { clientOpId: 'second-meal', sourceUri: await writeFakePhoto(env.srcDir, 'second.jpg'),
    captureSource: 'camera', width: 10, height: 10, capturedAtUtc: env.clock.t - 86_400_000 + 60_000 });
  await startApp(false);
  jest.useFakeTimers();
  const firstRow = await selectRecord('首页');
  const tabs = screen.getByTestId('tab-row');
  await fireEvent.press(button(firstRow));
  await findDetail();
  await advance(282);
  await fireEvent.press(button('返回上一页'));
  expect(hiddenDetail()).toBeTruthy();

  await fireEvent.press(button(/^查看餐食，/));
  await findDetail();
  expect(screen.getAllByRole('button', { name: '返回上一页', includeHiddenElements: true })).toHaveLength(1);
  await fireEvent.press(button('返回上一页'));
  await advance(282);
  expect(hiddenDetail()).toBeNull();
  expect(screen.getByTestId('tab-row')).toBe(tabs);
});

test('拍照保存后的识别结果和返回沿用原转场', async () => {
  env.enableAi();
  const uri = await writeFakePhoto(env.srcDir, 'camera.jpg');
  const { slides } = await startApp(false);
  await fireEvent.press(button('记录一餐'));
  await act(() => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onCapture({ uri, width: 10, height: 10 }));
  await screen.findByRole('header', { name: '识别结果' });
  expect(screen.queryByTestId('tab-row', { includeHiddenElements: true })).toBeNull();
  await fireEvent.press(button('返回上一页'));
  expect(screen.queryByRole('header', { name: '识别结果', includeHiddenElements: true })).toBeNull();
  expect(screen.getByRole('header', { name: '今天' })).toBeTruthy();
  expect(slides()).toEqual([]);
});
