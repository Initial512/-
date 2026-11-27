import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { Animated, AppState, View, type AppStateStatus } from 'react-native';
import { BrandHalo } from '../../src/features/accounts/BrandHalo.tsx';
import { AI_FACES, AiOrb } from '../../src/ui/moonlight/AiOrb.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

let mockReduceMotion = false;
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('react-native/Libraries/AppState/AppState', () => ({
  __esModule: true,
  default: { isAvailable: true, currentState: 'active', addEventListener: () => ({ remove() {} }) },
}));
jest.mock('../../src/ui/moonlight/theme.tsx', () => {
  const actual = jest.requireActual<typeof import('../../src/ui/moonlight/theme.tsx')>('../../src/ui/moonlight/theme.tsx');
  return { ...actual, useMoonlight: () => ({ ...actual.useMoonlight(), reduceMotion: mockReduceMotion }) };
});

const initialState = AppState.currentState;
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const faces = () => screen.root!.queryAll(node => node.type === 'RNSVGPath').map(node => node.props.d);

beforeEach(() => {
  jest.useFakeTimers();
  AppState.currentState = 'active';
  mockReduceMotion = false;
  const timing = Animated.timing;
  jest.spyOn(Animated, 'timing').mockImplementation((value, config) => timing(value, { ...config, useNativeDriver: false }));
});

afterEach(() => {
  AppState.currentState = initialState;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('初始笑脸等待各自的随机时间，动作结束恢复笑脸，再等待下一次', async () => {
  const random = jest.spyOn(Math, 'random').mockReturnValue(0.4);
  const timeout = jest.spyOn(globalThis, 'setTimeout');
  const scene = (second: boolean) => <MoonlightProvider><View><AiOrb size={56} blink />{second ? <AiOrb size={60} blink /> : null}</View></MoonlightProvider>;
  const view = await render(scene(false));
  expect(faces()).toEqual(AI_FACES.smile);
  expect(timeout).toHaveBeenCalledWith(expect.any(Function), 6200);
  await advance(3000);
  random.mockReturnValue(0.99);
  await view.rerender(scene(true));
  expect(timeout).toHaveBeenCalledWith(expect.any(Function), 7970);
  random.mockReturnValue(0.4);

  await advance(3199);
  expect(faces()).toEqual([...AI_FACES.smile, ...AI_FACES.smile]);
  await advance(120);
  expect(faces()).toEqual([...AI_FACES.squint, ...AI_FACES.smile]);
  await advance(1000);
  expect(faces()).toEqual([...AI_FACES.smile, ...AI_FACES.smile]);
  expect(timeout).toHaveBeenCalledWith(expect.any(Function), 8400);
  await view.unmount();
});

test('退到后台、关闭表情或开启减少动态效果时清理，卸载后释放前台监听', async () => {
  const remove = jest.fn();
  let onStateChange!: (state: AppStateStatus) => void;
  const subscribe = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
    onStateChange = callback as typeof onStateChange;
    return { remove };
  });
  const changeState = (state: AppStateStatus) => act(() => {
    AppState.currentState = state;
    onStateChange(state);
  });
  const random = jest.spyOn(Math, 'random').mockReturnValue(0.4);
  const scene = (blink: boolean) => <MoonlightProvider><AiOrb size={56} blink={blink} /></MoonlightProvider>;
  const view = await render(scene(true));
  await advance(6320);
  expect(faces()).toEqual(AI_FACES.squint);
  await changeState('background');
  expect(faces()).toEqual(AI_FACES.smile);
  random.mockClear();
  await advance(20000);
  expect(random).not.toHaveBeenCalled();

  await changeState('active');
  expect(random).toHaveBeenCalledTimes(1);
  await view.rerender(scene(false));
  expect(remove).toHaveBeenCalledTimes(1);
  random.mockClear();
  await advance(20000);
  expect(random).not.toHaveBeenCalled();

  await view.rerender(scene(true));
  mockReduceMotion = true;
  await view.rerender(scene(true));
  expect(remove).toHaveBeenCalledTimes(2);
  expect(faces()).toEqual(AI_FACES.smile);
  random.mockClear();
  await advance(20000);
  expect(random).not.toHaveBeenCalled();

  mockReduceMotion = false;
  await view.rerender(scene(true));
  await view.unmount();
  expect(subscribe).toHaveBeenCalledTimes(3);
  expect(remove).toHaveBeenCalledTimes(3);
  random.mockClear();
  await advance(20000);
  expect(random).not.toHaveBeenCalled();
});

test('仍挂载的欢迎页被覆盖时停止营养素轨道和随机表情', async () => {
  const random = jest.spyOn(Math, 'random').mockReturnValue(0.4);
  const scene = (visible: boolean) => <MoonlightProvider><BrandHalo size={240} visible={visible} /></MoonlightProvider>;
  const view = await render(scene(true));
  await advance(6320);
  expect(faces()).toEqual(AI_FACES.squint);

  const timing = jest.mocked(Animated.timing);
  await view.rerender(scene(false));
  expect(faces()).toEqual(AI_FACES.smile);
  timing.mockClear();
  random.mockClear();
  await advance(70000);
  expect(timing).not.toHaveBeenCalled();
  expect(random).not.toHaveBeenCalled();

  await view.rerender(scene(true));
  expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ duration: 60000 }));
  expect(random).toHaveBeenCalledTimes(1);
  await view.unmount();
});
