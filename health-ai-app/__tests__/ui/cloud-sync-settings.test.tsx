import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { CloudSyncController, CloudSyncStatus } from '../../src/application/cloudSync.ts';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { isMaintenanceActive } from '../../src/infrastructure/maintenanceLock.ts';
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

test('本机清除与云端及设备删除使用独立确认和独立回调', async () => {
  const onClearData = jest.fn(async () => undefined);
  const onDeleteCloudData = jest.fn(async () => undefined);
  await render(<Providers><SettingsScreen managed accountEmail="a@example.com" rows={[]} keyStatus="verified" onBack={() => {}} onOpen={() => {}}
    isMaintenanceActive={isMaintenanceActive} sync={syncStub()} onClearData={onClearData} onDeleteCloudData={onDeleteCloudData} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '清除本机数据' }));
  expect(screen.getByText(/不会删除云端记录或上传删除/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '清除数据' }));
  await waitFor(() => expect(onClearData).toHaveBeenCalledTimes(1));
  expect(onDeleteCloudData).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: '删除全部云端及设备数据' }));
  expect(screen.getByText(/删除会传播到其他设备/)).toBeTruthy();
  expect(screen.getByText(/不会注销账号/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '删除云端及设备数据' }));
  await waitFor(() => expect(onDeleteCloudData).toHaveBeenCalledTimes(1));
  expect(onClearData).toHaveBeenCalledTimes(1);
});

test('云同步状态为非阻塞行，主动授权后才启动同步', async () => {
  const sync = syncStub();
  await render(<Providers><SettingsScreen managed rows={[]} keyStatus="verified" onBack={() => {}} onOpen={() => {}}
    isMaintenanceActive={isMaintenanceActive} sync={sync} /></Providers>);
  await waitFor(() => expect(sync.getStatus).toHaveBeenCalled());
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.runNow).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '云同步，待隐私授权' }));
  await waitFor(() => expect(sync.grantConsent).toHaveBeenCalledTimes(1));
  expect(sync.runNow).toHaveBeenCalledTimes(1);
});

test('隔离记录存在时设置状态明确显示有记录未同步', async () => {
  await render(<Providers><SettingsScreen managed rows={[]} keyStatus="verified" onBack={() => {}} onOpen={() => {}}
    isMaintenanceActive={isMaintenanceActive} sync={syncStub({ phase: 'error', pending: 1, lastError: 'isolated_operations', retryAfter: 0 })} /></Providers>);
  await waitFor(() => expect(screen.getByRole('button', { name: '云同步，有记录未同步' })).toBeTruthy());
});
