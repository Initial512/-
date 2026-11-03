import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HealthProfileScreen } from '../../src/features/health/HealthProfileScreen.tsx';
import { loadPlanningState } from '../../src/infrastructure/persistence/healthRepository.ts';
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
    await fireEvent.press(screen.getByRole('button', { name: '确认并启用这份目标' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));

    const saved = await loadPlanningState(env.deps.db, env.clock.t);
    expect(saved.profile?.input).toMatchObject({ age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain' });
    expect(saved.current).not.toBeNull();
  });
});
