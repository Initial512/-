import { AccountError } from '../../src/application/accounts/api.ts';
import { CURRENT_AGREEMENTS } from '../../src/application/accounts/agreements.ts';
import { MeScreen } from '../../src/features/me/StaticScreens.tsx';
import { AccountContext, useAccountEntry } from '../../src/application/accounts/context.tsx';
import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Network from 'expo-network';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { AccountScreen, type AccountActions } from '../../src/features/accounts/AccountScreen.tsx';
import { AccountBoundary } from '../../src/app/accounts/AccountBoundary.tsx';
import { accountSession, activateAccountDataset, closeAccountDataset, currentAccountDatasetDeps, initializeAccountRegistry, purgeDeletedAccountDatasets, withMaintenance } from '../../src/application/accounts/runtime.ts';
import type { Dataset, DatasetRegistry } from '../../src/application/accounts/datasets.ts';
import { withMaintenance as maintenanceLock } from '../../src/infrastructure/maintenanceLock.ts';
import { accountApiUrl } from '../../src/config/accountFlags.ts';
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => undefined, ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-network', () => ({ addNetworkStateListener: jest.fn(() => ({ remove: () => undefined })) }));
jest.mock('../../src/app/StartupFallback.tsx', () => ({ StartupFallback: () => null }));
jest.mock('../../src/config/accountFlags.ts', () => ({ accountApiUrl: jest.fn(() => '') }));
jest.mock('../../src/application/accounts/runtime.ts', () => ({
  accountSession: { state: { user: null, phase: 'signed_out' }, restore: jest.fn(), resumeRestoredSession: jest.fn(), subscribe: jest.fn(() => () => undefined), login: jest.fn(), register: jest.fn(), acceptAgreements: jest.fn(), logout: jest.fn(), changePassword: jest.fn(), deleteAccount: jest.fn() },
  initializeAccountRegistry: jest.fn(),
  closeAccountDataset: jest.fn(),
  purgeDeletedAccountDatasets: jest.fn(async () => true),
  activateAccountDataset: jest.fn(),
  currentAccountDatasetDeps: jest.fn(),
  withMaintenance: jest.fn((work: () => Promise<unknown>) => work()),
}));
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><MoonlightProvider>{children}</MoonlightProvider></SafeAreaProvider>;
}
function actions(): AccountActions {
  const done = async () => undefined;
  return { login: jest.fn(done), register: jest.fn(done), agree: jest.fn(done), change: done, remove: jest.fn(done) };
}
test('registration gates submission on matching valid passwords and consent, with independent visibility controls', async () => {
  const a = actions();
  await render(<Providers><AccountScreen initialMode="register" state={{ user: null, phase: 'signed_out' }} actions={a} synthetic onBack={() => undefined} /></Providers>);
  await fireEvent.changeText(screen.getByLabelText('邮箱'), 'synthetic-ui@example.com');
  const input = () => screen.getByLabelText('密码');
  const confirmation = () => screen.getByLabelText('确认密码');
  const register = () => screen.getByRole('button', { name: '注册' });
  expect(input().props.secureTextEntry).toBe(true);
  expect(confirmation().props.secureTextEntry).toBe(true);
  for (const field of [screen.getByLabelText('邮箱'), input(), confirmation()]) {
    expect(StyleSheet.flatten(field.props.style)).toMatchObject({ padding: 0, includeFontPadding: true });
    expect(StyleSheet.flatten(field.props.style).paddingVertical).toBeUndefined();
  }
  await fireEvent.changeText(input(), 'Synthetic-UI-Password');
  expect(register()).toBeDisabled();
  expect(StyleSheet.flatten(register().props.style)).toMatchObject({ backgroundColor: '#E3E9F0', minHeight: 56 });
  expect(screen.getByLabelText('邮箱').props.placeholderTextColor).toBe('#8795A5');
  expect(screen.getByRole('checkbox', { name: '我已阅读并同意《用户协议》和《隐私政策》' }).props.accessibilityState.checked).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: '用户协议' }));
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('checkbox', { name: '我已阅读并同意《用户协议》和《隐私政策》' }).props.accessibilityState.checked).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: '隐私政策' }));
  expect(screen.getByRole('header', { name: '隐私政策' })).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('checkbox', { name: '我已阅读并同意《用户协议》和《隐私政策》' }).props.accessibilityState.checked).toBe(false);
  expect(screen.getByLabelText('邮箱').props.value).toBe('synthetic-ui@example.com');
  expect(input().props.value).toBe('Synthetic-UI-Password');
  await fireEvent.press(screen.getByRole('button', { name: '显示密码' }));
  expect(input().props.secureTextEntry).toBe(false);
  expect(confirmation().props.secureTextEntry).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '显示确认密码' }));
  await fireEvent.press(screen.getByRole('button', { name: '隐藏密码' }));
  expect(input().props.secureTextEntry).toBe(true);
  expect(confirmation().props.secureTextEntry).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: '隐藏确认密码' }));
  await fireEvent.changeText(confirmation(), 'Different-UI-Password');
  const mismatch = () => screen.queryByText('两次输入的密码不一致');
  expect(mismatch()).toBeTruthy();
  expect(confirmation().props['aria-describedby']).toBe(mismatch()?.props.nativeID);
  expect(register()).toBeDisabled();
  await fireEvent.changeText(confirmation(), 'Synthetic-UI-Password');
  expect(mismatch()).toBeNull();
  expect(register()).toBeDisabled();
  await fireEvent.press(screen.getByRole('checkbox', { name: '我已阅读并同意《用户协议》和《隐私政策》' }));
  expect(register()).toBeEnabled();
  expect(StyleSheet.flatten(register().props.style)).toMatchObject({ backgroundColor: '#17243B', minHeight: 56 });
  await fireEvent.changeText(input(), 'short');
  expect(mismatch()).toBeTruthy();
  await fireEvent.changeText(confirmation(), 'short');
  expect(mismatch()).toBeNull();
  expect(screen.getByText('新密码至少需要 12 个字符')).toBeTruthy();
  expect(register()).toBeDisabled();
  await fireEvent.press(register());
  expect(a.register).not.toHaveBeenCalled();
  await fireEvent.changeText(input(), 'Synthetic-UI-Password');
  await fireEvent.changeText(confirmation(), 'Synthetic-UI-Password');
  await fireEvent.press(register());
  expect(a.register).toHaveBeenCalledWith('synthetic-ui@example.com', 'Synthetic-UI-Password', true);
  expect(confirmation().props.value).toBe('');
  expect(screen.queryByLabelText('邮件验证信息')).toBeNull();
});
test('signed-out screen hides email password recovery', async () => {
  await render(<Providers><AccountScreen state={{user:null,phase:'signed_out'}} actions={actions()} synthetic={false} onBack={()=>undefined}/></Providers>);
  expect(screen.queryByRole('button', { name: '忘记密码' })).toBeNull();
});
test('password change submits current/new values without retaining them in account view',async()=>{
  const a={...actions(),change:jest.fn<AccountActions['change']>(async()=>undefined)};
  await render(<Providers><AccountScreen state={{user:{id:'a',email:'b1@example.com',status:'active'},phase:'ready'}} actions={a} synthetic={false} onBack={()=>undefined}/></Providers>);
  await fireEvent.press(screen.getByRole('button',{name:'修改密码'}));await fireEvent.changeText(screen.getByLabelText('当前密码'),'Synthetic-Old-Password');
  await fireEvent.changeText(screen.getByLabelText('新密码（至少12个字符）'),'Synthetic-New-Password');await fireEvent.press(screen.getByRole('button',{name:'确认'}));
  expect(a.change).toHaveBeenCalledWith('Synthetic-Old-Password','Synthetic-New-Password');expect(screen.getByLabelText('密码').props.value).toBe('');
});
test('account deletion cancellation never submits; confirmation requires password',async()=>{
  const a=actions();await render(<Providers><AccountScreen state={{user:{id:'a',email:'b1@example.com',status:'active'},phase:'ready'}} actions={a} synthetic onBack={()=>undefined}/></Providers>);
  await fireEvent.press(screen.getByRole('button',{name:/^注销账号/}));await fireEvent.changeText(screen.getByLabelText('输入当前密码确认'),'Synthetic-Delete-Password');
  await fireEvent.press(screen.getByRole('button',{name:'继续注销'}));await fireEvent.press(screen.getByRole('button',{name:'取消'}));expect(a.remove).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button',{name:'继续注销'}));await fireEvent.press(screen.getByRole('button',{name:'注销账号'}));expect(a.remove).toHaveBeenCalledWith('Synthetic-Delete-Password');
});

test('managed profile keeps the email and shows account status only when action or context is needed', async () => {
  const settings = jest.fn();
  const user = { id: 'a', email: 'synthetic-long-account-name@accounts.example.com', status: 'active' as const };
  const page = (phase: 'ready' | 'offline' | 'reauth') => <Providers><AccountContext.Provider value={{ open: jest.fn(), user, phase }}>
    <MeScreen managed now={0} onOpen={jest.fn()} onSettings={settings} />
  </AccountContext.Provider></Providers>;
  const view = await render(page('ready'));
  expect(screen.getByText(user.email).props.numberOfLines).toBeUndefined();
  expect(screen.queryByText('轻食记账号')).toBeNull();
  expect(screen.queryByText(/账号已登录|本机记录可离线查看/)).toBeNull();
  expect(screen.queryByRole('button', {name:'账号与安全'})).toBeNull();
  expect(screen.queryByRole('button', {name:'退出登录'})).toBeNull();
  await fireEvent.press(screen.getByRole('button', {name:'设置'}));
  expect(settings).toHaveBeenCalledTimes(1);
  await view.rerender(page('offline'));
  expect(screen.queryByText('暂时离线，正在查看本机记录')).toBeNull();
  expect(screen.getByText(user.email)).toBeTruthy();
  await view.rerender(page('reauth'));
  expect(screen.queryByText('登录已失效，请在设置中重新登录')).toBeNull();
  expect(screen.getByText(user.email)).toBeTruthy();
});

test('account security shows read-only identity, password change and deletion for a ready account', async () => {
  const user = { id: 'a', email: 'person@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1800000000 } };
  await render(<Providers><AccountScreen managed state={{ user, phase: 'ready' }}
    actions={actions()} synthetic={false} onBack={jest.fn()} /></Providers>);
  expect(screen.getByRole('header', { name: '账号与安全' })).toBeTruthy();
  expect(screen.getByText('登录账号')).toBeTruthy();
  expect(screen.getByText(user.email)).toBeTruthy();
  expect(screen.queryByLabelText('邮箱')).toBeNull();
  for (const text of ['邮箱验证', '会话状态', '刷新账号状态', '退出所有设备', '退出登录', '联网重新登录']) expect(screen.queryByText(text)).toBeNull();
  expect(screen.getByRole('button', { name: '修改密码' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^注销账号/ })).toBeTruthy();
});

test('offline account offers reauthentication and its form returns to account security first', async () => {
  const back = jest.fn();
  await render(<Providers><AccountScreen managed state={{ user: {id:'a',email:'person@example.com',status:'active'}, phase:'offline' }}
    actions={actions()} synthetic={false} onBack={back} /></Providers>);
  expect(screen.queryByRole('button', { name: '修改密码' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^注销账号/ })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '联网重新登录' }));
  expect(screen.getByRole('header', { name: '联网重新登录' })).toBeTruthy();
  expect(screen.getByLabelText('邮箱').props.value).toBe('person@example.com');
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('header', { name: '账号与安全' })).toBeTruthy();
  expect(back).not.toHaveBeenCalled();
});

test('ordinary login skips agreement prompts and prevents duplicate submissions', async () => {
  const a = actions();
  let finish!: () => void;
  a.login = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  await render(<Providers><AccountScreen state={{ user: null, phase: 'signed_out' }} actions={a} synthetic={false} onBack={jest.fn()} /></Providers>);
  await fireEvent.changeText(screen.getByLabelText('邮箱'), 'person@example.com');
  await fireEvent.changeText(screen.getByLabelText('密码'), 'secret');
  const login = screen.getByRole('button', { name: '登录' });
  expect(StyleSheet.flatten(login.props.style).backgroundColor).toBe('#17243B');
  expect(screen.queryByRole('checkbox')).toBeNull();
  await fireEvent.press(login);
  await fireEvent.press(login);
  expect(a.login).toHaveBeenCalledTimes(1);
  expect(a.login).toHaveBeenCalledWith('person@example.com', 'secret', false);
  await act(async () => finish());
});

function MountedAccount() {
  const account = useAccountEntry();
  return <>
    <Text>{account?.user?.email}</Text>
    <Text>{account?.profileSetupRequired ? '需要健康建档' : ''}</Text>
    <Text accessibilityRole="button" onPress={() => account?.open('account')}>打开账号设置</Text>
    <Text accessibilityRole="button" onPress={() => { void account?.signOut?.(); }}>退出当前账号</Text>
  </>;
}

function datasetFor(user: string): Dataset {
  return { dataset_id: `dataset-${user}`, owner_user_id: user, db_name: `dataset-${user}.sqlite`, root: `datasets/${user}` };
}

function mockRegistry(dataset: Dataset) {
  const getOrCreate = jest.fn<DatasetRegistry['getOrCreate']>(async () => dataset);
  const initialize = jest.mocked(initializeAccountRegistry).mockClear();
  initialize.mockResolvedValue({ getOrCreate } as unknown as DatasetRegistry);
  jest.mocked(activateAccountDataset).mockClear();
  return { getOrCreate, initialize };
}

test('signed-out startup opens the branded welcome and keeps login and registration navigation flat', async () => {
  const user = { id: 'fresh', email: 'fresh@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1800000000 } };
  accountSession.state = { user: null, phase: 'signed_out' };
  jest.mocked(accountSession.restore).mockResolvedValue(undefined);
  const dataset = datasetFor(user.id);
  const { getOrCreate, initialize } = mockRegistry(dataset);
  let finish!: () => void;
  jest.mocked(accountSession.register).mockImplementation(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  expect(screen.getByText('拍一张照片，记下这一餐。')).toBeTruthy();
  expect(screen.queryByLabelText('邮箱')).toBeNull();
  expect(screen.queryByText(user.email)).toBeNull();
  expect(initialize).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '注册' })).toBeNull();
  const startButton = screen.getByRole('button', { name: '开始使用' });
  expect(StyleSheet.flatten(startButton.props.style).backgroundColor).toBe('#17243B');
  await fireEvent.press(startButton);
  expect(screen.getByLabelText('邮箱')).toBeTruthy();
  expect(screen.getByRole('header', { name: '欢迎回来' })).toBeTruthy();
  expect(screen.queryByRole('header', { name: '轻食记' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('还没有账号？立即注册'));
  expect(screen.getByRole('header', { name: '创建账号' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('还没有账号？立即注册'));
  await fireEvent.press(screen.getByLabelText('已有账号？直接登录'));
  expect(screen.getByRole('header', { name: '欢迎回来' })).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('还没有账号？立即注册'));
  expect(screen.getByRole('header', { name: '创建账号' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('header', { name: '欢迎回来' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('还没有账号？立即注册'));
  expect(screen.getByRole('header', { name: '创建账号' })).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('邮箱'), user.email);
  await fireEvent.changeText(screen.getByLabelText('密码'), 'Synthetic-UI-Password');
  await fireEvent.changeText(screen.getByLabelText('确认密码'), 'Synthetic-UI-Password');
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  await fireEvent.press(screen.getByRole('checkbox', { name: '我已阅读并同意《用户协议》和《隐私政策》' }));
  await fireEvent.press(screen.getByRole('button', { name: '注册' }));
  expect(screen.getByRole('header', { name: '创建账号' })).toBeTruthy();
  expect(getOrCreate).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(screen.getByText('需要健康建档')).toBeTruthy();
  expect(getOrCreate).toHaveBeenCalledWith(user.id);
  expect(activateAccountDataset).toHaveBeenCalledWith(dataset);
  expect(accountSession.register).toHaveBeenLastCalledWith(user.email, 'Synthetic-UI-Password', true);
  expect(screen.queryByText('选择本机记录')).toBeNull();
});

test('existing server account logs in without registration and failed login stays at the form', async () => {
  const user = { id: 'returning', email: 'returning@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1800000000 } };
  accountSession.state = { user: null, phase: 'signed_out' };
  const dataset = datasetFor(user.id);
  const { getOrCreate } = mockRegistry(dataset);
  jest.mocked(accountSession.register).mockClear();
  jest.mocked(accountSession.login).mockRejectedValueOnce(new Error('邮箱或密码错误')).mockImplementation(async () => {
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  expect(screen.queryByRole('button', { name: '查看隐私说明' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '开始使用' }));
  expect(screen.getByRole('header', { name: '欢迎回来' })).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('还没有账号？立即注册'));
  expect(screen.getByRole('header', { name: '创建账号' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('header', { name: '欢迎回来' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '隐私政策' }));
  expect(screen.getByRole('header', { name: '隐私政策' })).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('header', { name: '欢迎回来' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '返回' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.queryByLabelText('邮箱')).toBeNull();
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '开始使用' }));
  await fireEvent.changeText(screen.getByLabelText('邮箱'), user.email);
  const password = screen.getByLabelText('密码');
  expect(password.props.secureTextEntry).toBe(true);
  await fireEvent.changeText(password, 'Synthetic-UI-Password');
  expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(false);
  const login = () => fireEvent.press(screen.getByRole('button', { name: '登录' }));
  await login();
  expect(screen.getByRole('alert').props.children).toBe('邮箱或密码错误');
  expect(getOrCreate).not.toHaveBeenCalled();
  await login();
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(accountSession.login).toHaveBeenLastCalledWith(user.email, 'Synthetic-UI-Password', false);
  expect(accountSession.register).not.toHaveBeenCalled();
  expect(activateAccountDataset).toHaveBeenCalledWith(dataset);
  expect(screen.queryByText('选择本机记录')).toBeNull();
});

test('a restored session bypasses the welcome page and logout returns to it', async () => {
  const user = { id: 'returning', email: 'returning@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1800000000 } };
  accountSession.state = { user: null, phase: 'signed_out' };
  const dataset = datasetFor(user.id);
  const { getOrCreate } = mockRegistry(dataset);
  jest.mocked(accountSession.restore).mockImplementationOnce(async () => {
    accountSession.state = { user, phase: 'ready' };
  });
  jest.mocked(accountSession.logout).mockImplementationOnce(async () => {
    accountSession.state = { user: null, phase: 'signed_out' };
    return true;
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(screen.queryByRole('header', { name: '轻食记' })).toBeNull();
  expect(getOrCreate).toHaveBeenCalledWith(user.id);
  expect(activateAccountDataset).toHaveBeenCalledWith(dataset);
  await fireEvent.press(screen.getByRole('button', { name: '退出当前账号' }));
  expect(accountSession.logout).toHaveBeenLastCalledWith(false);
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '开始使用' })).toBeTruthy();
  expect(screen.getByLabelText('还没有账号？立即注册')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '注册' })).toBeNull();
  expect(screen.queryByText(user.email)).toBeNull();
});

test('a cached identity that requires reauthentication can log in from the welcome page', async () => {
  const user = { id: 'reauth', email: 'reauth@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1800000000 } };
  accountSession.state = { user, phase: 'reauth' };
  const { initialize } = mockRegistry(datasetFor(user.id));
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '开始使用' }));
  expect(screen.getByRole('header', { name: '欢迎回来' })).toBeTruthy();
  expect(screen.getByLabelText('邮箱').props.value).toBe(user.email);
  expect(initialize).not.toHaveBeenCalled();
  expect(screen.queryByText(user.email)).toBeNull();
});

test('a restored session opens local data and allows explicit consent in account settings', async () => {
  const user = { id: 'existing', email: 'existing@example.com', status: 'active' as const, agreements: null };
  accountSession.state = { user, phase: 'ready' };
  const { getOrCreate } = mockRegistry(datasetFor(user.id));
  const accept = jest.mocked(accountSession.acceptAgreements);
  accept.mockClear().mockImplementationOnce(async () => {
    accountSession.state = { phase: 'ready', user: { ...user, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1800000000 } } };
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(getOrCreate).toHaveBeenCalledWith(user.id);
  expect(screen.queryByRole('checkbox')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '打开账号设置' }));
  const save = () => fireEvent.press(screen.getByRole('button', { name: '保存协议同意记录' }));
  await save();
  expect(accept).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('checkbox'));
  await save();
  expect(accept).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(getOrCreate).toHaveBeenCalledTimes(1);
});

test('existing login checkbox only confirms the general agreements', async () => {
  const user = { id: 'existing', email: 'existing@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1800000000 } };
  accountSession.state = { user: null, phase: 'signed_out' };
  const { getOrCreate } = mockRegistry(datasetFor(user.id));
  const login = jest.mocked(accountSession.login);
  login.mockClear().mockRejectedValueOnce(new AccountError(403, 'agreements_required')).mockImplementationOnce(async () => {
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '开始使用' }));
  await fireEvent.changeText(screen.getByLabelText('邮箱'), user.email);
  await fireEvent.changeText(screen.getByLabelText('密码'), 'Synthetic-UI-Password');
  const submit = () => fireEvent.press(screen.getByRole('button', { name: '登录' }));
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  expect(screen.getByRole('checkbox')).toHaveAccessibleName('我已阅读并同意《用户协议》和《隐私政策》');
  expect(screen.queryByText(/餐食照片原图|中国香港/)).toBeNull();
  await submit();
  expect(await screen.findByText('请先阅读并同意用户协议和隐私政策')).toBeTruthy();
  expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(false);
  expect(getOrCreate).not.toHaveBeenCalled();
  expect(screen.getByLabelText('密码').props.value).toBe('Synthetic-UI-Password');
  await submit();
  expect(login).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('checkbox'));
  await submit();
  expect(login).toHaveBeenLastCalledWith(user.email, 'Synthetic-UI-Password', true);
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test.each([true, false, 'unavailable'] as const)('hosted sign-in checks consent after activation (offer: %s)', async (shouldOffer) => {
  const user = { id: 'hosted', email: 'hosted@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1 } };
  accountSession.state = { user: null, phase: 'signed_out' };
  const dataset = datasetFor(user.id);
  mockRegistry(dataset);
  const check = jest.fn(async () => {
    if (shouldOffer === 'unavailable') throw new AccountError(405, 'request_failed');
    return shouldOffer;
  });
  const dismiss = jest.fn();
  const grant = jest.fn(async () => undefined);
  const url = jest.mocked(accountApiUrl).mockReturnValue('https://account.example.com');
  jest.mocked(currentAccountDatasetDeps).mockReturnValue({ sync: { shouldOfferConsent: check, dismissConsentPrompt: dismiss, grantConsent: grant } } as unknown as ReturnType<typeof currentAccountDatasetDeps>);
  const login = jest.mocked(accountSession.login).mockImplementation(async () => {
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  const logout = jest.mocked(accountSession.logout).mockImplementationOnce(async () => {
    accountSession.state = { user: null, phase: 'signed_out' };
    return true;
  });
  const signIn = async () => {
    await fireEvent.press(await screen.findByRole('button', { name: '开始使用' }));
    await fireEvent.changeText(screen.getByLabelText('邮箱'), user.email);
    await fireEvent.changeText(screen.getByLabelText('密码'), 'Synthetic-UI-Password');
    await fireEvent.press(screen.getByRole('button', { name: '登录' }));
    expect(await screen.findByText(user.email)).toBeTruthy();
  };
  try {
    const view = await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
    expect(check).not.toHaveBeenCalled();
    await signIn();
    expect(activateAccountDataset).toHaveBeenCalledWith(dataset);
    expect(check).toHaveBeenCalledTimes(1);
    if (shouldOffer === true) {
      expect(await screen.findByText('开启云同步？')).toBeTruthy();
      expect(screen.queryByText(/餐食照片原图.*中国香港.*个人信息出境/)).toBeNull();
      expect(screen.queryByRole('button', { name: '继续' })).toBeNull();
      expect(screen.getByRole('button', { name: '同意并开启' })).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: '暂不开启' }));
      expect(dismiss).toHaveBeenCalledTimes(1);
      expect(grant).not.toHaveBeenCalled();
      expect(screen.queryByText('开启云同步？')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: '打开账号设置' }));
      await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
      expect(check).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByRole('button', { name: '退出当前账号' }));
      await signIn();
      expect(check).toHaveBeenCalledTimes(2);
      expect(await screen.findByText('开启云同步？')).toBeTruthy();
      expect(grant).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: '同意并开启' }));
      expect(dismiss).toHaveBeenCalledTimes(1);
    }
    const networkChanged = jest.mocked(Network.addNetworkStateListener).mock.calls.at(-1)![0];
    const checksBeforeReconnect = check.mock.calls.length;
    await act(() => {
      networkChanged({ isConnected: false, isInternetReachable: false });
      networkChanged({ isConnected: true, isInternetReachable: true });
    });
    expect(check).toHaveBeenCalledTimes(checksBeforeReconnect);
    expect(screen.queryByText('开启云同步？')).toBeNull();
    expect(grant).toHaveBeenCalledTimes(shouldOffer === true ? 1 : 0);
    await view.unmount();
  } finally {
    url.mockReturnValue('');
    login.mockReset();
    logout.mockReset();
  }
});

test('automatic hosted session restoration never requests a consent prompt', async () => {
  const user = { id: 'restored-hosted', email: 'restored@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1 } };
  accountSession.state = { user: null, phase: 'signed_out' };
  mockRegistry(datasetFor(user.id));
  jest.mocked(accountSession.restore).mockImplementationOnce(async () => { accountSession.state = { user, phase: 'ready' }; });
  const url = jest.mocked(accountApiUrl).mockReturnValue('https://account.example.com');
  const check = jest.fn(async () => true);
  const grant = jest.fn();
  jest.mocked(currentAccountDatasetDeps).mockReturnValue({ sync: { shouldOfferConsent: check, grantConsent: grant } } as unknown as ReturnType<typeof currentAccountDatasetDeps>);
  try {
    const view = await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
    expect(await screen.findByText(user.email)).toBeTruthy();
    expect(screen.queryByText('开启云同步？')).toBeNull();
    expect(check).not.toHaveBeenCalled();
    expect(grant).not.toHaveBeenCalled();
    await view.unmount();
  } finally { url.mockReturnValue(''); }
});

test('hosted registration asks once after explicitly completing profile setup', async () => {
  function ProfileSetupControls() {
    const account = useAccountEntry();
    return <><MountedAccount />
      <Text accessibilityRole="button" onPress={account?.markProfileSetupHandled}>进入建档</Text>
      <Text accessibilityRole="button" onPress={account?.markProfileSetupCompleted}>完成建档</Text>
    </>;
  }
  const user = { id: 'hosted-new', email: 'hosted-new@example.com', status: 'active' as const, agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1 } };
  accountSession.state = { user: null, phase: 'signed_out' };
  mockRegistry(datasetFor(user.id));
  const url = jest.mocked(accountApiUrl).mockReturnValue('https://account.example.com');
  const check = jest.fn(async () => true);
  const grant = jest.fn();
  jest.mocked(currentAccountDatasetDeps).mockReturnValue({ sync: { shouldOfferConsent: check, grantConsent: grant, dismissConsentPrompt: jest.fn() } } as unknown as ReturnType<typeof currentAccountDatasetDeps>);
  jest.mocked(accountSession.register).mockImplementationOnce(async () => {
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  try {
    const view = await render(<Providers><AccountBoundary managed><ProfileSetupControls /></AccountBoundary></Providers>);
    await fireEvent.press(await screen.findByLabelText('还没有账号？立即注册'));
    await fireEvent.changeText(screen.getByLabelText('邮箱'), user.email);
    await fireEvent.changeText(screen.getByLabelText('密码'), 'Synthetic-UI-Password');
    await fireEvent.changeText(screen.getByLabelText('确认密码'), 'Synthetic-UI-Password');
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: '注册' }));
    expect(await screen.findByText('需要健康建档')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '进入建档' }));
    expect(check).not.toHaveBeenCalled();
    expect(screen.queryByText('开启云同步？')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '完成建档' }));
    expect(await screen.findByText('开启云同步？')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '暂不开启' }));
    await fireEvent.press(screen.getByRole('button', { name: '完成建档' }));
    expect(check).toHaveBeenCalledTimes(1);
    expect(grant).not.toHaveBeenCalled();
    await view.unmount();
  } finally { url.mockReturnValue(''); }
});

test('offline startup opens only the verified local dataset and logout shows an unconfirmed revocation', async () => {
  const user = { id: 'offline-owner', email: 'offline@example.com', status: 'active' as const };
  accountSession.state = { user, phase: 'offline' };
  const { getOrCreate } = mockRegistry(datasetFor(user.id));
  jest.mocked(accountSession.logout).mockImplementationOnce(async () => {
    accountSession.state = { user: null, phase: 'signed_out' };
    return false;
  });
  let back: (() => boolean) | null = null;
  await render(<Providers><AccountBoundary managed registerBack={handler => { back = handler; }}><MountedAccount /></AccountBoundary></Providers>);
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(getOrCreate).toHaveBeenCalledTimes(1);
  expect(getOrCreate).toHaveBeenCalledWith(user.id);
  await fireEvent.press(screen.getByRole('button', { name: '打开账号设置' }));
  expect(screen.getByRole('button', { name: '联网重新登录' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '打开账号设置' })).toBeNull();
  await act(() => { expect(back?.()).toBe(true); });
  expect(screen.queryByRole('header', { name: '账号与安全' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '退出当前账号' }));
  expect(await screen.findByText('已退出本机，服务器会话撤销未确认。')).toBeTruthy();
  expect(screen.queryByText(user.email)).toBeNull();
});

test('confirmed deletion drains the dataset once when signed-out is published before session persistence finishes', async () => {
  const user = { id: 'deleted-owner', email: 'deleted-owner@example.com', status: 'active' as const };
  accountSession.state = { user, phase: 'ready' };
  const { getOrCreate, initialize } = mockRegistry(datasetFor(user.id));
  const markDeletion = jest.fn<DatasetRegistry['markDeletion']>(async () => undefined);
  initialize.mockResolvedValue({ getOrCreate, markDeletion } as unknown as DatasetRegistry);
  let publish!: Parameters<typeof accountSession.subscribe>[0];
  jest.mocked(accountSession.subscribe).mockImplementationOnce(listener => { publish = listener; return () => undefined; });

  let finishSessionWrite!: () => void;
  const sessionWrite = new Promise<void>(resolve => { finishSessionWrite = resolve; });
  const remove = jest.mocked(accountSession.deleteAccount).mockImplementationOnce(async (_password, confirmed) => {
    await confirmed?.();
    accountSession.state = { user: null, phase: 'signed_out' };
    publish(accountSession.state);
    await sessionWrite;
  });
  let finishClosing!: () => void;
  const closing = new Promise<void>(resolve => { finishClosing = resolve; });
  const close = jest.mocked(closeAccountDataset);
  const purge = jest.mocked(purgeDeletedAccountDatasets);
  const lock = jest.mocked(withMaintenance).mockImplementation(maintenanceLock);
  try {
    await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
    expect(await screen.findByText(user.email)).toBeTruthy();
    close.mockClear().mockImplementationOnce(() => closing);
    purge.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: '打开账号设置' }));
    await fireEvent.press(screen.getByRole('button', { name: /^注销账号/ }));
    await fireEvent.changeText(screen.getByLabelText('输入当前密码确认'), 'Synthetic-Delete-Password');
    await fireEvent.press(screen.getByRole('button', { name: '继续注销' }));
    await fireEvent.press(screen.getByRole('button', { name: '注销账号' }));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(markDeletion).toHaveBeenCalledWith(user.id);
    expect(purge).not.toHaveBeenCalled();

    await act(() => { finishSessionWrite(); });
    expect(purge).not.toHaveBeenCalled();
    await act(() => { finishClosing(); });

    expect(await screen.findByText('账号已注销，当前设备上的账号数据已清除。')).toBeTruthy();
    expect(screen.getByRole('button', { name: '开始使用' })).toBeTruthy();
    expect(close).toHaveBeenCalledTimes(1);
    expect(purge).toHaveBeenCalledTimes(1);
  } finally {
    finishSessionWrite();
    finishClosing();
    close.mockReset();
    lock.mockImplementation(work => work());
  }
});
