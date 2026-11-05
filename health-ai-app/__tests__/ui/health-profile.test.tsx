import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HealthProfileScreen } from '../../src/features/health/HealthProfileScreen.tsx';
import { confirmNutritionPlan, loadPlanningState, prepareNutritionPlan, saveHealthProfile } from '../../src/infrastructure/persistence/healthRepository.ts';
import { BackProvider, createBackRegistry } from '../../src/app/navigation/BackContext.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { makeEnv, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: 'light' } }));

let env: TestEnv | null = null;
afterEach(() => {
  env?.cleanup();
  env = null;
});

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider><BackProvider registry={createBackRegistry()}>{children}</BackProvider></MoonlightProvider>
  </SafeAreaProvider>;
}

describe('Health profile five-step flow', () => {
  test('selections and measurements advance through preview, confirmation, and persistence', async () => {
    env = await makeEnv();
    const onExit = jest.fn(async () => undefined);
    const now = () => env!.clock.t;
    const newId = () => env!.deps.newId();
    await render(<Providers><HealthProfileScreen db={env.deps.db} now={now} newId={newId} onExit={onExit} onboarding /></Providers>);

    await fireEvent.press(await screen.findByRole('radio', { name: '男' }));
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    await fireEvent.changeText(screen.getByLabelText('年龄（岁）'), '30');
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    await fireEvent.changeText(screen.getByLabelText('身高（cm）'), '170');
    await fireEvent.changeText(screen.getByLabelText('体重（kg）'), '70');
    expect(screen.getByLabelText(/BMI 24\.2/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    await fireEvent.press(screen.getByRole('radio', { name: '每周 3–4 次' }));
    await fireEvent.press(screen.getByRole('radio', { name: '经常走动' }));
    await fireEvent.press(screen.getByRole('button', { name: '继续' }));
    await fireEvent.press(screen.getByRole('radio', { name: '健康维持' }));
    await fireEvent.press(screen.getByRole('button', { name: '保存并预览参考目标' }));

    await waitFor(() => expect(screen.getByText('确认营养目标')).toBeTruthy());
    expect(screen.getByText(/每日目标/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '计算方式' })).toBeNull();
    expect(screen.queryByText('计算方式')).toBeNull();
    expect((await loadPlanningState(env.deps.db, env.clock.t)).current).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '返回修改资料' }));
    expect(await screen.findByRole('radio', { name: '健康维持' })).toBeTruthy();
    expect(screen.queryByText('确认营养目标')).toBeNull();
    expect((await loadPlanningState(env.deps.db, env.clock.t)).current).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: '保存并预览参考目标' }));
    await screen.findByText('确认营养目标');
    await fireEvent.press(screen.getByRole('button', { name: '确认并启用这份目标' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));

    const saved = await loadPlanningState(env.deps.db, env.clock.t);
    expect(saved.profile?.input).toMatchObject({ age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain' });
    expect(saved.current).not.toBeNull();
  });

  test('returning to edit preserves an existing active goal until the separate confirmation', async () => {
    env = await makeEnv();
    const now = () => env!.clock.t;
    const input = { age: 30, heightCm: 170, weightKg: 70, sex: 'male' as const, activity: 'moderate' as const, goal: 'maintain' as const, healthScope: 'general' as const };
    const profile = await saveHealthProfile(env.deps.db, input, null, now());
    const draft = await prepareNutritionPlan(env.deps.db, 'original-target', profile.revision, now());
    const current = await confirmNutritionPlan(env.deps.db, draft.id, now());
    const onExit = jest.fn(async () => undefined);
    const newId = () => env!.deps.newId();
    await render(<Providers><HealthProfileScreen db={env.deps.db} now={now} newId={newId} onExit={onExit} initialStep={4} /></Providers>);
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
  await render(<Providers><HealthProfileScreen db={env.deps.db} now={() => env!.clock.t} newId={env.deps.newId} onExit={jest.fn(async () => {})} initialStep={4} /></Providers>);
  const save = await screen.findByRole('button', { name: '保存档案（暂不生成目标）' });
  expect(screen.queryByRole('button', { name: '保存并预览参考目标' })).toBeNull();
  await fireEvent.press(save);
  await waitFor(() => expect(screen.getByRole('header', { name: '健康档案与目标' })).toBeTruthy());
  expect((await loadPlanningState(env.deps.db, env.clock.t, { includePlanDetails: true })).draft).toBeNull();
});

test('v2 confirmation shows goal note and the lifestyle-estimate footer for BMI 24–<25 weight loss', async () => {
  env = await makeEnv();
  await saveHealthProfile(env.deps.db, { sex: 'male', age: 30, heightCm: 170, weightKg: 70, activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, env.clock.t);
  await render(<Providers><HealthProfileScreen db={env.deps.db} now={() => env!.clock.t} newId={env.deps.newId} onExit={jest.fn(async () => {})} initialStep={4} /></Providers>);
  await fireEvent.press(await screen.findByRole('radio', { name: '合理减脂' }));
  expect(screen.queryByText(/BMI 小于 25/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '保存并预览参考目标' }));
  await screen.findByText('确认营养目标');
  const note = screen.getByTestId('target-method-note');
  expect(note).toHaveTextContent(/超重（24\.0≤BMI<28\.0）/);
  expect(note).toHaveTextContent(/以上为生活方式参考估算，不是医学诊断或处方$/);
});
