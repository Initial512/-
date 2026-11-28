import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HealthProfileScreen } from '../../src/features/health/HealthProfileScreen.tsx';
import { BodyRuler } from '../../src/features/health/BodyRuler.tsx';
import { rulerValueToOffset } from '../../src/features/health/rulerMath.ts';
import { createHealthPlanning } from '../../src/application/healthPlanning.ts';
import { confirmNutritionPlan, loadPlanningState, prepareNutritionPlan, saveHealthProfile } from '../../src/infrastructure/persistence/healthRepository.ts';
import { BackProvider, createBackRegistry } from '../../src/ui/navigation/BackContext.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { makeEnv, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: 'light' },
  selectionAsync: jest.fn(async () => undefined), performAndroidHapticsAsync: jest.fn(async () => undefined),
  AndroidHaptics: { Segment_Frequent_Tick: 'segment-frequent-tick', Clock_Tick: 'clock-tick' },
}));

let env: TestEnv | null = null;
afterEach(() => {
  env?.cleanup();
  env = null;
});

function Providers({ children, bottomInset = 0 }: React.PropsWithChildren<{ bottomInset?: number }>) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: bottomInset } }}>
    <MoonlightProvider><BackProvider registry={createBackRegistry()}>{children}</BackProvider></MoonlightProvider>
  </SafeAreaProvider>;
}

describe('Body ruler haptics', () => {
  const scrollEvent = (x: number) => ({ nativeEvent: { contentOffset: { x, y: 0 } } });
  const waitForRulerPosition = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

  test.each([
    ['年龄', '岁', 1, 120, 1, 30],
    ['身高', 'cm', 100, 250, 1, 170],
    ['体重', 'kg', 25, 350, 0.5, 70],
  ] as const)('%s gives one selection tick per changed value during a drag or fling', async (label, unit, min, max, step, value) => {
    const os = jest.replaceProperty(Platform, 'OS', 'ios');
    let now = 1000;
    const clock = jest.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const onChange = jest.fn();
      const rulerAt = (next: number) => <Providers><BodyRuler label={label} unit={unit} min={min} max={max} step={step} value={String(next)} onChange={onChange} /></Providers>;
      const view = await render(rulerAt(value));
      await waitForRulerPosition();
      const ruler = () => screen.getByLabelText(`${label}刻度尺`);
      const offset = rulerValueToOffset(value, min, max, step);
      const scroll = (x: number) => fireEvent.scroll(ruler(), scrollEvent(x));

      await scroll(offset);
      await fireEvent(ruler(), 'scrollBeginDrag', scrollEvent(offset));
      await scroll(offset + 1);
      expect(Haptics.selectionAsync).not.toHaveBeenCalled();
      await scroll(offset + 12);
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

      now += 30;
      await scroll(offset + 24);
      expect(onChange).toHaveBeenLastCalledWith(String(value + step * 2));
      now += 30;
      await scroll(offset + 25);
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

      await fireEvent(ruler(), 'scrollEndDrag', scrollEvent(offset + 25));
      await fireEvent(ruler(), 'momentumScrollBegin', scrollEvent(offset + 25));
      await scroll(offset + 36);
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
      await fireEvent(ruler(), 'momentumScrollEnd', scrollEvent(offset + 36));
      now += 60;
      await scroll(offset + 48);
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);

      await fireEvent(ruler(), 'scrollBeginDrag', scrollEvent(offset + 48));
      const newValue = value + step * 5;
      await view.rerender(rulerAt(newValue));
      await waitForRulerPosition();
      await scroll(rulerValueToOffset(newValue, min, max, step));
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
      os.restore();
    }
  });

  test.each([[33, Haptics.AndroidHaptics.Clock_Tick], [34, Haptics.AndroidHaptics.Segment_Frequent_Tick]] as const)(
    'Android API %i uses system tick feedback and still changes the value when haptics fail', async (version, effect) => {
      const os = jest.replaceProperty(Platform, 'OS', 'android');
      const api = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
      try {
        jest.mocked(Haptics.performAndroidHapticsAsync).mockRejectedValueOnce(new Error('Haptics unavailable'));
        const onChange = jest.fn();
        await render(<Providers><BodyRuler label="年龄" unit="岁" min={1} max={120} step={1} value="30" onChange={onChange} /></Providers>);
        await waitForRulerPosition();
        const ruler = screen.getByLabelText('年龄刻度尺');
        const offset = rulerValueToOffset(30, 1, 120, 1);
        await fireEvent(ruler, 'scrollBeginDrag', scrollEvent(offset));
        await fireEvent.scroll(ruler, scrollEvent(offset + 12));
        expect(Haptics.performAndroidHapticsAsync).toHaveBeenCalledTimes(1);
        expect(Haptics.performAndroidHapticsAsync).toHaveBeenCalledWith(effect);
        expect(Haptics.selectionAsync).not.toHaveBeenCalled();
        expect(onChange).toHaveBeenLastCalledWith('31');
      } finally {
        api.mockRestore();
        os.restore();
      }
    });
});

describe('Health profile five-step flow', () => {
  test('current-step validation blocks incomplete input and skip remains available', async () => {
    env = await makeEnv();
    const onExit = jest.fn(async () => undefined);
    const onProfileCompleted = jest.fn();
    await render(<Providers><HealthProfileScreen planning={createHealthPlanning(env.deps)} onExit={onExit} onProfileCompleted={onProfileCompleted} onboarding /></Providers>);
    await fireEvent.press(await screen.findByRole('button', { name: '继续' }));
    expect(screen.getByText('请先完成当前步骤，或选择稍后完善。')).toBeTruthy();
    expect(screen.getByText('请选择男或女。')).toBeTruthy();
    expect(screen.getByRole('header', { name: '先来认识你' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '稍后完善，先去记录' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    expect(onProfileCompleted).not.toHaveBeenCalled();
  });

  test('footer reserves the navigation inset and changing steps replaces the scrolled viewport', async () => {
    env = await makeEnv();
    await render(<Providers bottomInset={32}><HealthProfileScreen planning={createHealthPlanning(env.deps)} onExit={jest.fn(async () => {})} onboarding /></Providers>);
    await fireEvent.press(await screen.findByRole('tab', { name: '第4步，你平时运动多吗？' }));

    const activityScroll = screen.getByTestId('onboarding-scroll-content');
    const footer = screen.getByTestId('onboarding-fixed-footer');
    expect(within(activityScroll).queryByRole('button', { name: '继续' })).toBeNull();
    expect(within(activityScroll).getByRole('radio', { name: '高强度体力活动' })).toBeTruthy();
    expect(StyleSheet.flatten(footer.props.style).paddingBottom).toBe(32);
    expect(StyleSheet.flatten(within(footer).getByRole('button', { name: '继续' }).props.style).minHeight).toBe(54);
    expect(screen.queryByText('按通常一周的情况选择，之后可以随时修改。')).toBeNull();

    await fireEvent.scroll(activityScroll, { nativeEvent: { contentOffset: { x: 0, y: 150 } } });
    await fireEvent.press(screen.getByRole('tab', { name: '第5步，你的健康目标' }));
    const targetScroll = screen.getByTestId('onboarding-scroll-content');
    expect(targetScroll).not.toBe(activityScroll);
    expect(within(targetScroll).getByRole('header', { name: '你的健康目标' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
    const backScroll = screen.getByTestId('onboarding-scroll-content');
    expect(backScroll).not.toBe(activityScroll);
    expect(backScroll).not.toBe(targetScroll);
    expect(within(backScroll).getByRole('header', { name: '你平时运动多吗？' })).toBeTruthy();
  });

  test('five steps save a new adult profile and show BMI only while measurements are valid', async () => {
    env = await makeEnv();
    const onExit = jest.fn(async () => undefined);
    const onProfileCompleted = jest.fn();
    await render(<Providers><HealthProfileScreen planning={createHealthPlanning(env.deps)} onExit={onExit} onProfileCompleted={onProfileCompleted} onboarding /></Providers>);

    expect(screen.queryByRole('radio', { name: '不适用 / 暂不提供' })).toBeNull();
    await fireEvent.press(await screen.findByRole('radio', { name: '男' }));
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    await fireEvent.changeText(screen.getByLabelText('年龄（岁）'), '30');
    expect(screen.queryByText('营养目标适用性')).toBeNull();
    expect(screen.queryByText(/用于计算日常能量参考/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    expect(screen.queryByTestId('onboarding-bmi')).toBeNull();
    expect(screen.queryByText(/填写近期身高和体重/)).toBeNull();
    const height = screen.getByLabelText('身高（cm）');
    const weight = screen.getByLabelText('体重（kg）');
    await fireEvent.changeText(height, '170');
    expect(screen.queryByTestId('onboarding-bmi')).toBeNull();
    await fireEvent.changeText(weight, '70');
    expect(screen.getByLabelText(/BMI 24\.2，超重/)).toBeTruthy();
    await fireEvent.changeText(weight, '60');
    expect(screen.getByLabelText(/BMI 20\.8，正常/)).toBeTruthy();
    await fireEvent.changeText(height, '');
    expect(screen.queryByTestId('onboarding-bmi')).toBeNull();
    await fireEvent.changeText(height, '99');
    expect(screen.queryByTestId('onboarding-bmi')).toBeNull();
    await fireEvent.changeText(height, '170');
    expect(screen.getByLabelText(/BMI 20\.8，正常/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: '第2步，你的年龄是？' }));
    const age = screen.getByLabelText('年龄（岁）');
    await fireEvent.changeText(age, '');
    await fireEvent.press(screen.getByRole('tab', { name: '第3步，了解你的身体' }));
    expect(screen.queryByTestId('onboarding-bmi')).toBeNull();
    await fireEvent.press(screen.getByRole('tab', { name: '第2步，你的年龄是？' }));
    await fireEvent.changeText(screen.getByLabelText('年龄（岁）'), '30');
    await fireEvent.press(screen.getByRole('tab', { name: '第3步，了解你的身体' }));
    expect(screen.getByLabelText(/BMI 20\.8，正常/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    await fireEvent.press(screen.getByRole('radio', { name: '每周 3–4 次' }));
    await fireEvent.press(screen.getByRole('radio', { name: '经常走动' }));
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    await fireEvent.press(screen.getByRole('radio', { name: '健康维持' }));
    expect(screen.queryByText('确认营养目标')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '保存并预览参考目标' }));
    await screen.findByRole('header', { name: '确认营养目标' });
    expect(screen.getByText('每日目标')).toBeTruthy();
    expect(screen.getByText('蛋白质')).toBeTruthy();
    expect(onProfileCompleted).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: '确认并启用这份目标' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    expect(onProfileCompleted).toHaveBeenCalledTimes(1);
    const saved = await loadPlanningState(env.deps.db, env.clock.t);
    expect(saved.profile?.input).toMatchObject({ age: 30, heightCm: 170, weightKg: 60, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'default_adult' });
    expect(saved.current).not.toBeNull();
    expect(JSON.parse(saved.current!.input_json!).healthScope).toBe('default_adult');
  });

  test('returning to edit preserves an existing active goal until the separate confirmation', async () => {
    env = await makeEnv();
    const now = () => env!.clock.t;
    const input = { age: 30, heightCm: 170, weightKg: 70, sex: 'male' as const, activity: 'moderate' as const, goal: 'maintain' as const, healthScope: 'general' as const };
    const profile = await saveHealthProfile(env.deps.db, input, null, now());
    const draft = await prepareNutritionPlan(env.deps.db, 'original-target', profile.revision, now());
    const current = await confirmNutritionPlan(env.deps.db, draft.id, now());
    const onExit = jest.fn(async () => undefined);
    await render(<Providers><HealthProfileScreen planning={createHealthPlanning(env.deps)} onExit={onExit} initialStep={4} /></Providers>);
    await fireEvent.press(await screen.findByRole('radio', { name: '健康维持' }));
    await fireEvent.press(screen.getByRole('button', { name: '保存并预览参考目标' }));
    await screen.findByText('确认营养目标');
    expect((await loadPlanningState(env.deps.db, now())).current).toEqual(current);
    await fireEvent.press(screen.getByRole('button', { name: '返回修改资料' }));
    expect(await screen.findByRole('radio', { name: '健康维持' })).toBeTruthy();
    expect((await loadPlanningState(env.deps.db, now())).current).toEqual(current);
    expect(onExit).not.toHaveBeenCalled();
  });
});

test('unsupported draft clearly saves a profile without promising goal preview', async () => {
  env = await makeEnv();
  await saveHealthProfile(env.deps.db, { sex: 'female', age: 18, heightCm: 165, weightKg: 55, activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, env.clock.t);
  const onProfileCompleted = jest.fn();
  await render(<Providers><HealthProfileScreen planning={createHealthPlanning(env.deps)} onExit={jest.fn(async () => {})} onProfileCompleted={onProfileCompleted} initialStep={4} /></Providers>);
  const save = await screen.findByRole('button', { name: '保存档案（暂不生成目标）' });
  expect(screen.queryByRole('button', { name: '保存并预览参考目标' })).toBeNull();
  await fireEvent.press(save);
  await waitFor(() => expect(screen.getByRole('header', { name: '健康档案与目标' })).toBeTruthy());
  expect(onProfileCompleted).toHaveBeenCalledTimes(1);
  expect((await loadPlanningState(env.deps.db, env.clock.t, { includePlanDetails: true })).draft).toBeNull();
});

test('target confirmation keeps calories, macros, and both actions while removing copy', async () => {
  env = await makeEnv();
  await saveHealthProfile(env.deps.db, { sex: 'male', age: 30, heightCm: 170, weightKg: 70, activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, env.clock.t);
  await render(<Providers><HealthProfileScreen planning={createHealthPlanning(env.deps)} onExit={jest.fn(async () => {})} initialStep={4} /></Providers>);
  await fireEvent.press(await screen.findByRole('radio', { name: '合理减脂' }));
  expect(screen.queryByText(/BMI 小于 25/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '保存并预览参考目标' }));
  await screen.findByText('确认营养目标');
  for (const label of ['每日目标', '蛋白质', '脂肪', '碳水']) expect(screen.getByText(label)).toBeTruthy();
  expect(screen.queryByText(/维持热量估算/)).toBeNull();
  expect(screen.queryByText(/仅供符合适用条件的成人/)).toBeNull();
  expect(screen.getByRole('button', { name: '返回修改资料' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '确认并启用这份目标' })).toBeTruthy();
});

const existingInput = { sex: 'male' as const, age: 30, heightCm: 170, weightKg: 70, activity: 'moderate' as const, goal: 'maintain' as const };

describe.each(['heightCm', 'weightKg'] as const)('editing %s', (field) => {
  test.each(['general', 'special', 'unsure', null] as const)('normalizes legacy general and preserves safety state for healthScope=%s', async (healthScope) => {
    env = await makeEnv();
    const planning = createHealthPlanning(env.deps);
    const original = await planning.save({ ...existingInput, healthScope: 'general' }, null);
    const draft = await planning.preview(original.revision);
    await planning.confirm(draft.id);
    const profile = await planning.save({ ...existingInput, healthScope }, original.revision);
    const history = (await planning.read({ includePlanDetails: true })).history;
    const view = await render(<Providers><HealthProfileScreen planning={planning} onExit={jest.fn(async () => {})} initialStep={2} /></Providers>);
    const value = field === 'heightCm' ? 171 : 71;
    await fireEvent.changeText(await screen.findByLabelText(field === 'heightCm' ? '身高（cm）' : '体重（kg）'), String(value));
    await fireEvent.press(screen.getByRole('tab', { name: '第5步，你的健康目标' }));
    expect(screen.queryByText('营养目标适用性')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: healthScope === 'special' || healthScope === 'unsure' ? '保存档案（暂不生成目标）' : '保存并预览参考目标' }));
    const expectedScope = healthScope === 'general' || healthScope === null ? 'default_adult' : healthScope;
    await waitFor(async () => {
      expect((await planning.read()).profile?.input).toEqual({ ...profile.input, healthScope: expectedScope, [field]: value });
    });
    if (healthScope === 'general' || healthScope === null) await screen.findByText('确认营养目标');
    else await screen.findByRole('header', { name: '健康档案与目标' });
    const saved = await planning.read({ includePlanDetails: true });
    expect(saved.profile?.input.healthScope).toBe(expectedScope);
    expect(saved.current).toEqual(history[0]);
    expect(saved.history).toEqual(history);
    if (healthScope === 'special' || healthScope === 'unsure') {
      expect(saved.draft).toBeNull();
      await expect(planning.preview(saved.profile!.revision)).rejects.toMatchObject({ code: 'unsupported' });
    }
    await view.unmount();
    await render(<Providers><HealthProfileScreen planning={planning} onExit={jest.fn(async () => {})} initialStep={2} /></Providers>);
    expect(Number((await screen.findByLabelText(field === 'heightCm' ? '身高（cm）' : '体重（kg）')).props.value)).toBe(value);
    await fireEvent.press(screen.getByRole('tab', { name: '第5步，你的健康目标' }));
    expect(screen.queryByText('营养目标适用性')).toBeNull();
    expect(env.calls).toHaveLength(0);
  });
});

test('an incomplete first profile keeps the adult default while saving without a target', async () => {
  env = await makeEnv();
  const planning = createHealthPlanning(env.deps);
  await render(<Providers><HealthProfileScreen planning={planning} onExit={jest.fn(async () => {})} onboarding initialStep={4} /></Providers>);
  await fireEvent.press(await screen.findByRole('button', { name: '保存档案（暂不生成目标）' }));
  await screen.findByRole('header', { name: '健康档案与目标' });
  const saved = await planning.read({ includePlanDetails: true });
  expect(saved.profile?.input.healthScope).toBe('default_adult');
  expect(saved.profile?.eligibility).toBe('incomplete');
  expect(saved.current).toBeNull();
  expect(saved.draft).toBeNull();
});

test.each(['future-scope', undefined])('unknown stored scope %s fails closed without rewriting SQLite', async (healthScope) => {
  env = await makeEnv();
  const input = { ...existingInput, healthScope };
  const json = JSON.stringify(input);
  await env.deps.db.runAsync("INSERT INTO health_profiles(id,revision,input_json,eligibility_status,updated_at) VALUES('local',1,?,'eligible',?)", [json, env.clock.t]);
  const planning = createHealthPlanning(env.deps);
  await render(<Providers><HealthProfileScreen planning={planning} onExit={jest.fn(async () => {})} initialStep={4} /></Providers>);
  await screen.findByText('本地档案读取失败，请重试。');
  expect(screen.queryByRole('radio', { name: '适用普通成人参考目标' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^保存/ })).toBeNull();
  await expect(planning.preview(1)).rejects.toMatchObject({ code: 'corrupt' });
  expect(await env.deps.db.getFirstAsync('SELECT input_json FROM health_profiles')).toEqual({ input_json: json });
  expect(await env.deps.db.getAllAsync('SELECT * FROM nutrition_plans')).toEqual([]);
});

test.each([
  ['有特殊情况，不适用', 'special'],
  ['不确定是否适用', 'unsure'],
] as const)('the %s declaration suppresses BMI and new targets', async (label, scope) => {
  env = await makeEnv();
  const planning = createHealthPlanning(env.deps);
  const profile = await saveHealthProfile(env.deps.db, { ...existingInput, healthScope: 'general' }, null, env.clock.t);
  const prior = await prepareNutritionPlan(env.deps.db, 'prior-plan', profile.revision, env.clock.t);
  await confirmNutritionPlan(env.deps.db, prior.id, env.clock.t);
  await planning.save({ ...existingInput, healthScope: scope }, profile.revision);
  await render(<Providers><HealthProfileScreen planning={planning} onExit={jest.fn(async () => {})} initialStep={1} /></Providers>);
  await screen.findByLabelText('年龄（岁）');
  expect(screen.queryByRole('radio', { name: label })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '继续' }));
  expect(screen.queryByTestId('onboarding-bmi')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: '第5步，你的健康目标' }));
  await fireEvent.press(screen.getByRole('button', { name: '保存档案（暂不生成目标）' }));
  expect(await screen.findByText('当前暂停')).toBeTruthy();
  const saved = await planning.read({ includePlanDetails: true });
  expect(saved.profile?.input.healthScope).toBe(scope);
  expect(saved.history.map(plan => plan.id)).toEqual([prior.id]);
  expect(saved.draft).toBeNull();
});
