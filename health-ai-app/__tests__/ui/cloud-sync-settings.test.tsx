import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { CloudSyncController, CloudSyncStatus } from '../../src/application/cloudSync.ts';
import { meRows } from '../../src/config/featureFlags.ts';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { SyncSettingsScreen } from '../../src/features/me/SyncSettingsScreen.tsx';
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

test('托管设置分组清晰，云同步行只打开详情，注销和旧数据清理入口不在首页', async () => {
  const sync = syncStub();
  const openSync = jest.fn();
  await render(<Providers><SettingsScreen managed accountEmail="a@example.test" rows={meRows(false)} keyStatus="verified"
    onBack={() => {}} onOpen={() => {}} sync={sync} onOpenAccount={() => {}} onOpenGeneral={() => {}}
    onOpenSync={openSync} onSignOut={async () => {}} /></Providers>);
  expect(screen.getAllByRole('header').map(heading => heading.props.children)).toEqual(['设置', '账号', '关于']);
  expect(screen.getByRole('button', { name: '通用设置' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '权限说明' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '清除缓存' })).toBeNull();
  expect(screen.queryByRole('button', { name: '用户协议' })).toBeNull();
  expect(screen.queryByRole('button', { name: '隐私政策' })).toBeNull();
  expect(screen.getByRole('button', { name: '账号与安全' })).toBeTruthy();
  expect(screen.getAllByRole('button').at(-1)).toHaveAccessibleName('退出登录');
  for (const text of ['修改密码、退出登录与账号注销', '注销账号', '云端危险操作', '删除全部云端及设备数据', '清除本机数据']) {
    expect(screen.queryByText(text)).toBeNull();
  }
  await fireEvent.press(await screen.findByRole('button', { name: '云同步，待授权' }));
  expect(openSync).toHaveBeenCalledTimes(1);
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.runNow).not.toHaveBeenCalled();
});

test('云同步详情明确授权后才启动同步', async () => {
  const sync = syncStub();
  await render(<Providers><SyncSettingsScreen sync={sync} onBack={() => {}} /></Providers>);
  const action = await screen.findByRole('button', { name: '同意并开启同步' });
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.runNow).not.toHaveBeenCalled();
  await fireEvent.press(action);
  await waitFor(() => expect(sync.grantConsent).toHaveBeenCalledTimes(1));
  expect(sync.runNow).toHaveBeenCalledTimes(1);
});

test('隔离记录明确显示未同步，鉴权失效仅提供重新登录', async () => {
  const sync = syncStub({ phase: 'error', pending: 1, lastError: 'isolated_operations', retryAfter: 0 });
  const login = jest.fn();
  const view = await render(<Providers><SyncSettingsScreen sync={sync} onBack={() => {}} onLogin={login} /></Providers>);
  expect(await screen.findByText('有记录未同步')).toBeTruthy();
  expect(screen.getByRole('button', { name: '立即同步' })).toBeTruthy();
  await view.rerender(<Providers><SyncSettingsScreen sync={sync} accountPhase="reauth" onBack={() => {}} onLogin={login} /></Providers>);
  expect(screen.getByText('需重新登录')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '立即同步' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '联网重新登录' }));
  expect(login).toHaveBeenCalledTimes(1);
});

test('单纯断网时不显示需重新登录和联网重新登录，保留真实同步状态', async () => {
  const login = jest.fn();
  const idleSync = syncStub({ phase: 'idle', pending: 0, lastError: null, retryAfter: 0 });
  const pendingSync = syncStub({ phase: 'idle', pending: 2, lastError: null, retryAfter: 0 });
  const consentSync = syncStub({ phase: 'consent_required', pending: 0, lastError: null, retryAfter: 0 });

  const view = await render(<Providers><SyncSettingsScreen sync={idleSync} accountPhase="offline" online={false} onBack={() => {}} onLogin={login} /></Providers>);
  expect(await screen.findByText('离线')).toBeTruthy();
  expect(screen.queryByText('已同步')).toBeNull();
  expect(screen.queryByText('需重新登录')).toBeNull();
  expect(screen.queryByRole('button', { name: '联网重新登录' })).toBeNull();

  await view.rerender(<Providers><SyncSettingsScreen sync={pendingSync} accountPhase="offline" online={false} onBack={() => {}} onLogin={login} /></Providers>);
  expect(await screen.findByText('2 项待同步')).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();
  expect(screen.queryByRole('button', { name: '联网重新登录' })).toBeNull();

  await view.rerender(<Providers><SyncSettingsScreen sync={consentSync} accountPhase="offline" online={false} onBack={() => {}} onLogin={login} /></Providers>);
  expect(await screen.findByText('待授权')).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();

  await view.rerender(<Providers><SettingsScreen managed accountEmail="a@example.test" accountPhase="offline" online={false}
    rows={meRows(false)} keyStatus="none" onBack={() => {}} onOpen={() => {}} sync={idleSync} onOpenSync={() => {}} /></Providers>);
  expect(await screen.findByRole('button', { name: '云同步，离线' })).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();
});

test('健康记录已同步仍需独立确认新照片备份授权', async () => {
  const sync = syncStub({ ...status, phase: 'idle' });
  const grantConsent = jest.fn(async () => undefined);
  const photoCloud = { hasConsent: async () => false, grantConsent } as unknown as import('../../src/application/mealPhotoCloud.ts').MealPhotoCloud;
  await render(<Providers><SyncSettingsScreen sync={sync} photoCloud={photoCloud} onBack={() => {}} /></Providers>);
  const row = await screen.findByRole('button', { name: '餐食照片云备份，未开启' });
  await fireEvent.press(row);
  expect(screen.getByText(/此前保存的照片留在原设备/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '暂不开启' }));
  expect(grantConsent).not.toHaveBeenCalled();
  await fireEvent.press(row);
  await fireEvent.press(screen.getByRole('button', { name: '允许备份' }));
  await waitFor(() => expect(grantConsent).toHaveBeenCalledTimes(1));
  expect(screen.getByText('已开启')).toBeTruthy();
  expect(sync.grantConsent).not.toHaveBeenCalled();
});
