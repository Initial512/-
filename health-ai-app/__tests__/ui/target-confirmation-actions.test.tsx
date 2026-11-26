import { afterEach, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { colors } from '../../src/ui/qingshi/index.tsx';
import { OnboardingScaffold } from '../../src/features/health/OnboardingUI.tsx';
import { TargetConfirmationActions } from '../../src/features/health/TargetConfirmationActions.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: 'light' } }));
const original = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
afterEach(() => Dimensions.set(original));

for (const size of [
  { width: 390, height: 844, fontScale: 1, lines: 1 },
  { width: 320, height: 568, fontScale: 2, lines: 3 },
  { width: 240, height: 480, fontScale: 2.5, lines: 4 },
]) test(`confirmation actions retain equal measured dimensions and scrollable safe area at ${size.width}dp / font ${size.fontScale}`, async () => {
  const dimensions = { ...size, scale: 1 };
  Dimensions.set({ window: dimensions, screen: dimensions });
  const onBack = jest.fn();
  const onConfirm = jest.fn();
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: size.width, height: size.height }, insets: { top: 24, bottom: 34, left: 0, right: 0 } }}>
    <MoonlightProvider><OnboardingScaffold title="确认营养目标" scrollFooter footer={<TargetConfirmationActions busy={false} confirmDisabled={false} onBack={onBack} onConfirm={onConfirm} />}>
      <Text>每日目标</Text>
    </OnboardingScaffold></MoonlightProvider>
  </SafeAreaProvider>);
  const scroll = screen.getByTestId('onboarding-scroll-content');
  const footer = within(scroll).getByTestId('onboarding-scroll-footer');
  expect(StyleSheet.flatten(scroll.props.contentContainerStyle).flexGrow).toBe(1);
  expect(StyleSheet.flatten(footer.props.style).paddingBottom).toBe(34);
  const backLabel = '返回修改资料';
  const confirmLabel = '确认并启用这份目标';
  await fireEvent(screen.getByText(backLabel), 'textLayout', { nativeEvent: { lines: Array.from({ length: size.lines }, () => ({ height: 24 * size.fontScale })) } });
  await fireEvent(screen.getByText(confirmLabel), 'textLayout', { nativeEvent: { lines: [{ height: 24 * size.fontScale }] } });
  const back = within(footer).getByRole('button', { name: backLabel });
  const confirm = within(footer).getByRole('button', { name: confirmLabel });
  const backStyle = StyleSheet.flatten(back.props.style);
  const confirmStyle = StyleSheet.flatten(confirm.props.style);
  expect(backStyle.width).toBe('100%');
  expect(confirmStyle.width).toBe(backStyle.width);
  expect(backStyle.minHeight).toBe(Math.max(54, 24 * size.fontScale * size.lines + 26));
  expect(confirmStyle.minHeight).toBe(backStyle.minHeight);
  expect(confirmStyle.borderRadius).toBe(backStyle.borderRadius);
  expect(backStyle.backgroundColor).toBe('#FFFFFF');
  expect(confirmStyle.backgroundColor).toBe(colors.text);
  expect(StyleSheet.flatten(screen.getByText(backLabel).props.style).color).toBe(colors.text);
  expect(StyleSheet.flatten(screen.getByTestId('target-confirmation-actions').props.style).gap).toBe(14);
  await fireEvent.press(back);
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();
  await fireEvent.press(confirm);
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test('confirmation busy state disables both independent actions', async () => {
  const onBack = jest.fn(); const onConfirm = jest.fn();
  await render(<MoonlightProvider><TargetConfirmationActions busy confirmDisabled={false} onBack={onBack} onConfirm={onConfirm} /></MoonlightProvider>);
  await fireEvent.press(screen.getByRole('button', { name: '返回修改资料' }));
  await fireEvent.press(screen.getByRole('button', { name: '正在确认…' }));
  expect(onBack).not.toHaveBeenCalled();
  expect(onConfirm).not.toHaveBeenCalled();
});
