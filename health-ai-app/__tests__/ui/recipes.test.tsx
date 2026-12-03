import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, Animated, DeviceEventEmitter, Keyboard, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccountError } from '../../src/application/accounts/api.ts';
import { askRecipeAssistant, type RecipeAskResult } from '../../src/application/recipeAssistant.ts';
import { createVisionGateway } from '../../src/application/accounts/visionGateway.ts';
import { createRemoteRecipeCatalog } from '../../src/infrastructure/recipes/remoteCatalog.ts';
import { RECIPE_CATEGORIES, RECIPES, type RecipeCategory } from '../../src/domain/recipes/catalog.ts';
import { RecipeDetailScreen } from '../../src/features/recipes/RecipeDetailScreen.tsx';
import { RecipesScreen } from '../../src/features/recipes/RecipesScreen.tsx';
import { RecipeStack } from '../../src/features/recipes/RecipeStack.tsx';
import { useRecipeSession, type RecipeAsk } from '../../src/features/recipes/useRecipeSession.ts';
import { useRecipeResource } from '../../src/features/recipes/useRecipeResource.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { BackProvider, createBackRegistry } from '../../src/ui/navigation/BackContext.tsx';
import { makeEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

const egg = RECIPES.find(r => r.name === '炒滑蛋')!;
const onOpenKey = jest.fn();
const parentRender = jest.fn();

/** 和 App 一样：会话状态在页面之上，进入详情时食谱首页被卸载。 */
function Harness({ ask, hasKey = true, online }: { ask: RecipeAsk; hasKey?: boolean; online?: boolean }) {
  parentRender();
  const session = useRecipeSession(ask);
  const [detail, setDetail] = useState<string | null>(null);
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>
      {detail ? <RecipeDetailScreen recipeId={detail} onBack={() => setDetail(null)} />
        : <RecipesScreen session={session} hasKey={hasKey} online={online} onOpenRecipe={setDetail} onOpenKey={onOpenKey} />}
    </MoonlightProvider>
  </SafeAreaProvider>;
}
const answer = (reply: string): RecipeAskResult => ({ kind: 'ok', answer: { reply, picks: [{ id: egg.id, reason: '只需要鸡蛋和牛奶' }] } });

test('父层重绘复用食谱卡片，隐藏封面时只更新对应卡片', async () => {
  const rows = RECIPES.slice(0, 2).map(recipe => ({ ...recipe, cover_revision: 'a'.repeat(24) }));
  const cover = jest.fn((row: { id: string }) => 'https://example.invalid/' + row.id);
  const catalog = { cover, cacheBytes: async () => 0, clearCache: async () => undefined, list: async () => ({ value: { recipes: rows, catalog_version: '1' }, cached: false }),
    detail: async () => ({ value: rows[0]!, cached: false }), peek: () => undefined };
  function Cards({ hidden }: { hidden?: string }) {
    const session = useRecipeSession(null);
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><MoonlightProvider><RecipesScreen catalog={catalog} session={session} hasKey
      hiddenRecipeId={hidden} onOpenRecipe={onOpenKey} onOpenKey={onOpenKey} /></MoonlightProvider></SafeAreaProvider>;
  }
  const view = await render(<Cards />);
  await waitFor(() => expect(cover.mock.calls.length).toBeGreaterThanOrEqual(2));
  cover.mockClear();
  await view.rerender(<Cards />);
  expect(cover).not.toHaveBeenCalled();
  await view.rerender(<Cards hidden={rows[0]!.id} />);
  expect(cover.mock.calls.map(([row]) => row.id)).toEqual([rows[0]!.id]);
});

test('卸载食谱会话时取消在途请求并忽略迟到的结果', async () => {
  let finish!: (value: RecipeAskResult) => void;
  const ask = jest.fn<RecipeAsk>().mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = await renderHook(() => useRecipeSession(ask));
  let request!: Promise<void>;
  await act(() => { request = view.result.current.send('晚餐'); });
  const signal = ask.mock.calls[0]![2];
  expect(signal.aborted).toBe(false);
  await view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => {
    finish({ kind: 'failed', errorClass: 'auth', delivery: 'sent' });
    await request;
  });
});

test('食谱资源 effect 清理会中止实际请求', async () => {
  let signal: AbortSignal | undefined;
  const load = jest.fn((_force: boolean, requestSignal: AbortSignal) => {
    signal = requestSignal;
    return new Promise<never>((_, reject) => {
      requestSignal.addEventListener('abort', () => reject(requestSignal.reason), { once: true });
    });
  });
  const view = await renderHook(() => useRecipeResource(load, true));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  await view.unmount();
  expect(signal?.aborted).toBe(true);
});

test('食谱主动收起会取消找回并忽略迟到结果，自然完成和卸载行为不变', async () => {
  for (const action of ['complete', 'collapse', 'unmount'] as const) {
    let finish!: (value: RecipeAskResult) => void;
    const resume = jest.fn<(signal: AbortSignal) => Promise<RecipeAskResult>>()
      .mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const ask = jest.fn<RecipeAsk>().mockResolvedValue({ kind: 'server_pending', operationId: 'original', resume });
    const view = await renderHook(() => useRecipeSession(ask));
    let request!: Promise<void>;
    await act(() => { view.result.current.openPanel(); request = view.result.current.send('晚餐'); });
    expect(view.result.current.sending).toBe(false);
    expect(resume).toHaveBeenCalledTimes(1);
    if (action === 'collapse') {
      await act(() => { view.result.current.setDraft('未发送的新草稿'); view.result.current.collapsePanel(); });
      expect(view.result.current.panelOpen).toBe(false);
      expect(view.result.current.draft).toBe('');
      expect(view.result.current.messages).toEqual([]);
      expect(view.result.current.sending).toBe(false);
    }
    if (action === 'unmount') await view.unmount();
    expect(resume.mock.calls[0]![0].aborted).toBe(action !== 'complete');
    await act(async () => { finish(answer('已找到推荐')); await request; });
    if (action === 'complete') expect(view.result.current.messages.map(message => message.role)).toEqual(['user', 'assistant']);
    if (action === 'collapse') expect(view.result.current.messages).toEqual([]);
    if (action !== 'unmount') await view.unmount();
    expect(ask).toHaveBeenCalledTimes(1);
  }
});

test('同一次推荐在恢复中和单轮超时后重复发送都只读恢复原操作', async () => {
  let finish!: (value: RecipeAskResult) => void;
  const second = jest.fn<(signal: AbortSignal) => Promise<RecipeAskResult>>().mockResolvedValue(answer('恢复后的推荐'));
  const first = jest.fn<(signal: AbortSignal) => Promise<RecipeAskResult>>()
    .mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const ask = jest.fn<RecipeAsk>().mockResolvedValue({ kind: 'server_pending', operationId: 'original', resume: first });
  const view = await renderHook(() => useRecipeSession(ask));
  let original!: Promise<void>;
  await act(() => { original = view.result.current.send('晚餐'); });
  expect(first).toHaveBeenCalledTimes(1);

  await act(async () => { await view.result.current.send('晚餐'); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).not.toHaveBeenCalled();
  expect(view.result.current.messages.filter(message => message.role === 'user')).toHaveLength(1);

  await act(async () => {
    finish({ kind: 'server_pending', operationId: 'original', resume: second });
    await original;
  });
  expect(view.result.current.messages.map(message => message.role)).toEqual(['user', 'notice']);
  expect(second).not.toHaveBeenCalled();

  await act(async () => { await view.result.current.send('晚餐'); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  expect(view.result.current.messages.map(message => message.role === 'assistant' ? message.reply : message.text))
    .toEqual(['晚餐', '恢复后的推荐']);
  await view.unmount();
});

test.each([
  ['成功', answer('原问题的推荐')],
  ['失败或服务器取消', { kind: 'service_unavailable' }],
] as const)('第九批 P1 食谱旧操作%s，新问题被拒绝后仍保留对应结果', async (_label, terminal) => {
  let finish!: (value: RecipeAskResult) => void;
  const resume = jest.fn<(signal: AbortSignal) => Promise<RecipeAskResult>>()
    .mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const ask = jest.fn<RecipeAsk>()
    .mockResolvedValueOnce({ kind: 'server_pending', operationId: 'original', resume })
    .mockResolvedValueOnce({ kind: 'quota' });
  const view = await renderHook(() => useRecipeSession(ask));
  let original!: Promise<void>;
  await act(() => { original = view.result.current.send('原问题'); });
  await act(async () => { await view.result.current.send('新问题'); });
  expect(ask.mock.calls.map(([, question]) => question)).toEqual(['原问题', '新问题']);
  expect(resume.mock.calls[0]![0].aborted).toBe(false);
  await act(async () => { finish(terminal); await original; });
  const messages = view.result.current.messages;
  expect(messages.map(message => message.role === 'assistant' ? message.reply : message.text)).toEqual([
    '原问题', terminal.kind === 'ok' ? '原问题的推荐' : '暂时无法为你推荐食谱，稍后再试吧。',
    '新问题', 'AI 推荐额度不足，请稍后再试。',
  ]);
});

test('第九批 P1 食谱停止查询只取消被选中的操作', async () => {
  let finishFirst!: (value: RecipeAskResult) => void;
  let finishSecond!: (value: RecipeAskResult) => void;
  const resumeFirst = jest.fn<(signal: AbortSignal) => Promise<RecipeAskResult>>()
    .mockReturnValue(new Promise(resolve => { finishFirst = resolve; }));
  const resumeSecond = jest.fn<(signal: AbortSignal) => Promise<RecipeAskResult>>()
    .mockReturnValue(new Promise(resolve => { finishSecond = resolve; }));
  const ask = jest.fn<RecipeAsk>()
    .mockResolvedValueOnce({ kind: 'server_pending', operationId: 'first', resume: resumeFirst })
    .mockResolvedValueOnce({ kind: 'server_pending', operationId: 'second', resume: resumeSecond });
  await render(<Harness ask={ask} />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  for (const question of ['第一道', '第二道']) {
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), question);
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  }
  const buttons = screen.getAllByRole('button', { name: '停止查询这条推荐' });
  expect(buttons).toHaveLength(2);
  await fireEvent.press(buttons[0]!);
  expect(resumeFirst.mock.calls[0]![0].aborted).toBe(true);
  expect(resumeSecond.mock.calls[0]![0].aborted).toBe(false);
  await act(() => {
    finishFirst(answer('已取消的迟到结果'));
    finishSecond(answer('第二道的推荐'));
  });
  expect(screen.getByLabelText('第二道的推荐')).toBeTruthy();
  expect(screen.queryByLabelText('已取消的迟到结果')).toBeNull();
  expect(screen.getByText('已停止查询。服务器可能仍会完成这次推荐。')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '停止查询这条推荐' })).toBeNull();
});

test('真实会话停止查询后重发原问题仍只读恢复，旧迟到结果不上屏', async () => {
  const env = await makeEnv();
  const posts: string[] = [];
  const reads: string[] = [];
  const success = (text: string) => ({ state: 'succeeded', result: { content: JSON.stringify({ reply: text, recommendations: [] }) } });
  const visionGateway = createVisionGateway(() => 'account', async (path, body, method, signal) => {
    if (method === 'POST') {
      posts.push((body as { operation_id: string }).operation_id);
      throw new AccountError(0, 'network');
    }
    reads.push(path.split('/').at(-1)!);
    if (reads.length === 1) return { state: 'delivery_uncertain' };
    if (reads.length === 2) {
      if (!signal) throw new Error('missing recovery signal');
      return new Promise(resolve => {
        const finish = () => resolve(success('停止前的迟到推荐'));
        if (signal.aborted) finish();
        else signal.addEventListener('abort', finish, { once: true });
      });
    }
    return success('重新恢复后的推荐');
  });
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://recipes.example.test', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  const deps = { ...env.deps, recipeCatalog, visionGateway };
  const ask: RecipeAsk = (history, question, signal) => askRecipeAssistant(deps, history, question, signal);
  const view = await renderHook(() => useRecipeSession(ask));
  try {
    let original!: Promise<void>;
    await act(() => { original = view.result.current.send('晚餐'); });
    await waitFor(() => expect(reads).toHaveLength(2));
    const operationId = posts[0]!;
    await act(async () => {
      view.result.current.cancelRecovery(operationId);
      await original;
    });
    expect(view.result.current.messages.map(message => message.role === 'assistant' ? message.reply : message.text))
      .toContain('已停止查询。服务器可能仍会完成这次推荐。');
    expect(view.result.current.messages.some(message => message.role === 'assistant')).toBe(false);

    await act(async () => { await view.result.current.send('晚餐'); });
    expect(posts).toEqual([operationId]);
    expect(reads).toHaveLength(3);
    expect(reads.every(id => id === operationId)).toBe(true);
    expect(view.result.current.messages.filter(message => message.role === 'user')).toHaveLength(1);
    expect(view.result.current.messages.map(message => message.role === 'assistant' ? message.reply : message.text))
      .toEqual(['晚餐', '重新恢复后的推荐']);
  } finally {
    await view.unmount();
    env.cleanup();
  }
});

test('真实会话 GET 429 跨窗口保留 Retry-After，停止后重发仍只用原 operationId', async () => {
  jest.useFakeTimers();
  const env = await makeEnv();
  const requests: { method: string; operationId: string }[] = [];
  const visionGateway = createVisionGateway(() => 'account', async (path, body, method) => {
    const operationId = method === 'POST' ? (body as { operation_id: string }).operation_id : path.split('/').at(-1)!;
    requests.push({ method: method ?? 'GET', operationId });
    if (method === 'POST') throw new AccountError(0, 'network');
    const reads = requests.filter(request => request.method === 'GET').length;
    if (reads === 1) return { state: 'delivery_uncertain' };
    if (reads === 2) throw new AccountError(429, 'rate_limited', 60_000);
    return { state: 'succeeded', result: { content: '{"reply":"429 后恢复的推荐","recommendations":[]}' } };
  });
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://recipes.example.test', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  const deps = { ...env.deps, recipeCatalog, visionGateway };
  const ask: RecipeAsk = (history, question, signal) => askRecipeAssistant(deps, history, question, signal);
  const view = await renderHook(() => useRecipeSession(ask));
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  try {
    let original!: Promise<void>;
    await act(async () => { original = view.result.current.send('晚餐'); await flush(); });
    expect(requests.map(request => request.method)).toEqual(['POST', 'GET', 'GET']);
    const operationId = requests[0]!.operationId;

    let resumed!: Promise<void>;
    await act(async () => {
      view.result.current.cancelRecovery(operationId);
      await original;
      resumed = view.result.current.send('晚餐');
      await flush();
    });
    expect(requests).toHaveLength(3);
    await act(async () => { jest.advanceTimersByTime(29_999); await flush(); });
    expect(requests).toHaveLength(3);
    await act(async () => { jest.advanceTimersByTime(1); await flush(); await resumed; });
    expect(requests).toHaveLength(3);

    let nextWindow!: Promise<void>;
    await act(async () => { nextWindow = view.result.current.send('晚餐'); await flush(); });
    await act(async () => { jest.advanceTimersByTime(29_999); await flush(); });
    expect(requests).toHaveLength(3);
    await act(async () => { jest.advanceTimersByTime(1); await flush(); await nextWindow; });
    expect(requests).toHaveLength(3);

    await act(async () => { await view.result.current.send('晚餐'); await flush(); });
    expect(requests.map(request => request.method)).toEqual(['POST', 'GET', 'GET', 'GET']);
    expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
    expect(requests.every(request => request.operationId === operationId)).toBe(true);
    expect(view.result.current.messages.filter(message => message.role === 'user')).toHaveLength(1);
    expect(view.result.current.messages.map(message => message.role === 'assistant' ? message.reply : message.text))
      .toEqual(['晚餐', '429 后恢复的推荐']);
  } finally {
    await view.unmount();
    env.cleanup();
    jest.useRealTimers();
  }
});

test('真实会话本地结果落库暂败后，重发原问题只用原 operationId 做 GET 恢复', async () => {
  const env = await makeEnv();
  const requests: { method: string; operationId: string }[] = [];
  let finishGet: (() => void) | undefined;
  const visionGateway = createVisionGateway(() => 'account', async (path, body, method) => {
    const operationId = method === 'POST' ? (body as { operation_id: string }).operation_id : path.split('/').at(-1)!;
    requests.push({ method: method ?? 'GET', operationId });
    if (method === 'POST') {
      return { state: 'succeeded', result: { content: '{"reply":"落库恢复后的推荐","recommendations":[]}' } };
    }
    return new Promise(resolve => {
      finishGet = () => resolve({ state: 'succeeded', result: { content: '{"reply":"落库恢复后的推荐","recommendations":[]}' } });
    });
  });
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://recipes.example.test', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  let failResultWrite = true;
  const db = {
    ...env.deps.db,
    runAsync: async (sql: string, params?: Parameters<typeof env.deps.db.runAsync>[1]) => {
      if (failResultWrite && sql.startsWith('UPDATE recipe_ai_requests')) {
        failResultWrite = false;
        throw new Error('temporary-local-result-write-failure');
      }
      return env.deps.db.runAsync(sql, params);
    },
  };
  const deps = { ...env.deps, db, recipeCatalog, visionGateway };
  const ask: RecipeAsk = (history, question, signal) => askRecipeAssistant(deps, history, question, signal);
  const view = await renderHook(() => useRecipeSession(ask));
  try {
    let original!: Promise<void>;
    await act(() => { original = view.result.current.send('晚餐'); });
    await waitFor(() => expect(requests.map(request => request.method)).toEqual(['POST', 'GET']));
    const operationId = requests[0]!.operationId;

    await act(async () => { await view.result.current.send('晚餐'); });
    expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
    expect(requests.every(request => request.operationId === operationId)).toBe(true);
    await act(async () => { finishGet?.(); await original; });

    expect(requests.map(request => request.method)).toEqual(['POST', 'GET']);
    expect(await env.deps.db.getAllAsync('SELECT id FROM recipe_ai_requests')).toHaveLength(1);
    expect(view.result.current.messages.filter(message => message.role === 'user')).toHaveLength(1);
    expect(view.result.current.messages.map(message => message.role === 'assistant' ? message.reply : message.text))
      .toEqual(['晚餐', '落库恢复后的推荐']);
  } finally {
    finishGet?.();
    await view.unmount();
    env.cleanup();
  }
});

test('顶部搜索只在聚焦时显示原有的蓝色描边与光晕', async () => {
  await render(<Harness ask={jest.fn<RecipeAsk>()} />);
  const input = screen.getByLabelText('搜索菜名');
  const capsuleStyle = () => StyleSheet.flatten(input.parent?.props.style);
  expect(capsuleStyle()).toMatchObject({ borderColor: 'transparent' });
  expect(capsuleStyle().boxShadow).toBeUndefined();

  await fireEvent(input, 'focus');
  expect(capsuleStyle()).toMatchObject({
    borderColor: 'rgba(65,127,232,0.55)',
    boxShadow: '0px 0px 0px 4px rgba(65,127,232,0.12)',
  });

  await fireEvent(input, 'blur');
  expect(capsuleStyle()).toMatchObject({ borderColor: 'transparent' });
  expect(capsuleStyle().boxShadow).toBeUndefined();
});

test('Android API 27 的顶部搜索使用相同颜色与扩散范围的光晕', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(27);
  try {
    await render(<Harness ask={jest.fn<RecipeAsk>()} />);
    const input = screen.getByLabelText('搜索菜名');
    const ring = () => input.parent?.children.filter(node => typeof node !== 'string')
      .find(node => node.props.pointerEvents === 'none');

    expect(ring()).toBeUndefined();
    await fireEvent(input, 'focus');
    expect(StyleSheet.flatten(input.parent?.props.style).boxShadow).toBeUndefined();
    expect(StyleSheet.flatten(ring()?.props.style)).toMatchObject({
      position: 'absolute', inset: -5.5, borderWidth: 4, borderColor: 'rgba(65,127,232,0.12)',
    });

    await fireEvent(input, 'blur');
    expect(ring()).toBeUndefined();
  } finally {
    await screen.unmount();
    version.mockRestore();
    os.restore();
  }
});

test('离线浏览：搜索、类别筛选、空结果，点卡片进入完整教程再返回时条件还在', async () => {
  await render(<Harness ask={jest.fn<RecipeAsk>()} />);
  expect(screen.getByRole('header', { name: '食谱' })).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '炒滑蛋');
  expect(screen.getByRole('button', { name: '炒滑蛋，素菜' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '类别：饮品' }));
  expect(screen.getByText('没有找到相关食谱')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '类别：全部' }));

  await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，素菜' }));
  expect(screen.getByRole('header', { name: '炒滑蛋' })).toBeTruthy();
  // 详情按用料、步骤、小贴士分卡，难度用 5 个点表示，原文的「预估烹饪难度」行不再出现。
  expect(screen.getByLabelText('难度 1/5')).toBeTruthy();
  expect(screen.getByLabelText('用时约 5 分钟')).toBeTruthy();
  expect(screen.getByRole('header', { name: '用料' })).toBeTruthy();
  expect(screen.getByRole('header', { name: '步骤' })).toBeTruthy();
  expect(screen.getByRole('header', { name: '小贴士' })).toBeTruthy();
  expect(screen.getByText('鸡蛋')).toBeTruthy();
  expect(screen.getByLabelText('鸡蛋，4 颗')).toBeTruthy();
  expect(screen.getByLabelText('第 5 步')).toBeTruthy();
  expect(screen.getByText('翻炒至鸡蛋大致凝固后关火，装盘')).toBeTruthy();
  expect(screen.queryByText(/预估烹饪难度/)).toBeNull();
  // 返回先播退出动效，结束后才回到列表。
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await waitFor(() => expect(screen.getByLabelText('搜索菜名').props.value).toBe('炒滑蛋'));

  // 聚焦后右侧出现「取消」：清空搜索并失焦。
  await fireEvent(screen.getByLabelText('搜索菜名'), 'focus');
  await fireEvent.press(screen.getByRole('button', { name: '取消搜索' }));
  expect(screen.getByLabelText('搜索菜名').props.value).toBe('');
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '炒');
  await fireEvent.press(screen.getByRole('button', { name: '清除搜索' }));
  expect(screen.getByLabelText('搜索菜名').props.value).toBe('');
  await fireEvent.press(screen.getByRole('button', { name: '类别：饮品' }));
  expect(screen.getByRole('button', { name: '柠檬水，饮品' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '炒滑蛋，素菜' })).toBeNull();
});

test('详情的用料卡：份量在右上角，可选有小标签，括号备注和「每次制作前…」这类说明不再出现', async () => {
  const liver = RECIPES.find(r => r.name === '小炒鸡肝')!;
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider><RecipeDetailScreen recipeId={liver.id} onBack={jest.fn()} /></MoonlightProvider>
  </SafeAreaProvider>);
  expect(screen.getByText('2 人份')).toBeTruthy();
  expect(screen.getByLabelText('蒜苗，约 200g')).toBeTruthy();
  expect(screen.getByLabelText('芝麻，可选，5g')).toBeTruthy();
  expect(screen.queryByText(/每次制作前/)).toBeNull();
  expect(screen.queryByText(/喜欢吃的可以多放|也可以是味精/)).toBeNull();
});

test('AI 入口：发送才请求，连续追问带历史，详情返回保留而主动收起开始新会话', async () => {
  const ask = jest.fn<RecipeAsk>().mockResolvedValueOnce(answer('挑了一道快手菜。')).mockResolvedValueOnce(answer('这道同样不辣。'));
  await render(<Harness ask={ask} />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  // 面板里不放发送与费用说明（只在隐私页），也没有引导文案。
  expect(screen.queryByText(/产生费用|授权本次|DeepSeek/)).toBeNull();
  expect(screen.queryByText(/最多推荐 3 道/)).toBeNull();
  // 展开后只有输入框：没有标题、说明、示例问法和关闭按钮，对话区要等发出第一条才出现。
  expect(screen.queryByText(/AI 推荐食谱|试试这样问|道食谱里帮你挑/)).toBeNull();
  expect(screen.queryByRole('button', { name: /^填入：/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^关闭AI/ })).toBeNull();
  expect(screen.queryByTestId('recipe-assistant-chat')).toBeNull();
  expect(screen.getByTestId('recipe-assistant-input').props.placeholder).toBe('想吃什么？来问问我吧！');
  expect(screen.queryByText('想吃什么？来问问我吧！', { includeHiddenElements: true })).toBeNull();
  expect(screen.getByRole('button', { name: '发送' }).props.accessibilityState.disabled).toBe(true);
  expect(ask).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '有鸡蛋，做个快手菜');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByText('挑了一道快手菜。')).toBeTruthy());
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0]![0]).toEqual([]);
  expect(ask.mock.calls[0]![1]).toBe('有鸡蛋，做个快手菜');
  // 把手和对话框外都可以收起对话。
  expect(screen.getByTestId('recipe-assistant-handle')).toBeTruthy();
  expect(screen.getByRole('button', { name: '关闭 AI 对话' })).toBeTruthy();
  expect(screen.queryByText('AI 推荐食谱')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，只需要鸡蛋和牛奶' }));
  expect(screen.getByRole('header', { name: '炒滑蛋' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await waitFor(() => expect(screen.getByText('有鸡蛋，做个快手菜')).toBeTruthy());
  expect(screen.getByText('挑了一道快手菜。')).toBeTruthy();

  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '要不辣的');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByText('这道同样不辣。')).toBeTruthy());
  expect(ask.mock.calls[1]![0]).toEqual([{ question: '有鸡蛋，做个快手菜', answer: { reply: '挑了一道快手菜。', picks: [{ id: egg.id, reason: '只需要鸡蛋和牛奶' }] } }]);

  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '再推荐一道');
  await fireEvent.press(screen.getByRole('button', { name: '收起 AI 对话' }));
  await waitFor(() => expect(screen.queryByTestId('recipe-assistant-input')).toBeNull());
  expect(screen.queryByText('挑了一道快手菜。')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  expect(screen.queryByText('有鸡蛋，做个快手菜')).toBeNull();
  expect(screen.queryByText('这道同样不辣。')).toBeNull();
  expect(screen.queryByTestId('recipe-assistant-chat')).toBeNull();
  expect(screen.getByTestId('recipe-assistant-input').props.value).toBe('');
  ask.mockResolvedValueOnce({ kind: 'ok', answer: { reply: '食谱库里没有合适的。', picks: [] } });
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '全新问题');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByText('食谱库里没有合适的。')).toBeTruthy());
  expect(ask.mock.calls[2]![0]).toEqual([]);
});

test.each([
  ['仅输入框', false, '关闭 AI 输入框'],
  ['已有对话', true, '关闭 AI 对话'],
] as const)('%s聚焦输入时点外部先收键盘，再收起面板', async (_mode, hasConversation, closeLabel) => {
  const ask = jest.fn<RecipeAsk>().mockResolvedValue(answer('之前的回复'));
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  try {
    await render(<Harness ask={ask} />);
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    const input = screen.getByTestId('recipe-assistant-input');
    if (hasConversation) {
      await fireEvent.changeText(input, '先问一道菜');
      await fireEvent.press(screen.getByRole('button', { name: '发送' }));
      expect(await screen.findByText('之前的回复')).toBeTruthy();
    }
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, '晚餐草稿');
    const backdrop = () => screen.getByRole('button', { name: closeLabel });
    if (hasConversation) {
      // 浏览器点击外部时，原生失焦早于 Pressable 的 onPress。
      await fireEvent(backdrop(), 'pointerDown');
      await fireEvent(input, 'blur');
    }
    await fireEvent.press(backdrop());
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('recipe-assistant-input').props.value).toBe('晚餐草稿');

    await fireEvent.press(backdrop());
    await waitFor(() => expect(screen.queryByTestId('recipe-assistant-input')).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    expect(screen.getByTestId('recipe-assistant-input').props.value).toBe('');
    if (hasConversation) expect(screen.queryByText('之前的回复')).toBeNull();
    expect(ask).toHaveBeenCalledTimes(hasConversation ? 1 : 0);
  } finally { dismiss.mockRestore(); }
});

test('失败与在途状态在关闭时清理，旧响应不会恢复或污染新会话', async () => {
  let release: (result: RecipeAskResult) => void = () => undefined;
  const ask = jest.fn<RecipeAsk>()
    .mockResolvedValueOnce({ kind: 'failed', errorClass: 'network', delivery: 'uncertain' })
    .mockResolvedValueOnce({ kind: 'failed', errorClass: 'auth', delivery: 'sent' })
    .mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
    .mockResolvedValueOnce(answer('新会话的推荐'));
  await render(<Harness ask={ask} online />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  const send = async (text: string) => {
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), text);
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  };
  await send('吃什么');
  expect(await screen.findByText('网络不可用，请求可能已送达并计费。')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  expect(ask).toHaveBeenCalledTimes(1);

  await send('再问一次');
  expect(await screen.findByText('暂时无法为你推荐食谱，稍后再试吧。')).toBeTruthy();
  expect(ask.mock.calls[1]![0]).toEqual([]);
  expect(screen.queryByRole('button', { name: '去设置 AI 密钥' })).toBeNull();
  expect(onOpenKey).not.toHaveBeenCalled();

  await send('第三次');
  expect(screen.getByLabelText('正在等待 AI 回复')).toBeTruthy();
  // 等待时用和识别进度页同一个点阵波纹。
  expect(screen.getByTestId('thinking-wave', { includeHiddenElements: true })).toBeTruthy();
  expect(ask.mock.calls[2]![2].aborted).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: '收起 AI 对话' }));
  await waitFor(() => expect(screen.queryByTestId('recipe-assistant-input')).toBeNull());
  expect(ask.mock.calls[2]![2].aborted).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  expect(screen.queryByLabelText('正在等待 AI 回复')).toBeNull();
  expect(screen.queryByText('网络不可用，请求可能已送达并计费。')).toBeNull();
  expect(screen.queryByText('暂时无法为你推荐食谱，稍后再试吧。')).toBeNull();
  await send('新会话的问题');
  expect(await screen.findByText('新会话的推荐')).toBeTruthy();
  expect(ask.mock.calls[3]![0]).toEqual([]);
  await act(async () => { release(answer('旧会话迟到的结果')); });
  expect(screen.queryByText('旧会话迟到的结果')).toBeNull();
  expect(screen.getByText('新会话的推荐')).toBeTruthy();
  expect(ask).toHaveBeenCalledTimes(4);
});

test('S-02 关闭动画开始即取消当前对话，快速重开后旧响应仍归属旧代次', async () => {
  let releaseOld!: (result: RecipeAskResult) => void;
  const ask = jest.fn<RecipeAsk>()
    .mockImplementationOnce(() => new Promise(resolve => { releaseOld = resolve; }))
    .mockResolvedValueOnce(answer('新会话的推荐'));
  const timing = jest.spyOn(Animated, 'timing');
  await render(<Harness ask={ask} />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '旧会话');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  expect(ask.mock.calls[0]![2].aborted).toBe(false);

  await fireEvent.press(screen.getByRole('button', { name: '收起 AI 对话' }));
  expect(timing.mock.calls.some(([, config]) => config.duration === 190)).toBe(true);
  expect(ask.mock.calls[0]![2].aborted).toBe(true);
  await waitFor(() => expect(screen.queryByTestId('recipe-assistant-input')).toBeNull());

  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '新会话');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  expect(await screen.findByText('新会话的推荐')).toBeTruthy();
  await act(async () => { releaseOld(answer('旧会话迟到的推荐')); });
  expect(screen.queryByText('旧会话迟到的推荐')).toBeNull();
  expect(screen.getByText('新会话的推荐')).toBeTruthy();
  expect(ask).toHaveBeenCalledTimes(2);
  timing.mockRestore();
});

test('S-02 第四批 190ms 窗口保持旧画面并拒绝排队输入和发送，结束后空白重开', async () => {
  const env = await makeEnv();
  const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const posts: string[] = [];
  const visionGateway = createVisionGateway(() => 'account-a', async (_path, body, method) => {
    if (method !== 'POST') return { state: 'queued' };
    const question = (body as { question: string }).question;
    posts.push(question);
    const reply = question === '第一次问题' ? '第一次推荐' : question === '重开问题' ? '重开后的推荐' : '不应出现的推荐';
    return { state: 'succeeded', result: { content: JSON.stringify({ reply, recommendations: [] }) } };
  });
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  const deps = { ...env.deps, recipeCatalog, visionGateway };
  const ask: RecipeAsk = (history, question, signal) => askRecipeAssistant(deps, history, question, signal);
  let finishClose: ((result: { finished: boolean }) => void) | undefined;
  const parallel = jest.spyOn(Animated, 'parallel').mockImplementation(() => ({
    start: (callback?: (result: { finished: boolean }) => void) => { finishClose = callback; },
    stop: () => undefined,
  }) as unknown as ReturnType<typeof Animated.parallel>);
  try {
    await render(<Harness ask={ask} />);
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '第一次问题');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('第一次推荐')).toBeTruthy();
    expect(posts).toEqual(['第一次问题']);

    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '动画前排队的草稿');
    const queuedChange = screen.getByTestId('recipe-assistant-input').props.onChangeText as (text: string) => void;
    const queuedSend = () => fireEvent.press(screen.getByRole('button', { name: '发送' }));
    await fireEvent.press(screen.getByRole('button', { name: '收起 AI 对话' }));
    expect(finishClose).toBeDefined();
    await act(async () => { queuedChange('动画期间修改'); });
    await queuedSend();
    await act(async () => { await new Promise(resolve => setImmediate(resolve)); });

    const rowsDuringClose = await env.deps.db.getAllAsync('SELECT outcome FROM recipe_ai_requests');
    expect({
      oldQuestion: screen.queryByText('第一次问题') !== null,
      oldReply: screen.queryByText('第一次推荐') !== null,
      lateReply: screen.queryByText('不应出现的推荐') !== null,
      draft: screen.getByTestId('recipe-assistant-input').props.value,
      posts: posts.length,
      authorizations: rowsDuringClose.length,
    }).toEqual({ oldQuestion: true, oldReply: true, lateReply: false, draft: '动画前排队的草稿', posts: 1, authorizations: 1 });

    await act(async () => { finishClose!({ finished: true }); });
    await waitFor(() => expect(screen.queryByTestId('recipe-assistant-input')).toBeNull());
    expect(screen.queryByText('第一次推荐')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    expect(screen.getByTestId('recipe-assistant-input').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '重开问题');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('重开后的推荐')).toBeTruthy();
    expect(posts).toEqual(['第一次问题', '重开问题']);
    expect(await env.deps.db.getAllAsync('SELECT outcome FROM recipe_ai_requests')).toHaveLength(2);
  } finally {
    parallel.mockRestore();
    reduceMotion.mockResolvedValue(false);
    await screen.unmount();
    env.cleanup();
  }
});

test('S-02 第四批 关闭前已排队的发送和草稿回调也被代次围栏拒绝', async () => {
  const ask = jest.fn<RecipeAsk>().mockResolvedValueOnce(answer('保留的推荐')).mockResolvedValueOnce(answer('新会话推荐'));
  const view = await renderHook(() => useRecipeSession(ask));
  await act(async () => {
    view.result.current.openPanel();
    await view.result.current.send('第一个问题');
  });
  await act(() => { view.result.current.setDraft('关闭前的草稿'); });
  const queuedDraft = view.result.current.setDraft;
  const queuedSend = view.result.current.send;
  let closeGeneration = 0;
  await act(() => { closeGeneration = view.result.current.invalidatePanel(); });
  await act(async () => {
    queuedDraft('关闭后的修改');
    await queuedSend('关闭后的发送');
  });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(view.result.current.draft).toBe('关闭前的草稿');
  expect(view.result.current.messages.map(message => message.role)).toEqual(['user', 'assistant']);
  await act(() => { view.result.current.finishClose(closeGeneration); });
  expect(view.result.current.messages).toEqual([]);
  expect(view.result.current.draft).toBe('');
  await act(async () => {
    view.result.current.openPanel();
    await view.result.current.send('重开问题');
  });
  expect(ask).toHaveBeenCalledTimes(2);
  expect(view.result.current.messages.map(message => message.role)).toEqual(['user', 'assistant']);
});

test('S-02 第四批 动画窗口内迟到响应不改变保留画面', async () => {
  const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  let releaseOld: (result: RecipeAskResult) => void = () => undefined;
  const ask = jest.fn<RecipeAsk>()
    .mockResolvedValueOnce(answer('保留的推荐'))
    .mockImplementationOnce(() => new Promise(resolve => { releaseOld = resolve; }));
  let finishClose: ((result: { finished: boolean }) => void) | undefined;
  const parallel = jest.spyOn(Animated, 'parallel').mockImplementation(() => ({
    start: (callback?: (result: { finished: boolean }) => void) => { finishClose = callback; },
    stop: () => undefined,
  }) as unknown as ReturnType<typeof Animated.parallel>);
  try {
    await render(<Harness ask={ask} />);
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '第一个问题');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('保留的推荐')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '等待中的第二个问题');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    expect(screen.getByLabelText('正在等待 AI 回复')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: '收起 AI 对话' }));
    expect(ask.mock.calls[1]![2].aborted).toBe(true);
    expect(screen.getByText('保留的推荐')).toBeTruthy();
    expect(screen.getByText('等待中的第二个问题')).toBeTruthy();
    await act(async () => {
      releaseOld(answer('不应出现的迟到推荐'));
      await new Promise(resolve => setImmediate(resolve));
    });
    expect(screen.queryByText('不应出现的迟到推荐')).toBeNull();
    expect(screen.getByText('保留的推荐')).toBeTruthy();
    expect(screen.getByText('等待中的第二个问题')).toBeTruthy();

    await act(async () => { finishClose!({ finished: true }); });
    await waitFor(() => expect(screen.queryByTestId('recipe-assistant-input')).toBeNull());
    expect(screen.queryByText('保留的推荐')).toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
  } finally {
    releaseOld(answer('清理未完成的请求'));
    parallel.mockRestore();
    reduceMotion.mockResolvedValue(false);
    await screen.unmount();
  }
});

test('S-02 关闭动画被详情中断仍完成清理，旧回调不影响空白重开', async () => {
  const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const ask = jest.fn<RecipeAsk>().mockResolvedValueOnce(answer('中断前的推荐')).mockResolvedValueOnce(answer('重开后的推荐'));
  let finishClose: ((result: { finished: boolean }) => void) | undefined;
  const parallel = jest.spyOn(Animated, 'parallel').mockImplementation(() => ({
    start: (callback?: (result: { finished: boolean }) => void) => { if (!finishClose) finishClose = callback; },
    stop: () => undefined,
  }) as unknown as ReturnType<typeof Animated.parallel>);
  try {
    await render(<Harness ask={ask} />);
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '中断前的问题');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('中断前的推荐')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: '收起 AI 对话' }));
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '关闭窗口不应发送');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    expect(ask).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，只需要鸡蛋和牛奶' }));
    expect(screen.getByRole('header', { name: '炒滑蛋' })).toBeTruthy();
    await act(async () => { finishClose!({ finished: false }); });
    await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
    await waitFor(() => expect(screen.queryByRole('header', { name: '炒滑蛋' })).toBeNull());

    const returnedInput = screen.queryByTestId('recipe-assistant-input');
    let returnedDraft: string | null = null;
    if (returnedInput) {
      await fireEvent.changeText(returnedInput, '返回后仍无法输入');
      returnedDraft = returnedInput.props.value;
      await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    }
    expect({ inputVisible: returnedInput !== null, draft: returnedDraft, requests: ask.mock.calls.length })
      .toEqual({ inputVisible: false, draft: null, requests: 1 });

    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    expect(screen.getByTestId('recipe-assistant-input').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '重开问题');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('重开后的推荐')).toBeTruthy();
    expect(ask).toHaveBeenCalledTimes(2);

    await act(async () => { finishClose!({ finished: true }); });
    expect(screen.getByText('重开后的推荐')).toBeTruthy();
    expect(screen.getByTestId('recipe-assistant-input')).toBeTruthy();
    expect(ask).toHaveBeenCalledTimes(2);
  } finally {
    parallel.mockRestore();
    reduceMotion.mockResolvedValue(false);
    await screen.unmount();
  }
});

test('S-02 实际 UI 关闭入口在授权等待时阻止托管 POST 并记 not_sent', async () => {
  const env = await makeEnv();
  const writeStarted = Promise.withResolvers<void>();
  const releaseWrite = Promise.withResolvers<void>();
  const runAsync = env.deps.db.runAsync.bind(env.deps.db);
  let hold = true;
  env.deps.db.runAsync = (async (sql: string, params?: never[]) => {
    if (hold && /INSERT INTO recipe_ai_requests/.test(sql)) {
      hold = false;
      writeStarted.resolve();
      await releaseWrite.promise;
    }
    return runAsync(sql, params);
  }) as typeof env.deps.db.runAsync;
  const posts: string[] = [];
  const reads: string[] = [];
  const visionGateway = createVisionGateway(() => 'account-a', async (path, body, method) => {
    if (method === 'POST') {
      posts.push((body as { operation_id: string }).operation_id);
      return { state: 'succeeded', result: { content: '{"reply":"不应出现","recommendations":[]}' } };
    }
    reads.push(path.split('/').at(-1)!);
    return { state: 'queued' };
  });
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  const deps = { ...env.deps, recipeCatalog, visionGateway };
  const ask: RecipeAsk = (history, question, signal) => askRecipeAssistant(deps, history, question, signal);
  try {
    await render(<Harness ask={ask} />);
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '晚餐');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    await act(async () => { await writeStarted.promise; });
    await fireEvent.press(screen.getByRole('button', { name: '收起 AI 对话' }));
    expect(posts).toEqual([]);
    await act(async () => { releaseWrite.resolve(); });
    await waitFor(() => expect(screen.queryByTestId('recipe-assistant-input')).toBeNull());
    await waitFor(async () => {
      expect((await env.deps.db.getFirstAsync<{ outcome: string }>(
        'SELECT outcome FROM recipe_ai_requests'))?.outcome).toBe('not_sent');
    });
    expect(posts).toEqual([]);
    expect(reads).toEqual([]);
    expect((await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM recipe_ai_requests'))?.id).toBe('id-00000001');
    expect(screen.queryByText('不应出现')).toBeNull();
  } finally {
    releaseWrite.resolve();
    await screen.unmount();
    env.cleanup();
  }
});

test.each(['backdrop', 'back'] as const)('S-02 减弱动效下通过 %s 关闭仍立即取消', async entry => {
  const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const timing = jest.spyOn(Animated, 'timing');
  let finish!: (result: RecipeAskResult) => void;
  const ask = jest.fn<RecipeAsk>().mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const registry = createBackRegistry();
  try {
    await render(<BackProvider registry={registry}><Harness ask={ask} /></BackProvider>);
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '等待中的问题');
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
    if (entry === 'backdrop') await fireEvent.press(screen.getByRole('button', { name: '关闭 AI 对话' }));
    else await act(async () => { expect(registry.dispatch()).toBe(true); });
    expect(ask.mock.calls[0]![2].aborted).toBe(true);
    expect(screen.queryByTestId('recipe-assistant-input')).toBeNull();
    expect(timing.mock.calls.some(([, config]) => config.duration === 190)).toBe(false);
    await act(async () => { finish(answer('关闭后的迟到结果')); });
    expect(screen.queryByText('关闭后的迟到结果')).toBeNull();
  } finally {
    reduceMotion.mockResolvedValue(false);
    timing.mockRestore();
  }
});

test('服务不可用时在机器人消息气泡中显示提示，仍只提交一次', async () => {
  const ask = jest.fn<RecipeAsk>().mockResolvedValue({ kind: 'service_unavailable' });
  await render(<Harness ask={ask} online />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '鸡蛋能做什么？');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  const aiBubble = await screen.findByTestId('recipe-assistant-bubble');
  const userBubble = screen.getByTestId('recipe-user-bubble');
  expect(within(aiBubble).getByText('暂时无法为你推荐食谱，稍后再试吧。')).toBeTruthy();
  expect(screen.getByTestId('recipe-assistant-avatar', { includeHiddenElements: true })).toBeTruthy();
  expect(StyleSheet.flatten(aiBubble.props.style).backgroundColor).toBe('#EDF3F8');
  expect(StyleSheet.flatten(userBubble.props.style).backgroundColor).toBe('#4A729B');
  expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  expect(ask).toHaveBeenCalledTimes(1);
});

test('食谱助手离线只提示，恢复联网后仍需主动发送新问题', async () => {
  const ask = jest.fn<RecipeAsk>()
    .mockResolvedValueOnce({ kind: 'offline' })
    .mockResolvedValueOnce(answer('为你推荐炒滑蛋。'));
  const view = await render(<Harness ask={ask} online={false} />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  const input = () => screen.getByTestId('recipe-assistant-input');
  await fireEvent.changeText(input(), '晚餐想吃鸡蛋');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  expect(await screen.findByText('暂时无法连接 AI，请稍后再试')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '重试' })).toBeNull();

  await fireEvent.changeText(input(), '另一道菜的草稿');
  await view.rerender(<Harness ask={ask} online />);
  expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  expect(ask).toHaveBeenCalledTimes(1);
  expect(input().props.value).toBe('另一道菜的草稿');

  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  expect(await screen.findByText('为你推荐炒滑蛋。')).toBeTruthy();
  expect(ask.mock.calls.map(([, question]) => question)).toEqual(['晚餐想吃鸡蛋', '另一道菜的草稿']);
});

test('本地预览没有 AI 服务，输入不可用，浏览照常', async () => {
  const ask = jest.fn<RecipeAsk>();
  await render(<Harness ask={ask} hasKey={false} />);
  expect(screen.getByRole('button', { name: `${RECIPES[0]!.name}，荤菜` })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  expect(screen.getByText('当前构建未连接 AI 食谱服务。')).toBeTruthy();
  expect(screen.getByTestId('recipe-assistant-input').props.editable).toBe(false);
  expect(screen.queryByRole('button', { name: '登录轻食记' })).toBeNull();
  expect(onOpenKey).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
});


test('search and category changes stay local to the recipe screen', async () => {
  await render(<Harness ask={jest.fn<RecipeAsk>()} />);
  const initial = parentRender.mock.calls.length;
  const allChip = screen.getByRole('button', { name: '类别：全部' });
  expect(StyleSheet.flatten(allChip.props.style).backgroundColor).toBe('#17243B');
  expect(StyleSheet.flatten(within(allChip).getByText('全部').props.style).color).toBe('#FFFFFF');
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '蛋');
  await fireEvent.press(screen.getByRole('button', { name: '类别：素菜' }));
  expect(parentRender).toHaveBeenCalledTimes(initial);
});

test('AI 对话与消息滚动留在固定搜索和分类下方的内容区', async () => {
  const ask = jest.fn<RecipeAsk>().mockResolvedValue(answer('用鸡蛋可以做一道快手菜。'));
  await render(<Harness ask={ask} />);
  const content = screen.getByTestId('recipe-content');
  const search = screen.getByLabelText('搜索菜名');
  const categories = screen.getByTestId('recipe-categories');
  expect(content).not.toContainElement(search);
  expect(content).not.toContainElement(categories);

  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  const input = screen.getByTestId('recipe-assistant-input');
  await fireEvent(input, 'focus');
  await fireEvent.changeText(input, '鸡蛋能做什么？');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  expect(await screen.findByText('用鸡蛋可以做一道快手菜。')).toBeTruthy();
  const card = screen.getByTestId('recipe-assistant-card');
  expect(content).toContainElement(card);
  expect(StyleSheet.flatten(card.props.style)).toMatchObject({ maxHeight: expect.any(Number), flexShrink: 1 });
  const chat = screen.getByTestId('recipe-assistant-chat');
  expect(content).toContainElement(chat);
  expect(StyleSheet.flatten(chat.props.style)).toMatchObject({ flexGrow: 0, flexShrink: 1 });
  expect(search).toBeVisible();
  expect(categories).toBeVisible();
});

test('Android 键盘覆盖窗口时只抬高食谱内容区，收键盘后恢复', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    await render(<Harness ask={jest.fn<RecipeAsk>()} />);
    const keyboardArea = screen.getByTestId('recipe-content').parent!;
    await fireEvent(keyboardArea, 'layout', {
      persist: jest.fn(), nativeEvent: { layout: { x: 0, y: 60, width: 390, height: 720 } },
    });
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    await fireEvent(screen.getByTestId('recipe-assistant-input'), 'focus');
    await act(() => DeviceEventEmitter.emit('keyboardDidShow', {
      endCoordinates: { screenX: 0, screenY: 500, width: 390, height: 344 },
    }));
    expect(StyleSheet.flatten(keyboardArea.props.style).paddingBottom).toBe(280);
    expect(screen.getByLabelText('搜索菜名')).toBeVisible();
    // 设备若已缩小原生窗口，避让层只补剩余重叠量。
    await fireEvent(keyboardArea, 'layout', {
      persist: jest.fn(), nativeEvent: { layout: { x: 0, y: 60, width: 390, height: 440 } },
    });
    expect(StyleSheet.flatten(keyboardArea.props.style).paddingBottom).toBe(0);
    await act(() => DeviceEventEmitter.emit('keyboardDidHide'));
    expect(StyleSheet.flatten(keyboardArea.props.style).paddingBottom).toBe(0);
  } finally {
    os.restore();
  }
});

test('详情盖在列表上：打开时列表不卸载（对读屏隐藏），返回播完退出动效后回到同一个列表', async () => {
  function Stack() {
    const session = useRecipeSession(jest.fn<RecipeAsk>());
    const [id, setId] = useState<string | null>(null);
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <MoonlightProvider><RecipeStack session={session} hasKey recipeId={id} onOpenRecipe={setId} onBack={() => setId(null)} onOpenKey={onOpenKey} /></MoonlightProvider>
    </SafeAreaProvider>;
  }
  await render(<Stack />);
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '炒滑蛋');
  await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，素菜' }));
  expect(screen.getByRole('header', { name: '炒滑蛋' })).toBeTruthy();
  // 列表还在，只是对读屏隐藏。
  expect(screen.queryByLabelText('搜索菜名')).toBeNull();
  expect(screen.getByLabelText('搜索菜名', { includeHiddenElements: true }).props.value).toBe('炒滑蛋');
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  // 连点不会返回两次。
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await waitFor(() => expect(screen.queryByRole('header', { name: '炒滑蛋' })).toBeNull());
  expect(screen.getByLabelText('搜索菜名').props.value).toBe('炒滑蛋');
});

test('B-03 搜索农家一碗香进入详情后显示鸡蛋及未知用量，不伪造数量', async () => {
  await render(<Harness ask={jest.fn<RecipeAsk>()} />);
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '农家一碗香');
  await fireEvent.press(screen.getByRole('button', { name: '农家一碗香，荤菜' }));
  expect(screen.getByRole('header', { name: '农家一碗香' })).toBeTruthy();
  expect(screen.getByLabelText('鸡蛋，原文未注明用量')).toBeTruthy();
  expect(screen.getByLabelText('第 2 步')).toBeTruthy();
});

test('食谱页显示缓存食谱时不出现顶部已保存提示和刷新按钮', async () => {
  const rows = RECIPES.slice(0, 2).map(recipe => ({ ...recipe, cover_revision: 'a'.repeat(24) }));
  const catalog = {
    cover: (row: { id: string }) => 'https://example.invalid/' + row.id,
    cacheBytes: async () => 0,
    clearCache: async () => undefined,
    list: async () => ({ value: { recipes: rows, catalog_version: '1' }, cached: true }),
    detail: async () => ({ value: rows[0]!, cached: true }),
    peek: () => undefined,
  };
  function CachedRecipes() {
    const session = useRecipeSession(null);
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <MoonlightProvider><RecipesScreen catalog={catalog} managed session={session} hasKey online={false}
        onOpenRecipe={jest.fn()} onOpenKey={jest.fn()} /></MoonlightProvider>
    </SafeAreaProvider>;
  }
  await render(<CachedRecipes />);
  expect(await screen.findByRole('button', { name: `${rows[0]!.name}，荤菜` })).toBeTruthy();
  expect(screen.queryByText('正在显示已保存的食谱')).toBeNull();
  expect(screen.queryByRole('button', { name: '刷新' })).toBeNull();
});

test('Android 食谱搜索与 AI 输入框使用各自的字形留白', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    await render(<Harness ask={jest.fn<RecipeAsk>()} />);
    const searchStyle = StyleSheet.flatten(screen.getByLabelText('搜索菜名').props.style);
    expect(searchStyle).toMatchObject({ height: 38, paddingVertical: 0, paddingTop: 5 });
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    const input = screen.getByTestId('recipe-assistant-input');
    const inputStyle = StyleSheet.flatten(input.props.style);
    expect(inputStyle.minHeight).toBeGreaterThanOrEqual(36);
    expect(inputStyle.paddingTop).toBeGreaterThan(inputStyle.paddingBottom);
    await fireEvent.changeText(input, '多行文字\nHgpq42');
    expect(input.props.value).toBe('多行文字\nHgpq42');
    expect(input.props.multiline).toBe(true);
    expect(StyleSheet.flatten(input.props.style).maxHeight).toBeGreaterThan(36);
  } finally {
    await screen.unmount();
    os.restore();
  }
});

test('AI 输入框保持原生字体度量与光标对齐，连续快速展开收起及断网/重新认证提示正确', async () => {
  const openLogin = jest.fn();
  const ask = jest.fn<RecipeAsk>()
    .mockResolvedValueOnce({ kind: 'offline' })
    .mockResolvedValueOnce({ kind: 'sign_in' });
  function ManagedRecipes({ online }: { online: boolean }) {
    const session = useRecipeSession(ask);
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <MoonlightProvider><RecipesScreen managed session={session} hasKey online={online}
        onOpenRecipe={jest.fn()} onOpenKey={openLogin} /></MoonlightProvider>
    </SafeAreaProvider>;
  }
  await render(<ManagedRecipes online={false} />);

  // 连续快速展开与收起：断网已登录状态不显示未登录提示，单击空白区域立即收起。
  for (let i = 0; i < 3; i++) {
    await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
    expect(screen.queryByText(/登录轻食记后可使用/)).toBeNull();
    expect(screen.queryByRole('button', { name: '登录轻食记' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '关闭 AI 输入框' }));
    expect(screen.queryByTestId('recipe-assistant-input')).toBeNull();
  }

  // 输入框使用原生 placeholder 与原生字体度量（includeFontPadding=true、无显式 lineHeight、无偏移 transform），
  // 中文、英文、数字、换行与删除回到空态期间均保持 textAlignVertical=center。
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  const input = screen.getByTestId('recipe-assistant-input');
  expect(input.props.placeholder).toBe('想吃什么？来问问我吧！');
  expect(input.props.multiline).toBe(true);
  expect(input.props.textAlignVertical).toBe('center');
  const inputStyle = StyleSheet.flatten(input.props.style);
  expect(inputStyle).toMatchObject({ fontSize: 16, includeFontPadding: true, padding: 0, paddingVertical: 0, paddingTop: 0, paddingBottom: 0, textAlignVertical: 'center' });
  expect(inputStyle.lineHeight).toBeUndefined();
  expect(inputStyle.transform).toBeUndefined();
  await fireEvent.changeText(input, '低脂晚餐 123\nabc');
  expect(screen.getByTestId('recipe-assistant-input').props.textAlignVertical).toBe('center');
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '');
  expect(screen.getByTestId('recipe-assistant-input').props.textAlignVertical).toBe('center');
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '断网测试');
  expect(screen.getByTestId('recipe-assistant-input').props.textAlignVertical).toBe('center');

  // 主动发送时在浅蓝色气泡中提示断网，不出现登录入口。
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  const offlineBubble = await screen.findByTestId('recipe-assistant-bubble');
  expect(within(offlineBubble).getByText('暂时无法连接 AI，请稍后再试')).toBeTruthy();
  expect(StyleSheet.flatten(offlineBubble.props.style).backgroundColor).toBe('#EDF3F8');
  expect(screen.queryByRole('button', { name: '登录轻食记' })).toBeNull();

  // 真正需要重新认证时，在浅蓝色气泡下提供轻量登录入口。
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '需要登录');
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  expect(await screen.findByText('登录轻食记后可使用 AI 食谱推荐。')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '登录轻食记' }));
  expect(openLogin).toHaveBeenCalledTimes(1);
});

test('分类栏随列表滚动方向收展，切页重建保留选中和横向滚动', async () => {
  const springSpy = jest.spyOn(Animated, 'spring');
  const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const chipLabels = ['全部', ...RECIPE_CATEGORIES.map(c => c.label)];
  const measureChips = async () => {
    let x = 20;
    for (const label of chipLabels) {
      const width = label.length * 16 + 28;
      await fireEvent(screen.getByRole('button', { name: `类别：${label}` }), 'layout', {
        nativeEvent: { layout: { x, y: 6, width, height: 36 } },
      });
      x += width + 8;
    }
  };

  function TabSwitcher() {
    const session = useRecipeSession(null);
    const [tab, setTab] = useState<'recipes' | 'other'>('recipes');
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <MoonlightProvider>
        {tab === 'recipes' ? <RecipesScreen session={session} hasKey onOpenRecipe={jest.fn()} onOpenKey={onOpenKey} /> : null}
        <Pressable accessibilityRole="button" accessibilityLabel="切换测试页" onPress={() => setTab(prev => prev === 'recipes' ? 'other' : 'recipes')}>
          <Text>切换</Text>
        </Pressable>
      </MoonlightProvider>
    </SafeAreaProvider>;
  }

  try {
    await render(<TabSwitcher />);
    // 初次测量完成前显示静态选中态，测量完成后直接落位胶囊，不触发弹簧初始化动画。
    expect(screen.queryByTestId('category-pill', { includeHiddenElements: true })).toBeNull();
    springSpy.mockClear();
    await measureChips();
    expect(screen.getByTestId('category-pill', { includeHiddenElements: true })).toBeTruthy();
    expect(springSpy).not.toHaveBeenCalled();

    // 布局复测不触发分类切换动画。
    await measureChips();
    expect(springSpy).not.toHaveBeenCalled();

    // 用户主动切换分类时播放胶囊滑动弹簧动画。
    await fireEvent.press(screen.getByRole('button', { name: '类别：甜品' }));
    expect(springSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: '类别：甜品' }).props.accessibilityState.selected).toBe(true);

    // 横向滚动分类栏并向下滚动食谱列表。
    await fireEvent.scroll(screen.getByTestId('recipe-category-scroll'), {
      nativeEvent: { contentOffset: { x: 220, y: 0 }, contentSize: { width: 900, height: 54 }, layoutMeasurement: { width: 390, height: 54 } },
    });
    const scrollList = (y: number) => fireEvent.scroll(screen.getByTestId('recipe-list'), {
      nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 9000 }, layoutMeasurement: { width: 390, height: 600 } },
    });
    await scrollList(320);
    expect(screen.queryByRole('button', { name: '类别：甜品' })).toBeNull();

    // 离开食谱页再切回：首帧即有胶囊且分类栏保持可见，不重播初始化弹簧动画。
    await fireEvent.press(screen.getByRole('button', { name: '切换测试页' }));
    expect(screen.queryByTestId('recipe-categories', { includeHiddenElements: true })).toBeNull();
    springSpy.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: '切换测试页' }));

    expect(screen.getByTestId('recipe-categories')).toBeVisible();
    expect(screen.getByTestId('category-pill', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '类别：甜品' }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('recipe-category-scroll').props.contentOffset).toEqual({ x: 220, y: 0 });
    expect(springSpy).not.toHaveBeenCalled();

    const strip = () => screen.getByTestId('recipe-categories', { includeHiddenElements: true });
    expect(StyleSheet.flatten(strip().parent?.props.style)).toMatchObject({ overflow: 'hidden' });
    const expectSlide = (y: number) => {
      const style = StyleSheet.flatten(strip().props.style);
      expect(style.transform[0].translateY).toBeCloseTo(y);
      expect(style.opacity ?? 1).toBe(1);
    };
    await fireEvent(strip(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 64 } } });
    // 恢复位置和微小抖动不收起分类栏。
    for (const offset of [0, 320, 326]) {
      await scrollList(offset);
      expectSlide(0);
    }
    // 上滑跟随手势，反向时从中间位置返回，始终保持原透明度。
    await scrollList(344);
    expectSlide(-24);
    await scrollList(334);
    expectSlide(-14);
    await scrollList(500);
    await scrollList(496);
    expectSlide(-64);
    expect(strip().props.pointerEvents).toBe('none');
    expect(screen.queryByRole('button', { name: '类别：甜品' })).toBeNull();
    await scrollList(473);
    expectSlide(-37);
    await scrollList(420);
    expectSlide(0);
    expect(screen.getByRole('button', { name: '类别：甜品' })).toBeVisible();
    await scrollList(8400);
    await scrollList(8450);
    await scrollList(8400);
    expect(screen.queryByRole('button', { name: '类别：甜品' })).toBeNull();
    await scrollList(8300);
    expect(screen.getByRole('button', { name: '类别：甜品' })).toBeVisible();
    await scrollList(8390);
    await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '蛋');
    expectSlide(0);
  } finally {
    springSpy.mockRestore();
    reduceMotion.mockResolvedValue(false);
  }
});

test('减少动态效果时分类栏直接收起，从列表中途下滑可直接展开', async () => {
  const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  try {
    await render(<Harness ask={jest.fn<RecipeAsk>()} />);
    for (const [y, visible] of [[28, false], [240, false], [215, true]] as const) {
      await fireEvent.scroll(screen.getByTestId('recipe-list'), {
        nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 9000 }, layoutMeasurement: { width: 390, height: 600 } },
      });
      const strip = screen.getByTestId('recipe-categories', { includeHiddenElements: true });
      expect(StyleSheet.flatten(strip.props.style).transform[0].translateY).toBeCloseTo(visible ? 0 : -54);
      expect(strip.props.pointerEvents).toBe(visible ? 'auto' : 'none');
    }
  } finally {
    reduceMotion.mockResolvedValue(false);
  }
});

test('失效食谱分类在恢复时回退到全部：胶囊、无障碍选中态、本地筛选与托管请求保持一致', async () => {
  const obsolete = 'removed_legacy_category' as unknown as RecipeCategory;

  // 1. 会话层 saveFilters / savedFilters 规范化失效类别
  const hook = await renderHook(() => useRecipeSession(null));
  await act(async () => { hook.result.current.saveFilters('蛋', obsolete); });
  expect(hook.result.current.savedFilters()).toEqual({ query: '蛋', category: null });
  await hook.unmount();

  // 2. 本地模式：即便外部 session 返回了失效类别，页面仍正常渲染、全部芯片与胶囊为选中态、本地仍展示匹配食谱
  function LocalWithObsoleteCategory() {
    const base = useRecipeSession(null);
    const poisoned = { ...base, savedFilters: () => ({ query: '', category: obsolete }) };
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <MoonlightProvider>
        <RecipesScreen session={poisoned} hasKey onOpenRecipe={onOpenKey} onOpenKey={onOpenKey} />
      </MoonlightProvider>
    </SafeAreaProvider>;
  }
  const localView = await render(<LocalWithObsoleteCategory />);
  expect(screen.getByRole('button', { name: '类别：全部' }).props.accessibilityState.selected).toBe(true);
  for (const cat of RECIPE_CATEGORIES) {
    expect(screen.getByRole('button', { name: `类别：${cat.label}` }).props.accessibilityState.selected).toBe(false);
  }
  let chipX = 20;
  for (const label of ['全部', ...RECIPE_CATEGORIES.map(c => c.label)]) {
    const width = label.length * 16 + 28;
    await fireEvent(screen.getByRole('button', { name: `类别：${label}` }), 'layout', {
      nativeEvent: { layout: { x: chipX, y: 6, width, height: 36 } },
    });
    chipX += width + 8;
  }
  expect(screen.getByTestId('category-pill', { includeHiddenElements: true })).toBeTruthy();
  // 至少展示首屏本地匹配食谱
  expect(screen.getByText(RECIPES[0]!.name)).toBeTruthy();
  await localView.unmount();

  // 3. 托管模式：恢复失效类别时请求不携带无效 category 参数
  const env = await makeEnv();
  const requestedUrls: string[] = [];
  const rows = RECIPES.slice(0, 2).map((recipe, index) => ({
    id: `r${String(index + 1).padStart(8, '0')}`, name: recipe.name, category: recipe.category,
    difficulty: recipe.difficulty, ingredients: recipe.ingredients, alcoholic: recipe.alcoholic, cover_revision: 'a'.repeat(24),
  }));
  const catalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
    async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ catalog_version: '1', recipes: rows }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });
  try {
    function HostedWithObsoleteCategory() {
      const base = useRecipeSession(null);
      const poisoned = { ...base, savedFilters: () => ({ query: '', category: obsolete }) };
      return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <MoonlightProvider>
          <RecipesScreen catalog={catalog} online session={poisoned} hasKey onOpenRecipe={onOpenKey} onOpenKey={onOpenKey} />
        </MoonlightProvider>
      </SafeAreaProvider>;
    }
    const hostedView = await render(<HostedWithObsoleteCategory />);
    await waitFor(() => expect(requestedUrls.length).toBeGreaterThanOrEqual(1));
    expect(requestedUrls[0]).toBe('https://hk.example.com/v1/recipes');
    expect(requestedUrls.some(url => url.includes('category='))).toBe(false);
    expect(screen.getByRole('button', { name: '类别：全部' }).props.accessibilityState.selected).toBe(true);
    expect(await screen.findByText(rows[0]!.name)).toBeTruthy();
    await hostedView.unmount();

    // 直接调用 catalog.list 传入失效 category 也不携带无效参数
    requestedUrls.length = 0;
    await catalog.list('', obsolete, true);
    expect(requestedUrls).toEqual(['https://hk.example.com/v1/recipes']);
  } finally {
    env.cleanup();
  }
});
