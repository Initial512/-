import { MeScreen } from '../../src/features/me/StaticScreens.tsx';
import { AccountContext, useAccountEntry } from '../../src/application/accounts/context.tsx';
import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { AccountScreen, type AccountActions } from '../../src/features/accounts/AccountScreen.tsx';
import { AccountBoundary } from '../../src/app/accounts/AccountBoundary.tsx';
import { accountSession, activateAccountDataset, initializeAccountRegistry } from '../../src/application/accounts/runtime.ts';
import type { Dataset, DatasetRegistry } from '../../src/application/accounts/datasets.ts';
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => undefined, ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../../src/app/StartupFallback.tsx', () => ({ StartupFallback: () => null }));
jest.mock('../../src/application/accounts/runtime.ts', () => ({
  accountSession: { state: { user: null, phase: 'signed_out' }, restore: jest.fn(), login: jest.fn(), register: jest.fn(), logout: jest.fn() },
  initializeAccountRegistry: jest.fn(),
  closeAccountDataset: jest.fn(),
  activateAccountDataset: jest.fn(),
  withMaintenance: (work: () => Promise<void>) => work(),
}));
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><MoonlightProvider>{children}</MoonlightProvider></SafeAreaProvider>;
}
function actions(): AccountActions {
  const done = async () => undefined;
  return { login: jest.fn(done), register: jest.fn(done), change: done, logout: jest.fn(done), remove: jest.fn(done), refresh: done };
}
test('registration submits secure credentials with no email challenge', async () => {
  const a = actions();
  await render(<Providers><AccountScreen state={{ user: null, phase: 'signed_out' }} actions={a} synthetic onBack={() => undefined} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '创建账号' }));
  await fireEvent.changeText(screen.getByLabelText('邮箱'), 'synthetic-ui@example.com');
  const input = screen.getByLabelText('密码（至少12个字符）');
  expect(input.props.secureTextEntry).toBe(true);
  for (const field of [screen.getByLabelText('邮箱'), input]) {
    expect(StyleSheet.flatten(field.props.style)).toMatchObject({ padding: 0, includeFontPadding: true });
    expect(StyleSheet.flatten(field.props.style).paddingVertical).toBeUndefined();
  }
  await fireEvent.changeText(input, 'Synthetic-UI-Password');
  await fireEvent.press(screen.getByRole('button', { name: '注册并登录' }));
  expect(a.register).toHaveBeenCalledWith('synthetic-ui@example.com', 'Synthetic-UI-Password');
  expect(screen.queryByLabelText('邮件验证信息')).toBeNull();
});
test('logout and deletion require confirmation and never clear local data', async () => {
  const a = actions();
  await render(<Providers><AccountScreen state={{ user: { id: 'a', email: 'synthetic@example.com', status: 'active' }, phase: 'ready' }} actions={a} synthetic onBack={() => undefined} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '退出登录 / 切换账号' }));
  expect(a.logout).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '确认' }));
  expect(a.logout).toHaveBeenCalledWith(false);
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
  expect(a.change).toHaveBeenCalledWith('Synthetic-Old-Password','Synthetic-New-Password');expect(screen.getByLabelText('密码（至少12个字符）').props.value).toBe('');
});
test('all-device logout requires confirmation',async()=>{
  const a=actions();await render(<Providers><AccountScreen state={{user:{id:'a',email:'b1@example.com',status:'active'},phase:'ready'}} actions={a} synthetic onBack={()=>undefined}/></Providers>);
  await fireEvent.press(screen.getByRole('button',{name:'退出所有设备'}));expect(a.logout).not.toHaveBeenCalled();await fireEvent.press(screen.getByRole('button',{name:'确认'}));expect(a.logout).toHaveBeenCalledWith(true);
});
test('account deletion cancellation never submits; confirmation requires password',async()=>{
  const a=actions();await render(<Providers><AccountScreen state={{user:{id:'a',email:'b1@example.com',status:'active'},phase:'ready'}} actions={a} synthetic onBack={()=>undefined}/></Providers>);
  await fireEvent.press(screen.getByRole('button',{name:'注销账号'}));await fireEvent.changeText(screen.getByLabelText('输入当前密码确认'),'Synthetic-Delete-Password');
  await fireEvent.press(screen.getByRole('button',{name:'继续注销'}));await fireEvent.press(screen.getByRole('button',{name:'取消'}));expect(a.remove).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button',{name:'继续注销'}));await fireEvent.press(screen.getByRole('button',{name:'确认'}));expect(a.remove).toHaveBeenCalledWith('Synthetic-Delete-Password');
});

test('managed profile opens settings and keeps email and logout off the profile', async () => {
  const settings = jest.fn();
  await render(<Providers><AccountContext.Provider value={{ open: jest.fn(), user: {id:'a',email:'person@example.com',status:'active'} }}>
    <MeScreen managed now={0} onOpen={jest.fn()} onSettings={settings} />
  </AccountContext.Provider></Providers>);
  expect(screen.queryByText('person@example.com')).toBeNull();
  expect(screen.queryByRole('button', {name:'退出登录'})).toBeNull();
  await fireEvent.press(screen.getByRole('button', {name:'设置'}));
  expect(settings).toHaveBeenCalledTimes(1);
});

test('managed settings shows only email, logout and account deletion', async () => {
  const a = actions();
  await render(<Providers><AccountScreen managed state={{ user: {id:'a',email:'person@example.com',status:'active'}, phase:'ready' }}
    actions={a} synthetic={false} onBack={jest.fn()} /></Providers>);
  expect(screen.getByText('person@example.com')).toBeTruthy();
  for (const text of ['邮箱验证', '会话状态', '刷新账号状态', '修改密码', '退出所有设备']) expect(screen.queryByText(text)).toBeNull();
  expect(screen.getByRole('button', {name:'注销账号'})).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', {name:'退出登录'}));
  expect(a.logout).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', {name:'确认'}));
  expect(a.logout).toHaveBeenCalledWith(false);
});

function MountedAccount() {
  const account = useAccountEntry();
  return <>
    <Text>{account?.user?.email}</Text>
    <Text accessibilityRole="button" onPress={() => account?.open('account')}>打开账号设置</Text>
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

test('signed-out startup opens the branded welcome and keeps registration on that page', async () => {
  const user = { id: 'fresh', email: 'fresh@example.com', status: 'active' as const };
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
  await fireEvent.press(screen.getByRole('button', { name: '注册' }));
  expect(screen.getByLabelText('邮箱')).toBeTruthy();
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '注册并登录' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  expect(getOrCreate).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(getOrCreate).toHaveBeenCalledWith(user.id);
  expect(activateAccountDataset).toHaveBeenCalledWith(dataset);
  expect(screen.queryByText('选择本机记录')).toBeNull();
});

test('existing server account logs in without registration and failed login stays at the form', async () => {
  const user = { id: 'returning', email: 'returning@example.com', status: 'active' as const };
  accountSession.state = { user: null, phase: 'signed_out' };
  const dataset = datasetFor(user.id);
  const { getOrCreate } = mockRegistry(dataset);
  jest.mocked(accountSession.register).mockClear();
  jest.mocked(accountSession.login).mockRejectedValueOnce(new Error('邮箱或密码错误')).mockImplementation(async () => {
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '查看隐私说明' }));
  expect(screen.getByRole('header', { name: '隐私说明' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await fireEvent.press(screen.getByRole('button', { name: '登录' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回' }));
  expect(screen.queryByLabelText('邮箱')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '登录' }));
  await fireEvent.changeText(screen.getByLabelText('邮箱'), user.email);
  const password = screen.getByLabelText('密码（至少12个字符）');
  expect(password.props.secureTextEntry).toBe(true);
  await fireEvent.changeText(password, 'Synthetic-UI-Password');
  const login = () => fireEvent.press(screen.getByRole('button', { name: '登录' }));
  await login();
  expect(screen.getByRole('alert').props.children).toBe('邮箱或密码错误');
  expect(getOrCreate).not.toHaveBeenCalled();
  await login();
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(accountSession.login).toHaveBeenLastCalledWith(user.email, 'Synthetic-UI-Password');
  expect(accountSession.register).not.toHaveBeenCalled();
  expect(activateAccountDataset).toHaveBeenCalledWith(dataset);
  expect(screen.queryByText('选择本机记录')).toBeNull();
});

test('a restored session bypasses the welcome page and logout returns to it', async () => {
  const user = { id: 'returning', email: 'returning@example.com', status: 'active' as const };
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
  await fireEvent.press(screen.getByRole('button', { name: '打开账号设置' }));
  await fireEvent.press(screen.getByRole('button', { name: '退出登录' }));
  await fireEvent.press(screen.getByRole('button', { name: '确认' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '注册' })).toBeTruthy();
  expect(screen.queryByText(user.email)).toBeNull();
});

test('a cached identity that requires reauthentication can log in from the welcome page', async () => {
  const user = { id: 'reauth', email: 'reauth@example.com', status: 'active' as const };
  accountSession.state = { user, phase: 'reauth' };
  const { initialize } = mockRegistry(datasetFor(user.id));
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '登录' }));
  expect(screen.getByLabelText('邮箱').props.value).toBe(user.email);
  expect(initialize).not.toHaveBeenCalled();
  expect(screen.queryByText(user.email)).toBeNull();
});
