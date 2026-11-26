import { jest, test, expect } from '@jest/globals';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><MoonlightProvider>{children}</MoonlightProvider></SafeAreaProvider>;
}
test('清除缓存期间禁止重复操作，成功后留在设置页并反馈', async () => {
  let resolve!: () => void;
  const onClearCache = jest.fn(() => new Promise<void>(done => { resolve = done; }));
  await render(<Providers><SettingsScreen rows={['aiKey', 'privacy']} keyStatus="verified" onBack={() => {}} onOpen={() => {}} onClearCache={onClearCache} /></Providers>);
  const action = () => screen.getByRole('button', { name: '清除缓存' });
  await fireEvent.press(action());
  expect(action().props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(action());
  expect(onClearCache).toHaveBeenCalledTimes(1);
  await act(async () => { resolve(); });
  expect(screen.queryByText('缓存已清除')).toBeNull();
  expect(screen.getByRole('header', { name: '设置' })).toBeTruthy();
  expect(action().props.accessibilityState.disabled).toBe(false);
});
test('清除缓存失败可重试，成功后更新反馈', async () => {
  const onClearCache = jest.fn(async () => undefined).mockRejectedValueOnce(new Error('disk unavailable'));
  await render(<Providers><SettingsScreen rows={[]} keyStatus="paused" onBack={() => {}} onOpen={() => {}} onClearCache={onClearCache} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '清除缓存' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('缓存清理未完成，请重试'));
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  try {
    await fireEvent.press(screen.getByRole('button', { name: '清除缓存' }));
    await waitFor(() => expect(announce).toHaveBeenCalledWith('缓存已清除'));
    expect(screen.queryByText('缓存已清除')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  } finally { announce.mockRestore(); }
});
