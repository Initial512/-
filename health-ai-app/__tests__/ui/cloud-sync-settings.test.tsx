import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { CloudSyncController, CloudSyncStatus } from '../../src/application/cloudSync.ts';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
const status: CloudSyncStatus = { phase: 'consent_required', pending: 0, lastError: null, retryAfter: 0 };
function syncStub(value: CloudSyncStatus = status) {
  return {
    getStatus: jest.fn(async () => value), grantConsent: jest.fn(async () => undefined), runNow: jest.fn(async () => undefined),
  } as unknown as CloudSyncController;
}

test('托管设置只提供缓存清理，账号与云同步使用单行布局', async () => {
  await render(<Providers><SettingsScreen managed accountEmail="a@example.com" rows={[]} keyStatus="verified" onBack={() => {}} onOpen={() => {}}
    sync={syncStub()} onOpenAccount={() => {}} onClearCache={async () => {}} /></Providers>);
  expect(screen.getByRole('header', { name: '存储管理' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '清除缓存' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '账号与安全' })).toBeTruthy();
  expect(screen.queryByText('修改密码、退出登录与账号注销')).toBeNull();
  expect(screen.queryByText(/健康记录加密传输/)).toBeNull();
  expect(screen.queryByText('云端危险操作')).toBeNull();
  expect(screen.queryByText('删除全部云端及设备数据')).toBeNull();
});

test('云同步状态为非阻塞行，主动授权后才启动同步', async () => {
  const sync = syncStub();
  await render(<Providers><SettingsScreen managed rows={[]} keyStatus="verified" onBack={() => {}} onOpen={() => {}}
    sync={sync} /></Providers>);
  await waitFor(() => expect(sync.getStatus).toHaveBeenCalled());
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.runNow).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '云同步，待隐私授权' }));
  await waitFor(() => expect(sync.grantConsent).toHaveBeenCalledTimes(1));
  expect(sync.runNow).toHaveBeenCalledTimes(1);
});

test('隔离记录存在时设置状态明确显示有记录未同步', async () => {
  await render(<Providers><SettingsScreen managed rows={[]} keyStatus="verified" onBack={() => {}} onOpen={() => {}}
    sync={syncStub({ phase: 'error', pending: 1, lastError: 'isolated_operations', retryAfter: 0 })} /></Providers>);
  await waitFor(() => expect(screen.getByRole('button', { name: '云同步，有记录未同步' })).toBeTruthy());
});
