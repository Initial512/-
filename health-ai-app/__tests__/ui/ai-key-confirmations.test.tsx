import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as keySetup from '../../src/application/keySetup.ts';
import { deleteApiKey } from '../../src/application/keyAndMaintenance.ts';
import { AiKeyScreen } from '../../src/features/me/AiKeyScreen.tsx';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { setKeyPauseReason } from '../../src/infrastructure/persistence/mealRepository.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { makeEnv, okCompletion, TEST_KEY, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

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
    expect(await screen.findByText('解除识别暂停？')).toBeTruthy();
    expect(screen.getAllByText(/请解除识别暂停/).length).toBeGreaterThan(0);
    expect(onStartQueue).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: '稍后' }));
    await waitFor(() => expect(screen.queryByText('解除识别暂停？')).toBeNull());
    expect(env.calls).toHaveLength(1);
    expect(onStartQueue).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: '解除识别暂停' }));
    expect(await screen.findByText('解除识别暂停？')).toBeTruthy();
    expect(env.calls).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: /^解除暂停$/ }));
    await waitFor(() => expect(onStartQueue).not.toHaveBeenCalled());
    expect(env.calls).toHaveLength(1); // The queue runner is not invoked by this component test.
    expect(onChanged).toHaveBeenCalled();
  });
});

test('delete Key and security scan failures give visible feedback', async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  await render(<Providers><AiKeyScreen deps={env.deps} failedCount={0} onBack={jest.fn()} onPrivacy={jest.fn()} onStartQueue={jest.fn()} onChanged={jest.fn()} /></Providers>);
  await fireEvent.press(await screen.findByRole('button', { name: '删除 Key' }));
  jest.spyOn(env.deps.keys, 'remove').mockRejectedValueOnce(new Error('secure storage failed'));
  await fireEvent.press(screen.getByRole('button', { name: '删除' }));
  expect(await screen.findByText('删除 Key 失败，请重试。')).toBeTruthy();
  expect(screen.queryByRole('header', { name: '删除这个 Key？' })).toBeNull();
  jest.spyOn(env.deps.keys, 'load').mockRejectedValueOnce(new Error('secure storage failed'));
  await fireEvent.press(screen.getByRole('button', { name: 'Key 安全自检' }));
  expect(await screen.findByText('Key 安全自检失败，请重试。')).toBeTruthy();
  expect(env.calls).toHaveLength(0);
});


test.each(['稍后', '解除暂停'])('authorized task recovery failure for %s is visible and never starts the queue', async decision => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  await setKeyPauseReason(env.deps.db, 'awaiting_resume_confirmation');
  const onStartQueue = jest.fn();
  await render(<Providers><AiKeyScreen deps={env.deps} failedCount={0} onBack={jest.fn()} onPrivacy={jest.fn()} onStartQueue={onStartQueue} onChanged={jest.fn()} /></Providers>);
  await fireEvent.press(await screen.findByRole('button', { name: '解除识别等待' }));
  const resolve = jest.spyOn(keySetup, 'resolveAuthorizedQueueResume').mockRejectedValueOnce(new Error('storage failed'));
  await fireEvent.press(screen.getByRole('button', { name: decision }));
  expect(await screen.findByText(decision === '稍后' ? '无法保持任务暂停，请重新读取状态后重试。' : '无法恢复已授权任务，请重试。')).toBeTruthy();
  expect(screen.queryByRole('header', { name: '解除识别暂停？' })).toBeNull();
  expect(onStartQueue).not.toHaveBeenCalled(); expect(env.calls).toHaveLength(0);
  resolve.mockRestore();
});

test('a verified Key screen has no automatic recognition switch', async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  await render(<Providers><AiKeyScreen deps={env.deps} failedCount={0} onBack={jest.fn()} onPrivacy={jest.fn()} onChanged={jest.fn()} /></Providers>);
  await screen.findByRole('button', { name: '替换 Key' });
  expect(screen.queryByRole('button', { name: '关闭自动识别' })).toBeNull();
  expect(screen.queryByRole('button', { name: '同意费用并开启自动识别' })).toBeNull();
  expect(env.calls).toHaveLength(0);
});

test('SEC-01: busy confirmation blocks dismissal; after a forced route remount, delete invalidates the old callback', async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  let release!: (response: ReturnType<typeof okCompletion>) => void;
  env.setResponder(() => new Promise(resolve => { release = resolve; }));
  const originalConfirm = keySetup.confirmKeySetup;
  let old!: ReturnType<typeof keySetup.confirmKeySetup>;
  const confirm = jest.spyOn(keySetup, 'confirmKeySetup').mockImplementation((...args) => {
    old = originalConfirm(...args); return old;
  });
  const onBack = jest.fn(); const onChanged = jest.fn();
  const view = () => <Providers><AiKeyScreen deps={env!.deps} failedCount={0} onBack={onBack}
    onPrivacy={jest.fn()} onChanged={onChanged} /></Providers>;
  const first = await render(view());
  await fireEvent.press(await screen.findByRole('button', { name: '替换 Key' }));
  await fireEvent.changeText(screen.getByLabelText('DeepSeek API Key 输入框'), 'sk-synthetic-sec01-ui-replacement');
  await fireEvent.press(screen.getByRole('button', { name: '测试并保存' }));
  await fireEvent.press(await screen.findByRole('button', { name: '同意并测试' }));
  await waitFor(() => expect(env!.calls).toHaveLength(1));
  await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  let modal = screen.getByText('测试这个 Key？');
  while (modal.parent && typeof modal.props.onRequestClose !== 'function') modal = modal.parent;
  await fireEvent(modal, 'requestClose');
  expect(screen.getByText('测试这个 Key？')).toBeTruthy();
  expect(onBack).not.toHaveBeenCalled();

  // An external route/lifetime change, not proof that a busy native Modal allows normal Back taps.
  await first.unmount();
  await render(view());
  await fireEvent.press(await screen.findByRole('button', { name: '删除 Key' }));
  await fireEvent.press(screen.getByRole('button', { name: '删除' }));
  await screen.findByText('已删除 Key。已有记录都保留。');
  expect(env.secrets.dump().size).toBe(0);
  await act(async () => { release(okCompletion('synthetic verification ok')); await old; });
  expect((await old).kind).toBe('superseded');
  expect(env.secrets.dump().size).toBe(0);
  expect(await env.deps.keys.verifiedInstance()).toBeNull();
  expect(env.calls).toHaveLength(1);
  confirm.mockRestore();
});

test('SEC-01: mounted UI reports an invalidated result without claiming the deleted Key was saved', async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  let release!: (response: ReturnType<typeof okCompletion>) => void;
  env.setResponder(() => new Promise(resolve => { release = resolve; }));
  const onChanged = jest.fn();
  await render(<Providers><AiKeyScreen deps={env.deps} failedCount={0} onBack={jest.fn()}
    onPrivacy={jest.fn()} onChanged={onChanged} /></Providers>);
  await fireEvent.press(await screen.findByRole('button', { name: '替换 Key' }));
  await fireEvent.changeText(screen.getByLabelText('DeepSeek API Key 输入框'), 'sk-synthetic-sec01-ui-replacement');
  await fireEvent.press(screen.getByRole('button', { name: '测试并保存' }));
  await fireEvent.press(await screen.findByRole('button', { name: '同意并测试' }));
  await waitFor(() => expect(env!.calls).toHaveLength(1));
  await act(async () => { await deleteApiKey(env!.deps); release(okCompletion('synthetic verification ok')); });
  expect(await screen.findByText('Key 操作已失效，测试结果未保存。请重新读取当前状态。')).toBeTruthy();
  expect(screen.queryByText('测试成功，Key 已保存。')).toBeNull();
  expect(env.secrets.dump().size).toBe(0);
  expect(env.calls).toHaveLength(1);
});
