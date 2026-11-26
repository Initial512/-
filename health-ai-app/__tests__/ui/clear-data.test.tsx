import { jest, test, expect } from '@jest/globals';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GeneralSettingsScreen } from '../../src/features/me/SettingsDetails.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

test('清除缓存需要确认，取消无副作用，提交期间禁止重复操作', async () => {
  let resolve!: () => void;
  const onClearCache = jest.fn(() => new Promise<void>(done => { resolve = done; }));
  await render(<Providers><GeneralSettingsScreen onBack={() => {}} onClearCache={onClearCache} /></Providers>);
  const open = () => fireEvent.press(screen.getByRole('button', { name: '清除缓存' }));
  await open();
  expect(screen.getByRole('header', { name: '清除缓存？' })).toBeTruthy();
  expect(screen.getByText(/待同步操作与未备份照片都会保留/)).toBeTruthy();
  expect(onClearCache).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  expect(screen.queryByRole('header', { name: '清除缓存？' })).toBeNull();
  expect(onClearCache).not.toHaveBeenCalled();
  await open();
  const action = () => screen.getByRole('button', { name: '清除' });
  await fireEvent.press(action());
  expect(action().props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(action());
  expect(onClearCache).toHaveBeenCalledTimes(1);
  await act(async () => { resolve(); });
  expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
  expect(screen.getByText('缓存已清除')).toBeTruthy();
  expect(screen.queryByRole('header', { name: '清除缓存？' })).toBeNull();
});

test('清除缓存失败保留对话框，可直接重试', async () => {
  const onClearCache = jest.fn(async () => undefined).mockRejectedValueOnce(new Error('disk unavailable'));
  await render(<Providers><GeneralSettingsScreen onBack={() => {}} onClearCache={onClearCache} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '清除缓存' }));
  const confirm = () => fireEvent.press(screen.getByRole('button', { name: '清除' }));
  await confirm();
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('缓存清理未完成，请重试'));
  await confirm();
  await waitFor(() => expect(screen.getByText('缓存已清除')).toBeTruthy());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(onClearCache).toHaveBeenCalledTimes(2);
});

test('通用设置显示可清除字节，清除后刷新大小', async () => {
  let bytes = 1536;
  await render(<Providers><GeneralSettingsScreen onBack={() => {}} onCacheSize={async () => bytes}
    onClearCache={async () => { bytes = 0; }} /></Providers>);
  const row = await screen.findByRole('button', { name: '清除缓存，1.5 KB' });
  await fireEvent.press(row);
  await fireEvent.press(screen.getByRole('button', { name: '清除' }));
  expect(await screen.findByRole('button', { name: '清除缓存，0 B' })).toBeTruthy();
});
