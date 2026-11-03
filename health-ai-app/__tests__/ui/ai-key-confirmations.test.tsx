import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AiKeyScreen } from '../../src/features/me/AiKeyScreen.tsx';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { setKeyPauseReason } from '../../src/infrastructure/persistence/mealRepository.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { makeEnv, TEST_KEY, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

let env: TestEnv | null = null;
afterEach(() => {
  env?.cleanup();
  env = null;
});

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

describe('AI Key retest and authorized-task recovery confirmations', () => {
  test('cancel sends nothing; retest sends once; resuming old work needs a separate confirmation', async () => {
    env = await makeEnv();
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const photo = await writeFakePhoto(env.srcDir, 'synthetic-authorized-ui.jpg');
    await submitPhoto(env.deps, {
      clientOpId: 'ui-authorized-meal',
      sourceUri: photo,
      captureSource: 'camera',
      width: 10,
      height: 10,
      capturedAtUtc: null,
      recognizeWithConsent: true,
    });
    await setKeyPauseReason(env.deps.db, 'auth');
    const onStartQueue = jest.fn();
    const onChanged = jest.fn();
    await render(<Providers><AiKeyScreen deps={env.deps} failedCount={0} onBack={jest.fn()} onPrivacy={jest.fn()}
      onStartQueue={onStartQueue} onChanged={onChanged} /></Providers>);

    const retestButton = await screen.findByRole('button', { name: '重新测试' });
    await fireEvent.press(retestButton);
    expect(await screen.findByText(/另外有 1 条此前已授权的任务/)).toBeTruthy();
    expect(env.calls).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: '取消' }));
    expect(env.calls).toHaveLength(0);
    expect(onStartQueue).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: '重新测试' }));
    const confirmRetest = await screen.findByRole('button', { name: '同意并测试' });
    await fireEvent.press(confirmRetest);
    await waitFor(() => expect(env!.calls).toHaveLength(1));
    expect(await screen.findByText('继续处理已授权任务？')).toBeTruthy();
    expect(screen.getByText(/测试成功。之前已授权的任务仍暂停/)).toBeTruthy();
    expect(onStartQueue).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: '稍后' }));
    await waitFor(() => expect(screen.queryByText('继续处理已授权任务？')).toBeNull());
    expect(env.calls).toHaveLength(1);
    expect(onStartQueue).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: '继续处理 1 条已授权任务' }));
    expect(await screen.findByText('继续处理已授权任务？')).toBeTruthy();
    expect(env.calls).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: /^继续处理$/ }));
    await waitFor(() => expect(onStartQueue).toHaveBeenCalledTimes(1));
    expect(env.calls).toHaveLength(1); // The queue runner is not invoked by this component test.
    expect(onChanged).toHaveBeenCalled();
  });
});
