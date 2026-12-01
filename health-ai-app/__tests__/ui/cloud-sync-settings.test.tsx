import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { CloudSyncController, CloudSyncStatus } from '../../src/application/cloudSync.ts';
import { meRows } from '../../src/config/featureFlags.ts';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { SyncSettingsScreen, useSyncStatus } from '../../src/features/me/SyncSettingsScreen.tsx';
import { AboutScreen, GeneralSettingsScreen } from '../../src/features/me/SettingsDetails.tsx';
import { PrivacyScreen } from '../../src/features/me/StaticScreens.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
const status: CloudSyncStatus = { phase: 'consent_required', pending: 0, lastError: null, retryAfter: 0, consentChecked: true, consentActive: false };
const authorized: CloudSyncStatus = { ...status, phase: 'idle', consentActive: true, photoConsentActive: true, canRevokeConsent: true };
function syncStub(value: CloudSyncStatus = status) {
  return {
    getStatus: jest.fn<CloudSyncController['getStatus']>(async () => value),
    grantConsent: jest.fn<CloudSyncController['grantConsent']>(async () => undefined),
    dismissConsentPrompt: jest.fn<CloudSyncController['dismissConsentPrompt']>(),
    revokeConsent: jest.fn<CloudSyncController['revokeConsent']>(async () => undefined),
    markConflictsRead: jest.fn<CloudSyncController['markConflictsRead']>(async () => undefined),
    runNow: jest.fn<CloudSyncController['runNow']>(async () => undefined),
  };
}
type SyncStub = ReturnType<typeof syncStub>;
const asSync = (stub: SyncStub) => stub as unknown as CloudSyncController;

test('云同步行设在通用设置，打开详情不会自动授权或同步', async () => {
  const sync = syncStub();
  const openSync = jest.fn();
  const view = await render(<Providers><SettingsScreen managed accountEmail="a@example.test" rows={meRows(false)} onBack={() => {}} onOpen={() => {}} onOpenAccount={() => {}} onOpenGeneral={() => {}} onSignOut={async () => {}} /></Providers>);
  expect(screen.getAllByRole('header').map(heading => heading.props.children)).toEqual(['设置', '账号', '关于']);
  expect(screen.getByRole('button', { name: '通用设置' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '权限说明' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '清除缓存' })).toBeNull();
  expect(screen.queryByRole('button', { name: '用户协议' })).toBeNull();
  expect(screen.getByRole('button', { name: '隐私政策' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '账号与安全' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^云同步/ })).toBeNull();
  expect(screen.getAllByRole('button').at(-1)).toHaveAccessibleName('退出登录');
  for (const text of ['修改密码、退出登录与账号注销', '注销账号', '云端危险操作', '删除全部云端及设备数据', '清除本机数据']) {
    expect(screen.queryByText(text)).toBeNull();
  }
  await view.rerender(<Providers><GeneralSettingsScreen onBack={() => {}} onClearCache={async () => {}} sync={asSync(sync)} onOpenSync={openSync} /></Providers>);
  await fireEvent.press(await screen.findByRole('button', { name: '云同步，未授权' }));
  expect(openSync).toHaveBeenCalledTimes(1);
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.runNow).not.toHaveBeenCalled();
});

test('云同步详情显示状态、立即同步和总开关，未授权时不能立即同步', async () => {
  const sync = syncStub();
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('未授权')).toBeTruthy();
  const action = screen.getByRole('button', { name: '立即同步' });
  expect(action).toBeDisabled();
  expect(screen.getByRole('switch', { name: '开启云同步' }).props.value).toBe(false);
  expect(screen.queryByText(/登录时.*授权|登录时.*同意/)).toBeNull();
  expect(screen.queryByRole('button', { name: '同意并开启同步' })).toBeNull();
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.runNow).not.toHaveBeenCalled();
});

test('云同步只展示冲突数量和云端处理结果，确认只提交点击时展示的提示', async () => {
  const shown = { count: 2, throughId: 5, generation: 1, ownerUserId: 'owner-a', datasetId: 'dataset-a' };
  const incoming = { ...shown, count: 3, throughId: 6 };
  const remaining = { ...incoming, count: 1 };
  const copy = (count: number) => `有 ${count} 条记录在多设备同步时发生冲突，已采用云端版本。`;
  const sync = syncStub({ ...authorized, conflictNotice: shown });
  await render(<Providers><GeneralSettingsScreen sync={asSync(sync)} onBack={() => {}} onClearCache={async () => {}} onOpenSync={() => {}} /></Providers>);
  expect(await screen.findByRole('button', { name: '云同步，已同步' })).toBeTruthy();
  expect(screen.queryByText(copy(2))).toBeNull();
  expect(screen.queryByRole('button', { name: '标为已读' })).toBeNull();

  jest.useFakeTimers();
  const acknowledge = Promise.withResolvers<void>();
  const view = await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  try {
    expect(await screen.findByText(copy(2))).toBeTruthy();
    expect(screen.queryByText(/owner-a|dataset-a/)).toBeNull();
    sync.markConflictsRead.mockReturnValueOnce(acknowledge.promise);
    await fireEvent.press(screen.getByRole('button', { name: '标为已读' }));
    expect(sync.markConflictsRead).toHaveBeenCalledWith(shown);
    expect(screen.getByRole('button', { name: '标为已读' })).toBeDisabled();

    sync.getStatus.mockResolvedValueOnce({ ...authorized, conflictNotice: incoming });
    await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
    expect(screen.getByText(copy(3))).toBeTruthy();
    sync.getStatus.mockResolvedValueOnce({ ...authorized, conflictNotice: remaining });
    await act(async () => { acknowledge.resolve(); });
    expect(screen.queryByText(copy(3))).toBeNull();
    expect(screen.getByText(copy(1))).toBeTruthy();
    expect(sync.markConflictsRead).toHaveBeenCalledTimes(1);

    sync.getStatus.mockResolvedValue(authorized);
    await fireEvent.press(screen.getByRole('button', { name: '标为已读' }));
    expect(sync.markConflictsRead).toHaveBeenLastCalledWith(remaining);
    expect(screen.queryByRole('button', { name: '标为已读' })).toBeNull();
    expect(sync.runNow).not.toHaveBeenCalled();
  } finally { await view.unmount(); jest.useRealTimers(); }
});

test('更换账号时旧提示立即隐藏，重开云同步页从持久状态刷新', async () => {
  const withNotice = { ...authorized, conflictNotice: { count: 1, throughId: 8, generation: 1, ownerUserId: 'owner-a', datasetId: 'dataset-a' } };
  const a = syncStub(withNotice);
  const b = syncStub(authorized);
  const renderScreen = (sync: SyncStub) => <Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>;
  const view = await render(renderScreen(a));
  expect(await screen.findByRole('button', { name: '标为已读' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '立即同步' }));
  await view.rerender(renderScreen(b));
  expect(screen.queryByRole('button', { name: '标为已读' })).toBeNull();
  await view.unmount();

  const freshRead = Promise.withResolvers<CloudSyncStatus>();
  a.getStatus.mockReturnValueOnce(freshRead.promise);
  await render(renderScreen(a));
  expect(screen.queryByRole('button', { name: '标为已读' })).toBeNull();
  await act(async () => { freshRead.resolve(withNotice); });
  expect(screen.getByRole('button', { name: '标为已读' })).toBeTruthy();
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
  expect(await screen.findByText('未授权')).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();

  expect(screen.getByRole('switch', { name: '开启云同步' })).toBeDisabled();
  await view.rerender(<Providers><GeneralSettingsScreen accountPhase="offline" online={false}
    onClearCache={async () => {}} onBack={() => {}} sync={asSync(idleSync)} onOpenSync={() => {}} /></Providers>);
  expect(await screen.findByRole('button', { name: '云同步，离线' })).toBeTruthy();
  expect(screen.queryByText('需重新登录')).toBeNull();
});

test('已获授权可立即同步，云同步总开关显示开启', async () => {
  const sync = syncStub(authorized);
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('已同步')).toBeTruthy();
  expect(screen.getAllByRole('switch')).toHaveLength(1);
  expect(screen.getByRole('switch', { name: '开启云同步' }).props.value).toBe(true);
  expect(screen.queryByText(/餐食照片/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '立即同步' }));
  expect(sync.runNow).toHaveBeenCalledTimes(1);
});

test('现网旧授权查询不可用时禁用立即同步，避免绕过服务端回执', async () => {
  const sync = syncStub({ ...status, consentChecked: false, lastError: 'request_failed' });
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('同步暂不可用')).toBeTruthy();
  expect(screen.getByRole('button', { name: '立即同步' })).toBeDisabled();
  expect(screen.getByRole('switch', { name: '开启云同步' })).toBeDisabled();
});

test('开启和重新开启需要明确确认，关闭直接撤回账号授权', async () => {
  const sync = syncStub();
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  await screen.findByText('未授权');
  const toggle = () => screen.getByRole('switch', { name: '开启云同步' });
  await fireEvent(toggle(), 'valueChange', true);
  expect(screen.getByRole('header', { name: '开启云同步？' })).toBeTruthy();
  expect(screen.queryByText(/健康记录.*餐食照片原图.*中国香港.*个人信息出境。$/)).toBeNull();
  expect(screen.queryByText(/暂不开启仍可使用本机记录/)).toBeNull();
  expect(screen.queryByRole('button', { name: '继续' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '暂不开启' }));
  expect(sync.grantConsent).not.toHaveBeenCalled();
  expect(sync.dismissConsentPrompt).toHaveBeenCalledTimes(1);
  expect(toggle().props.value).toBe(false);

  await fireEvent(toggle(), 'valueChange', true);
  const decline = screen.getByRole('button', { name: '暂不开启' });
  const confirm = screen.getByRole('button', { name: '同意并开启' });
  expect(StyleSheet.flatten(decline.props.style)).toMatchObject({ backgroundColor: '#FFFFFF', borderWidth: 1, borderRadius: 26, minHeight: 52, flexGrow: 1 });
  expect(StyleSheet.flatten(confirm.props.style)).toMatchObject({ backgroundColor: '#17243B', borderRadius: 26, minHeight: 52, flexGrow: 1 });
  expect(sync.grantConsent).not.toHaveBeenCalled();
  sync.grantConsent.mockImplementationOnce(async () => { sync.getStatus.mockResolvedValue(authorized); });
  await fireEvent.press(confirm);
  expect(sync.grantConsent).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('已同步')).toBeTruthy();
  expect(toggle().props.value).toBe(true);

  sync.revokeConsent.mockImplementationOnce(async () => { sync.getStatus.mockResolvedValue(status); });
  await fireEvent(toggle(), 'valueChange', false);
  expect(sync.revokeConsent).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('未授权')).toBeTruthy();
  expect(toggle().props.value).toBe(false);
  expect(screen.getByRole('button', { name: '立即同步' })).toBeDisabled();
  expect(screen.queryByText('撤回云同步授权？')).toBeNull();
  expect(screen.queryByText('开启云同步？')).toBeNull();
  expect(screen.getByText('关闭会撤回账号授权，已有数据会保留。')).toBeTruthy();

  await fireEvent(toggle(), 'valueChange', true);
  expect(sync.grantConsent).toHaveBeenCalledTimes(1);
  sync.grantConsent.mockImplementationOnce(async () => { sync.getStatus.mockResolvedValue(authorized); });
  await fireEvent.press(screen.getByRole('button', { name: '同意并开启' }));
  expect(sync.grantConsent).toHaveBeenCalledTimes(2);
  expect(toggle().props.value).toBe(true);
});

test('授权请求失败时仍显示未开启，并可关闭确认框继续使用', async () => {
  const sync = syncStub();
  sync.grantConsent.mockRejectedValueOnce(new Error('unavailable'));
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  await screen.findByText('未授权');
  const toggle = () => screen.getByRole('switch', { name: '开启云同步' });
  await fireEvent(toggle(), 'valueChange', true);
  expect(sync.grantConsent).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '同意并开启' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法开启云同步，请稍后重试。');
  await fireEvent.press(screen.getByRole('button', { name: '暂不开启' }));
  expect(toggle().props.value).toBe(false);
  expect(screen.getByRole('button', { name: '立即同步' })).toBeDisabled();
  expect(sync.runNow).not.toHaveBeenCalled();
});

test('仅旧设备有回执时标明范围、禁用立即同步，并保留一键撤回', async () => {
  const sync = syncStub({ ...status, canRevokeConsent: true });
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('仅旧设备授权')).toBeTruthy();
  expect(screen.getByRole('button', { name: '立即同步' })).toBeDisabled();
  const toggle = screen.getByRole('switch', { name: '开启云同步' });
  expect(toggle.props.value).toBe(true);
  sync.revokeConsent.mockImplementationOnce(async () => { sync.getStatus.mockResolvedValue(status); });
  await fireEvent(toggle, 'valueChange', false);
  expect(sync.revokeConsent).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('未授权')).toBeTruthy();
});

test('旧授权可继续同步健康记录，撤回失败时保留真实状态', async () => {
  const sync = syncStub({ ...authorized, photoConsentActive: false });
  sync.revokeConsent.mockRejectedValueOnce(new Error('unavailable'));
  await render(<Providers><SyncSettingsScreen sync={asSync(sync)} onBack={() => {}} /></Providers>);
  expect(await screen.findByText('当前授权仅涵盖健康记录。')).toBeTruthy();
  const toggle = () => screen.getByRole('switch', { name: '开启云同步' });
  expect(toggle().props.value).toBe(true);
  await fireEvent(toggle(), 'valueChange', false);
  expect(await screen.findByText('关闭云同步未完成，请重试。')).toBeTruthy();
  expect(toggle().props.value).toBe(true);
  expect(screen.getByRole('button', { name: '立即同步' })).toBeEnabled();
  expect(sync.grantConsent).not.toHaveBeenCalled();
});

test('S-07 慢查询跨周期不重叠，完成后才安排下一次读取', async () => {
  jest.useFakeTimers();
  const requests: ((value: CloudSyncStatus) => void)[] = [];
  const getStatus = jest.fn<CloudSyncController['getStatus']>(() => new Promise(resolve => requests.push(resolve)));
  const sync = asSync({ ...syncStub(), getStatus });
  const view = await renderHook(() => useSyncStatus(sync));
  try {
    expect(requests).toHaveLength(1);
    await act(async () => { await jest.advanceTimersByTimeAsync(9_000); });
    expect(requests).toHaveLength(1);
    await act(async () => { requests[0]!(authorized); await Promise.resolve(); });
    expect(view.result.current.status).toEqual(authorized);
    await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
    expect(requests).toHaveLength(2);
  } finally {
    await view.unmount();
    jest.useRealTimers();
  }
});

test('S-07 手动同步后立即刷新，动作前读取不覆盖动作后的状态', async () => {
  jest.useFakeTimers();
  const requests: ((value: CloudSyncStatus) => void)[] = [];
  const getStatus = jest.fn<CloudSyncController['getStatus']>(() => new Promise(resolve => requests.push(resolve)));
  const sync = asSync({ ...syncStub(), getStatus });
  const view = await render(<Providers><SyncSettingsScreen sync={sync} onBack={() => {}} /></Providers>);
  try {
    await act(async () => { requests[0]!(authorized); await Promise.resolve(); });
    await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
    expect(requests).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: '立即同步' }));
    expect(sync.runNow).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(3);

    await act(async () => { requests[2]!({ ...authorized, pending: 2 }); await Promise.resolve(); });
    expect(screen.getByText('2 项待同步')).toBeTruthy();
    await act(async () => { requests[1]!({ ...authorized, pending: 9 }); await Promise.resolve(); });
    expect(screen.getByText('2 项待同步')).toBeTruthy();
    expect(screen.queryByText('9 项待同步')).toBeNull();
  } finally {
    await view.unmount();
    jest.useRealTimers();
  }
});

test('S-07 旧页面和旧账号的迟到结果不覆盖当前状态', async () => {
  jest.useFakeTimers();
  const aRequests: ((value: CloudSyncStatus) => void)[] = [];
  const bRequests: ((value: CloudSyncStatus) => void)[] = [];
  const a = asSync({ ...syncStub(), getStatus: jest.fn<CloudSyncController['getStatus']>(() => new Promise(resolve => aRequests.push(resolve))) });
  const b = asSync({ ...syncStub(), getStatus: jest.fn<CloudSyncController['getStatus']>(() => new Promise(resolve => bRequests.push(resolve))) });
  const view = await renderHook(({ sync, active }: { sync: CloudSyncController; active: boolean }) => useSyncStatus(sync, undefined, undefined, active),
    { initialProps: { sync: a, active: true } });
  try {
    expect(aRequests).toHaveLength(1);
    await view.rerender({ sync: a, active: false });
    await act(async () => { aRequests[0]!({ ...authorized, pending: 9 }); await Promise.resolve(); });
    expect(view.result.current.status).toBeNull();
    await act(async () => { await jest.advanceTimersByTimeAsync(9_000); });
    expect(aRequests).toHaveLength(1);

    await view.rerender({ sync: a, active: true });
    expect(aRequests).toHaveLength(2);
    await view.rerender({ sync: b, active: true });
    expect(bRequests).toHaveLength(1);
    await act(async () => { aRequests[1]!({ ...authorized, pending: 8 }); await Promise.resolve(); });
    expect(view.result.current.status).toBeNull();
    await act(async () => { bRequests[0]!({ ...authorized, pending: 2 }); await Promise.resolve(); });
    expect(view.result.current.status?.pending).toBe(2);
  } finally {
    await view.unmount();
    jest.useRealTimers();
  }
});

test('隐私政策说明云同步路径，页面只读', async () => {
  await render(<Providers><PrivacyScreen managed onBack={() => {}} /></Providers>);
  expect(screen.getByText(/设置 → 通用设置 → 云同步/)).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.queryByRole('button', { name: '开启云同步' })).toBeNull();
  expect(screen.queryByRole('button', { name: '撤回云同步授权' })).toBeNull();
});

test('托管关于页保留用户协议，隐私政策由设置直达', async () => {
  await render(<Providers><AboutScreen onBack={() => {}} onTerms={() => {}} /></Providers>);
  expect(screen.getByRole('button', { name: '用户协议' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '隐私政策' })).toBeNull();
});
