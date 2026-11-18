import { WelcomeScreen } from '../../src/features/me/StaticScreens.tsx';
import { AccountContext } from '../../src/application/accounts/context.tsx';
import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { AccountScreen, HistoryAssociation, type AccountActions } from '../../src/features/accounts/AccountScreen.tsx';
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => undefined, ImpactFeedbackStyle: { Light: 'light' } }));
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

test('unregistered welcome has one registration entry and no start-profile bypass',async()=>{
  const open=jest.fn();const start=jest.fn();
  await render(<Providers><AccountContext.Provider value={{user:null,open}}><WelcomeScreen onStart={start} onPrivacy={()=>undefined}/></AccountContext.Provider></Providers>);
  expect(screen.queryByRole('button',{name:'开始建档'})).toBeNull();await fireEvent.press(screen.getByRole('button',{name:'注册 / 登录后建档'}));expect(open).toHaveBeenCalledTimes(1);expect(start).not.toHaveBeenCalled();
});
