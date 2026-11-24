import { isMaintenanceActive, withMaintenance } from '../../src/infrastructure/maintenanceLock.ts';
import { jest, test, expect } from '@jest/globals';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><MoonlightProvider>{children}</MoonlightProvider></SafeAreaProvider>;
}
test('persistent destructive button requires confirmation; cancel does not clear; repeated use and busy feedback', async () => {
  let resolve!: () => void;
  const onClearData = jest.fn(() => new Promise<void>(done => { resolve = done; }));
  await render(<Providers><SettingsScreen isMaintenanceActive={isMaintenanceActive} rows={['aiKey', 'privacy']} keyStatus="verified" onBack={() => {}} onOpen={() => {}} onClearData={onClearData} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '清除本机数据' }));
  expect(screen.getByText('将清除所有餐食记录与照片、目标、健康档案和设置，只保留 DeepSeek Key（及其暂停设置）。此操作不可撤销。')).toBeTruthy();
  expect(onClearData).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  expect(onClearData).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '清除本机数据' }));
  // The settings content is hidden from accessibility while the confirmation is visible.
  await fireEvent.press(screen.getByRole('button', { name: '清除数据' }));
  expect(onClearData).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: '取消' }).props.accessibilityState.disabled).toBe(true);
  resolve();
  await waitFor(() => expect(screen.queryByText('清除所有数据？')).toBeNull());
  expect(screen.getByRole('button', { name: '清除本机数据' })).toBeTruthy();
});
test('photo failure is explicit and can be retried', async () => {
  const onClearData = jest.fn(async () => { throw new Error('数据已清除，照片清理待重试；请重启应用重试'); });
  await render(<Providers><SettingsScreen isMaintenanceActive={isMaintenanceActive} rows={[]} keyStatus="paused" onBack={() => {}} onOpen={() => {}} onClearData={onClearData} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '清除本机数据' }));
  await fireEvent.press(screen.getByRole('button', { name: '清除数据' }));
  await waitFor(() => expect(screen.getByText(/数据已清除，照片清理待重试/)).toBeTruthy());
});

test('外部维护持有同一锁时取消无效，释放后可取消', async () => {
  let release!: () => void;
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  await render(<Providers><SettingsScreen isMaintenanceActive={isMaintenanceActive} rows={[]} keyStatus="paused" onBack={() => {}} onOpen={() => {}} onClearData={jest.fn(async () => undefined)} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '清除本机数据' }));
  const maintenance = withMaintenance(async () => { entered(); await gate; });
  await started;
  await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  expect(screen.getByText('清除所有数据？')).toBeTruthy();
  await act(async () => { release(); await maintenance; });
  await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  expect(screen.queryByText('清除所有数据？')).toBeNull();
});
