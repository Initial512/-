import { MeScreen, WelcomeScreen } from '../../src/features/me/StaticScreens.tsx';
import { AccountContext, useAccountEntry } from '../../src/application/accounts/context.tsx';
import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { AccountScreen, HistoryAssociation, type AccountActions } from '../../src/features/accounts/AccountScreen.tsx';
import { AccountBoundary } from '../../src/app/accounts/AccountBoundary.tsx';
import { accountSession, hasLegacyRecords, initializeAccountRegistry } from '../../src/application/accounts/runtime.ts';
import type { DatasetRegistry } from '../../src/application/accounts/datasets.ts';
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => undefined, ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../../src/app/StartupFallback.tsx', () => ({ StartupFallback: () => null }));
jest.mock('../../src/application/accounts/runtime.ts', () => ({
  accountSession: { state: { user: null, phase: 'signed_out' }, restore: jest.fn(), login: jest.fn(), register: jest.fn() },
  initializeAccountRegistry: jest.fn(),
  closeAccountDataset: jest.fn(),
  activateAccountDataset: jest.fn(),
  backupLegacyDataset: jest.fn(),
  hasLegacyRecords: jest.fn(),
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
test('history must be explicitly selected; already-owned legacy cannot be offered', async () => {
  const choose = jest.fn();
  await render(<Providers><HistoryAssociation canClaim={false} error="" onChoose={choose} /></Providers>);
  expect(screen.queryByRole('button', { name: '关联本机现有饮食和健康记录' })).toBeNull();
  expect(choose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '建立全新空数据集' }));
  expect(choose).toHaveBeenCalledWith('empty');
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

test('unregistered welcome offers login followed by registration without a profile bypass',async()=>{
  const open=jest.fn();const start=jest.fn();
  await render(<Providers><AccountContext.Provider value={{user:null,open}}><WelcomeScreen onStart={start} onPrivacy={()=>undefined}/></AccountContext.Provider></Providers>);
  expect(screen.queryByRole('button',{name:'开始建档'})).toBeNull();
  for (const label of ['登录','注册']) await fireEvent.press(screen.getByRole('button', { name: label }));
  expect(open.mock.calls).toEqual([['login'], ['register']]);
  expect(start).not.toHaveBeenCalled();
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
  return <Text>{account?.newlyRegistered ? 'newly registered data' : 'returning account data'}</Text>;
}

test('managed registration keeps the form during transition and opens a fresh account dataset directly', async () => {
  const user = { id: 'fresh', email: 'fresh@example.com', status: 'active' as const };
  accountSession.state = { user: null, phase: 'signed_out' };
  const dataset = { dataset_id: 'freshdata', owner_user_id: user.id, db_name: 'fresh.sqlite', root: 'fresh', legacy: 0 };
  const guest = jest.fn();
  const select = jest.fn<DatasetRegistry['select']>(async () => dataset);
  jest.mocked(initializeAccountRegistry).mockResolvedValue({ owned: async () => null, canClaim: async () => true, select, guest } as unknown as DatasetRegistry);
  jest.mocked(hasLegacyRecords).mockResolvedValue(false);
  let finish!: () => void;
  jest.mocked(accountSession.register).mockImplementation(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  expect(screen.queryByText('returning account data')).toBeNull();
  expect(guest).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '注册' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  expect(screen.queryByRole('header', { name: '注册轻食记' })).toBeNull();
  expect(screen.getByLabelText('邮箱')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '注册并登录' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  expect(screen.queryByText(/切换本机数据/)).toBeNull();
  await act(async () => finish());
  expect(await screen.findByText('newly registered data')).toBeTruthy();
  expect(select).toHaveBeenCalledWith(user.id, 'empty', expect.any(Function));
});

test('returning login requires explicit association for legacy records and does not mark registration', async () => {
  const user = { id: 'returning', email: 'returning@example.com', status: 'active' as const };
  accountSession.state = { user: null, phase: 'signed_out' };
  const select = jest.fn(async () => ({ dataset_id: 'legacy', owner_user_id: user.id, db_name: 'health_data.sqlite', root: '', legacy: 1 }));
  jest.mocked(initializeAccountRegistry).mockResolvedValue({ owned: async () => null, canClaim: async () => true, select } as unknown as DatasetRegistry);
  jest.mocked(hasLegacyRecords).mockResolvedValue(true);
  jest.mocked(accountSession.login).mockImplementation(async () => {
    accountSession.state = { user, phase: 'ready' };
    return user;
  });
  await render(<Providers><AccountBoundary managed><MountedAccount /></AccountBoundary></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '登录' }));
  expect(screen.getByRole('header', { name: '轻食记' })).toBeTruthy();
  expect(screen.getByLabelText('密码（至少12个字符）').props.secureTextEntry).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '返回' }));
  expect(screen.queryByLabelText('邮箱')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '登录' }));
  await fireEvent.press(screen.getByRole('button', { name: '登录' }));
  expect(await screen.findByRole('header', { name: '选择本机记录' })).toBeTruthy();
  expect(select).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '关联本机现有饮食和健康记录' }));
  expect(await screen.findByText('returning account data')).toBeTruthy();
});
