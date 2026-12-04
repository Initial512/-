import { afterEach, expect, jest, test } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { useTransitionProgress } from '../../src/ui/motion/transition.android.ts';

afterEach(() => { jest.restoreAllMocks(); });

const rates = [60, 90, 120];
const durations = [250, 260];
test.each(rates.flatMap(hz => durations.map(duration => ({ hz, duration }))))(
  'Android timing advances on every $hz Hz timestamp for $duration ms',
  async ({ hz, duration }) => {
    // Drive the real timing animation with explicit timestamps in the Jest runtime.
    let timestamp = 1000;
    const frames: FrameRequestCallback[] = [];
    jest.spyOn(performance, 'now').mockImplementation(() => timestamp);
    jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => frames.push(callback));
    const frameAt = (time: number) => {
      timestamp = time;
      for (const frame of frames.splice(0)) frame(time);
    };
    const { result } = await renderHook(() => useTransitionProgress(0));
    const progress = result.current;
    const interval = 1000 / hz;

    for (const toValue of [1, 0]) {
      const start = timestamp;
      const finish = jest.fn();
      progress.animate({ toValue, duration, easing: toValue ? 'out' : 'in' }, finish);
      let previous = 1 - toValue;
      for (let frame = 1; frame * interval < duration - 1e-9; frame++) {
        const elapsed = frame * interval;
        frameAt(start + elapsed);
        const current = progress.value.get();
        const fraction = elapsed / duration;
        expect(current).toBeCloseTo(toValue ? 1 - (1 - fraction) ** 3 : 1 - fraction ** 3, 8);
        expect(Math.abs(current - toValue)).toBeLessThan(Math.abs(previous - toValue));
        previous = current;
      }
      expect(finish).not.toHaveBeenCalled();
      await act(async () => { frameAt(start + duration); });
      expect(progress.value.get()).toBe(toValue);
      expect(finish).toHaveBeenCalledTimes(1);
    }
  },
);

test('an exit completion queued on the UI thread cannot dismiss a reopened view', async () => {
  const { result } = await renderHook(() => useTransitionProgress(0));
  const onExit = jest.fn();
  await act(async () => {
    result.current.animate({ toValue: 0, duration: 260, easing: 'in' }, onExit);
    result.current.setValue(1);
  });
  expect(onExit).not.toHaveBeenCalled();
  expect(result.current.value.get()).toBe(1);
});
