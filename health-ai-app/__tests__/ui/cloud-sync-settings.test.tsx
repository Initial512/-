import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { CloudSyncController, CloudSyncStatus } from '../../src/application/cloudSync.ts';
import { meRows } from '../../src/config/featureFlags.ts';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { SyncSettingsScreen } from '../../src/features/me/SyncSettingsScreen.tsx';
import { AboutScreen } from '../../src/features/me/SettingsDetails.tsx';
import { PrivacyScreen } from '../../src/features/me/StaticScreens.tsx';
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
    getStatus: jest.fn<CloudSyncController['getStatus']>(async () => value),
    grantConsent: jest.fn<CloudSyncController['grantConsent']>(async () => undefined),
    revokeConsent: jest.fn<CloudSyncController['revokeConsent']>(async () => undefined),
    runNow: jest.fn<CloudSyncController['runNow']>(async () => undefined),
  };
}
type SyncStub = ReturnType<typeof syncStub>;
const asSync = (stub: SyncStub) => stub as unknown as CloudSyncController;

test('托管设置分组清晰，云同步行只打开详情，注销和旧数据清理入口不在首页', async () => {
  const sync = syncStub();
  const openSync = jest.fn();
  await render(<Providers><SettingsScreen managed accountEmail="a@example.test" rows={meRows(false)} keyStatus="verified"
    onBack={() => {}} onOpen={() => {}} sync={asSync(sync)} onOpenAccount={() => {}} onOpenGeneral={() => {}}
    onOpenSync={openSync} onSignOut={async () => {}} /></Providers>);
  expect(screen.getAllByRole('header').map(heading => heading.props.children)).toEqual(['设置', '账号', '关于']);
  expect(screen.getByRole('button', { name: '通用设置' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '权限说明' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '清除缓存' })).toBeNull();
  expect(screen.queryByRole('button', { name: '用户协议' })).toBeNull();
  expect(screen.getByRole('button', { name: '隐私政策' })).toBeTruthy();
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

test('云同步详情只显示状态和执行控件，待授权时不能立即同步', async () => {
  const sync = syncStub();
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('待授权')).toBeTruthy();
  const action = screen.getByRole('button', { name: '立即同步' });
  expect(action).toBeDisabled();
  expect(screen.queryByRole('button', { name: '同意并开启同步' })).toBeNull();
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.runNow).not.toHaveBeenCalled();
});

test('隔离记录明确显示未同步，鉴权失效禁用立即同步', async () => {
  const sync = syncStub({ phase: 'error', pending: 1, lastError: 'isolated_operations', retryAfter: 0 });
  const view = await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('有记录未同步')).toBeTruthy();
  expect(screen.getByRole('button', { name: '立即同步' })).toBeEnabled();
  await view.rerender(<Providers><SyncSettingsScreen sync={asSync(sync)} accountPhase="reauth" onBack={() => {}} /></Providers>);
  expect(screen.getByText('需重新登录')).toBeTruthy();
  expect(screen.getByRole('button', { name: '立即同步' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: '联网重新登录' })).toBeNull();
});

test('单纯断网时不显示需重新登录和联网重新登录，保留真实同步状态', async () => {
  const idleSync = syncStub({ phase: 'idle', pending: 0, lastError: null, retryAfter: 0 });
  const pendingSync = syncStub({ phase: 'idle', pending: 2, lastError: null, retryAfter: 0 });
  const consentSync = syncStub({ phase: 'consent_required', pending: 0, lastError: null, retryAfter: 0 });

  const view = await render(<Providers><SyncSettingsScreen sync={asSync(idleSync)} accountPhase="offline" online={false} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('离线')).toBeTruthy();
  expect(screen.queryByText('已同步')).toBeNull();
  expect(screen.queryByText('需重新登录')).toBeNull();
  expect(screen.queryByRole('button', { name: '联网重新登录' })).toBeNull();

  await view.rerender(<Providers><SyncSettingsScreen sync={asSync(pendingSync)} accountPhase="offline" online={false} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('2 项待同步')).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();
  expect(screen.queryByRole('button', { name: '联网重新登录' })).toBeNull();

  await view.rerender(<Providers><SyncSettingsScreen sync={asSync(consentSync)} accountPhase="offline" online={false} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('待授权')).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();

  await view.rerender(<Providers><SettingsScreen managed accountEmail="a@example.test" accountPhase="offline" online={false}
    rows={meRows(false)} keyStatus="none" onBack={() => {}} onOpen={() => {}} sync={asSync(idleSync)} onOpenSync={() => {}} /></Providers>);
  expect(await screen.findByRole('button', { name: '云同步，离线' })).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();
});

test('健康记录已同步仍需独立确认新照片备份授权', async () => {
  const sync = syncStub({ ...status, phase: 'idle' });
  const grantConsent = jest.fn(async () => undefined);
  const setBackupEnabled = jest.fn(async (_enabled: boolean) => undefined);
  const photoCloud = { getBackupPreference: async () => 'unasked', grantConsent, setBackupEnabled } as unknown as import('../../src/application/mealPhotoCloud.ts').MealPhotoCloud;
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} photoCloud={photoCloud} onBack={() => {}} /></Providers>);
  const row = () => screen.getByRole('switch', { name: '餐食照片云备份' });
  await waitFor(() => expect(row()).toBeEnabled());
  await fireEvent(row(), 'valueChange', true);
  expect(screen.getByText(/新保存的餐食照片会备份至香港/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '暂不开启' }));
  expect(grantConsent).not.toHaveBeenCalled();
  await fireEvent(row(), 'valueChange', true);
  await fireEvent.press(screen.getByRole('button', { name: '允许备份' }));
  await waitFor(() => expect(grantConsent).toHaveBeenCalledTimes(1));
  expect(row().props.value).toBe(true);
  await fireEvent(row(), 'valueChange', false);
  expect(row().props.value).toBe(false);
  await fireEvent(row(), 'valueChange', true);
  expect(row().props.value).toBe(true);
  expect(setBackupEnabled.mock.calls).toEqual([[false], [true]]);
  expect(grantConsent).toHaveBeenCalledTimes(1);
  expect(sync.grantConsent).not.toHaveBeenCalled();
});

test('健康授权失效时，旧照片偏好不会把备份显示为开启', async () => {
  const sync = syncStub({ ...status, consentChecked: true, consentActive: false });
  const photoCloud = { getBackupPreference: async () => 'enabled' } as unknown as import('../../src/application/mealPhotoCloud.ts').MealPhotoCloud;
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} photoCloud={photoCloud} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('待授权')).toBeTruthy();
  const toggle = screen.getByRole('switch', { name: '餐食照片云备份' });
  expect(toggle.props.value).toBe(false);
  expect(toggle).toBeDisabled();
});

test('隐私页只在核对回执后征求健康和出境同意，提交成功后提供撤回', async () => {
  const unknown = syncStub({ ...status, consentChecked: false });
  const required = syncStub({ ...status, consentChecked: true, consentActive: false });
  const confirmed: CloudSyncStatus = { ...status, phase: 'idle', consentChecked: true, consentActive: true, canRevokeConsent: true };
  required.grantConsent.mockImplementation(async () => { required.getStatus.mockResolvedValue(confirmed); });
  const page = (sync: SyncStub) => <Providers><PrivacyScreen managed online sync={asSync(sync)} onBack={() => {}} /></Providers>;
  const view = await render(page(unknown));
  expect(await screen.findByText('正在检查云同步授权。')).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await view.rerender(page(required));
  const checkbox = await screen.findByRole('checkbox');
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  const confirm = () => screen.getByRole('button', { name: '单独同意传输至中国香港并开启同步' });
  expect(confirm()).toBeDisabled();
  await fireEvent.press(checkbox);
  await fireEvent.press(confirm());
  expect(required.grantConsent).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('checkbox')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '撤回云同步授权' }));
  expect(screen.getByText(/本机记录和已保存的云端数据会保留/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  expect(required.revokeConsent).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '撤回云同步授权' }));
  await fireEvent.press(screen.getByRole('button', { name: '撤回授权' }));
  expect(required.revokeConsent).toHaveBeenCalledTimes(1);
});

test('托管关于页保留用户协议，隐私政策由设置直达', async () => {
  await render(<Providers><AboutScreen onBack={() => {}} onTerms={() => {}} /></Providers>);
  expect(screen.getByRole('button', { name: '用户协议' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '隐私政策' })).toBeNull();
});
