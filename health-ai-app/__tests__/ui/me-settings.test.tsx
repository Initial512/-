import { isMaintenanceActive } from '../../src/infrastructure/maintenanceLock.ts';
import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useReducer } from 'react';
import { Pressable } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { currentRoute, initialNav, navReducer, resolveBack } from '../../src/app/navigation/stack.ts';
import { meRows } from '../../src/config/featureFlags.ts';
import { APP_VERSION } from '../../src/config/appMetadata.ts';
import { MeScreen, PrivacyScreen } from '../../src/features/me/StaticScreens.tsx';
import { SettingsScreen } from '../../src/features/me/SettingsScreen.tsx';
import { ProfileSummary } from '../../src/features/health/ProfileSummary.tsx';
import type { PlanningState } from '../../src/infrastructure/persistence/healthRepository.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

const version = `轻食记 ${APP_VERSION}`;

test('F-03 健康目标算法与适用边界仅在隐私说明中显示', async () => {
  const title = '健康目标计算依据与免责声明';
  const view = await render(<Providers><MeScreen now={0} onOpen={jest.fn()} onSettings={jest.fn()} /></Providers>);
  expect(screen.queryByText(title)).toBeNull();
  await view.rerender(<Providers><PrivacyScreen onBack={jest.fn()} /></Providers>);
  expect(screen.getByRole('header', { name: title })).toBeTruthy();
  expect(screen.getByText(/Mifflin–St Jeor 公式.*活动系数/)).toBeTruthy();
  expect(screen.getByText(/20%、30% 和 50%.*识别或估算误差/)).toBeTruthy();
  expect(screen.getByText(/日常饮食记录.*医学诊断、医疗处方或专业营养治疗建议.*特殊人群专属营养管理/)).toBeTruthy();
});

test('健康档案摘要展示已填写的运动频率', async () => {
  const planning: PlanningState = {
    profile: { revision: 1, eligibility: 'eligible', updatedAt: 1, details: { exerciseFrequency: 'three_four' },
      input: { age: 30, heightCm: 175, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' } },
    current: null, draft: null, history: [], onboardingSeen: true, review: null,
  };
  await render(<Providers><ProfileSummary state={planning} now={0} onEdit={jest.fn()} /></Providers>);
  expect(screen.getByText('运动频率')).toBeTruthy();
  expect(screen.getByText('每周 3–4 次')).toBeTruthy();
  expect(screen.getByText('22.9')).toBeTruthy();
  expect(screen.queryByText(/正常/)).toBeNull();
});

test('我的保留档案与唯一设置入口，设置页及系统返回均 pop 回我的，版本仅在我的', async () => {
  const onOpen = jest.fn();
  function NavigationHarness() {
    const [state, dispatch] = useReducer(navReducer, initialNav({ name: 'me' }));
    const pop = () => dispatch({ type: 'pop' });
    return <>
      {currentRoute(state).name === 'settings'
        ? <SettingsScreen isMaintenanceActive={isMaintenanceActive} rows={meRows(false)} keyStatus="verified" onBack={pop} onOpen={onOpen} onClearData={jest.fn(async () => undefined)} />
        : <MeScreen now={0} onOpen={onOpen} onSettings={() => dispatch({ type: 'push', route: { name: 'settings' } })} />}
      <Pressable accessibilityRole="button" accessibilityLabel="模拟系统返回" onPress={() => { if (resolveBack(state, false) === 'pop') pop(); }} />
    </>;
  }
  await render(<Providers><NavigationHarness /></Providers>);
  expect(screen.getByRole('header', { name: '我的' })).toBeTruthy();
  expect(screen.getByRole('header', { name: '健康档案与目标' })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: '设置' })).toHaveLength(1);
  expect(screen.queryByText('隐私、权限、数据与版本')).toBeNull();
  expect(screen.getAllByText(version)).toHaveLength(1);
  expect(screen.queryByText('AI 与 Key')).toBeNull();
  expect(screen.queryByRole('button', { name: '清除本机数据' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '查看健康档案与目标' }));
  expect(onOpen).toHaveBeenCalledWith('health');

  await fireEvent.press(screen.getByRole('button', { name: '设置' }));
  expect(screen.getByRole('header', { name: '设置' })).toBeTruthy();
  expect(screen.queryByRole('header', { name: '健康档案与目标' })).toBeNull();
  expect(screen.queryByText(version)).toBeNull();
  expect(screen.queryByText('内部诊断')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'AI 与 Key，已验证' }));
  expect(onOpen).toHaveBeenCalledWith('aiKey');
  await fireEvent.press(screen.getByRole('button', { name: '隐私政策' }));
  expect(onOpen).toHaveBeenCalledWith('privacy');
  expect(screen.getByRole('button', { name: '清除本机数据' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回我的' }));
  expect(screen.getByRole('header', { name: '我的' })).toBeTruthy();
  expect(screen.getAllByText(version)).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: '设置' }));
  await fireEvent.press(screen.getByRole('button', { name: '模拟系统返回' }));
  expect(screen.getByRole('header', { name: '我的' })).toBeTruthy();
});

test('设置页保留协议、权限与内部诊断入口，不重复健康档案', async () => {
  const onOpen = jest.fn();
  await render(<Providers><SettingsScreen isMaintenanceActive={isMaintenanceActive} rows={meRows(true)} keyStatus="paused" onBack={() => {}} onOpen={onOpen} /></Providers>);
  for (const [label, row] of [
    ['AI 与 Key，已暂停', 'aiKey'], ['隐私政策', 'privacy'], ['内部诊断，内部测试版', 'internal'],
  ]) {
    await fireEvent.press(screen.getByRole('button', { name: label }));
    expect(onOpen).toHaveBeenLastCalledWith(row);
  }
  expect(screen.queryByRole('button', { name: '健康档案与目标' })).toBeNull();
  expect(screen.getByRole('button', { name: '用户协议' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '权限说明' })).toBeTruthy();
  expect(screen.getByRole('button', { name: `关于轻食记，${APP_VERSION}` })).toBeTruthy();
  expect(screen.queryByText(version)).toBeNull();
});

test('UX-2 我的档案卡只展示一位小数的 BMI，并保留档案入口', async () => {
  const onOpen = jest.fn();
  const planning: PlanningState = {
    profile: { revision: 1, eligibility: 'eligible', updatedAt: 1, details: { exerciseFrequency: null },
      input: { age: 30, heightCm: 170, weightKg: 78, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' } },
    current: null, draft: null, history: [], onboardingSeen: true, review: null,
  };
  await render(<Providers><MeScreen planning={planning} now={0} onOpen={onOpen} onSettings={jest.fn()} /></Providers>);
  expect(screen.getByText('BMI（中国标准）')).toBeTruthy();
  expect(screen.getByText('27.0')).toBeTruthy();
  expect(screen.queryByText(/超重/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '查看健康档案与目标' }));
  expect(onOpen).toHaveBeenCalledWith('health');
});
