import { afterEach, expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { Animated } from 'react-native';
import { NumberText } from '../../src/ui/qingshi/Texture.tsx';

let mockReduceMotion = false;
jest.mock('../../src/ui/moonlight/theme.tsx', () => ({
  useMoonlight: () => ({ reduceMotion: mockReduceMotion, numberFontLoaded: false }),
}));
afterEach(() => { jest.restoreAllMocks(); mockReduceMotion = false; });

test('辅助数值同步显示变化，保留小数和未知值且没有逐帧动画', async () => {
  const timing = jest.spyOn(Animated, 'timing');
  const view = await render(<NumberText value={2.2} decimals={1} animate={false} />);
  expect(screen.getByText('2.2')).toBeTruthy();
  await view.rerender(<NumberText value={6} decimals={1} animate={false} />);
  expect(screen.getByText('6.0')).toBeTruthy();
  await view.rerender(<NumberText value={null} decimals={1} animate={false} />);
  expect(screen.getByText('—')).toBeTruthy();
  expect(timing).not.toHaveBeenCalled();
});

test('系统减少动态效果时，主数值也立即显示', async () => {
  mockReduceMotion = true;
  const timing = jest.spyOn(Animated, 'timing');
  await render(<NumberText value={75} />);
  expect(screen.getByText('75')).toBeTruthy();
  expect(timing).not.toHaveBeenCalled();
});
