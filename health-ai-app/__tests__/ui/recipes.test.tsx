import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { RecipeAskResult } from '../../src/application/recipeAssistant.ts';
import { RECIPES } from '../../src/domain/recipes/catalog.ts';
import { RecipeDetailScreen } from '../../src/features/recipes/RecipeDetailScreen.tsx';
import { RecipesScreen } from '../../src/features/recipes/RecipesScreen.tsx';
import { RecipeStack } from '../../src/features/recipes/RecipeStack.tsx';
import { useRecipeSession, type RecipeAsk } from '../../src/features/recipes/useRecipeSession.ts';
import { useRecipeResource } from '../../src/features/recipes/useRecipeResource.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

const egg = RECIPES.find(r => r.name === '炒滑蛋')!;
const onKeyChanged = jest.fn();
const onOpenKey = jest.fn();
const parentRender = jest.fn();

/** 和 App 一样：会话状态在页面之上，进入详情时食谱首页被卸载。 */
function Harness({ ask, hasKey = true }: { ask: RecipeAsk; hasKey?: boolean }) {
  parentRender();
  const session = useRecipeSession(ask, onKeyChanged);
  const [detail, setDetail] = useState<string | null>(null);
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>
      {detail ? <RecipeDetailScreen recipeId={detail} onBack={() => setDetail(null)} />
        : <RecipesScreen session={session} hasKey={hasKey} onOpenRecipe={setDetail} onOpenKey={onOpenKey} />}
      <Pressable accessibilityRole="button" accessibilityLabel="测试：关闭面板" onPress={session.closePanel} />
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
    const session = useRecipeSession(null, onKeyChanged);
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
  const onKeyStateChanged = jest.fn();
  const view = await renderHook(() => useRecipeSession(ask, onKeyStateChanged));
  let request!: Promise<void>;
  await act(() => { request = view.result.current.send('晚餐'); });
  const signal = ask.mock.calls[0]![2];
  expect(signal.aborted).toBe(false);
  await view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => {
    finish({ kind: 'failed', errorClass: 'auth', delivery: 'sent', keyPaused: true });
    await request;
  });
  expect(onKeyStateChanged).not.toHaveBeenCalled();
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

test('食谱显示已恢复的结果，关闭面板或卸载会话时取消结果找回', async () => {
  for (const action of ['complete', 'close', 'unmount'] as const) {
    let finish!: (value: RecipeAskResult) => void;
    const resume = jest.fn<(signal: AbortSignal) => Promise<RecipeAskResult>>()
      .mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const ask = jest.fn<RecipeAsk>().mockResolvedValue({ kind: 'server_pending', operationId: 'original', resume });
    const view = await renderHook(() => useRecipeSession(ask, onKeyChanged));
    let request!: Promise<void>;
    await act(() => { request = view.result.current.send('晚餐'); });
    expect(view.result.current.sending).toBe(false);
    expect(resume).toHaveBeenCalledTimes(1);
    if (action === 'close') await act(() => view.result.current.closePanel());
    if (action === 'unmount') await view.unmount();
    expect(resume.mock.calls[0]![0].aborted).toBe(action !== 'complete');
    await act(async () => { finish(answer('已找到推荐')); await request; });
    if (action !== 'unmount') {
      expect(view.result.current.messages.map(message => message.role)).toEqual(action === 'close' ? [] : ['user', 'assistant']);
      await view.unmount();
    }
    expect(ask).toHaveBeenCalledTimes(1);
  }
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
  const view = await renderHook(() => useRecipeSession(ask, onKeyChanged));
  let original!: Promise<void>;
  await act(() => { original = view.result.current.send('原问题'); });
  await act(async () => { await view.result.current.send('新问题'); });
  expect(ask.mock.calls.map(([, question]) => question)).toEqual(['原问题', '新问题']);
  expect(resume.mock.calls[0]![0].aborted).toBe(false);
  await act(async () => { finish(terminal); await original; });
  const messages = view.result.current.messages;
  expect(messages.map(message => message.role === 'assistant' ? message.reply : message.text)).toEqual([
    '原问题', terminal.kind === 'ok' ? '原问题的推荐' : '食谱推荐服务暂时不可用，请稍后重试。',
    '新问题', 'AI 推荐额度不足，请求没有提交。搜索和浏览食谱不受影响，请稍后再试。',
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

test('AI 入口：点光球只展开一个输入框，点发送才请求，连续追问带历史，进详情返回后对话还在，关闭即清除', async () => {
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
  expect(screen.getByText('想吃什么？来问问我吧！',{includeHiddenElements:true})).toBeTruthy();
  expect(screen.getByTestId('recipe-assistant-input').props.placeholder).toBeUndefined();
  expect(screen.getByRole('button', { name: '发送' }).props.accessibilityState.disabled).toBe(true);
  expect(ask).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '有鸡蛋，做个快手菜');
  expect(screen.queryByText('想吃什么？来问问我吧！',{includeHiddenElements:true})).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByText('挑了一道快手菜。')).toBeTruthy());
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0]![0]).toEqual([]);
  expect(ask.mock.calls[0]![1]).toBe('有鸡蛋，做个快手菜');
  // 对话区顶上只有拖动把手，没有标题栏。
  expect(screen.getByTestId('recipe-assistant-handle')).toBeTruthy();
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

  await fireEvent.press(screen.getByRole('button', { name: '测试：关闭面板' }));
  expect(screen.queryByText('挑了一道快手菜。')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  expect(screen.queryByText('有鸡蛋，做个快手菜')).toBeNull();
  // 只有输入框时点卡片以外：收回成光球。
  await fireEvent.press(screen.getByRole('button', { name: '关闭 AI 输入框' }));
  expect(screen.queryByTestId('recipe-assistant-input')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '重新开始');
  ask.mockResolvedValueOnce({ kind: 'ok', answer: { reply: '食谱库里没有合适的。', picks: [] } });
  await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByText('食谱库里没有合适的。')).toBeTruthy());
  expect(ask.mock.calls[2]![0]).toEqual([]);
});

test('失败只提示、不重试；失败的一轮不进入追问历史；关闭面板后才回来的结果被丢弃', async () => {
  let release: (result: RecipeAskResult) => void = () => undefined;
  const ask = jest.fn<RecipeAsk>()
    .mockResolvedValueOnce({ kind: 'failed', errorClass: 'network', delivery: 'uncertain', keyPaused: false })
    .mockResolvedValueOnce({ kind: 'failed', errorClass: 'auth', delivery: 'sent', keyPaused: true })
    .mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  await render(<Harness ask={ask} />);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  const send = async (text: string) => {
    await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), text);
    await fireEvent.press(screen.getByRole('button', { name: '发送' }));
  };
  await send('吃什么');
  await waitFor(() => expect(screen.getByText(/网络不可用，没有得到推荐。请求可能已经送达并计费；不会自动重试/)).toBeTruthy());
  expect(ask).toHaveBeenCalledTimes(1);
  expect(onKeyChanged).not.toHaveBeenCalled();

  await send('再问一次');
  await waitFor(() => expect(screen.getByText(/Key 无效，没有得到推荐，AI 功能已暂停/)).toBeTruthy());
  expect(ask.mock.calls[1]![0]).toEqual([]);
  expect(onKeyChanged).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: '去设置 AI 密钥' }));
  expect(onOpenKey).toHaveBeenCalledTimes(1);

  await send('第三次');
  expect(screen.getByLabelText('正在等待 AI 回复')).toBeTruthy();
  // 等待时用和识别进度页同一个点阵波纹。
  expect(screen.getByTestId('thinking-wave', { includeHiddenElements: true })).toBeTruthy();
  expect(ask.mock.calls[2]![2].aborted).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: '测试：关闭面板' }));
  expect(ask.mock.calls[2]![2].aborted).toBe(true);
  await act(async () => { release(answer('迟到的结果')); });
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  expect(screen.queryByText('迟到的结果')).toBeNull();
  expect(ask).toHaveBeenCalledTimes(3);
});

test('未配置密钥：说明原因并给出设置入口，输入不可用，浏览照常', async () => {
  const ask = jest.fn<RecipeAsk>();
  await render(<Harness ask={ask} hasKey={false} />);
  expect(screen.getByRole('button', { name: `${RECIPES[0]!.name}，荤菜` })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  expect(screen.getByText(/还没有配置 DeepSeek Key/)).toBeTruthy();
  expect(screen.getByTestId('recipe-assistant-input').props.editable).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: '去设置 AI 密钥' }));
  expect(onOpenKey).toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
});


test('search and category changes stay local to the recipe screen', async () => {
  await render(<Harness ask={jest.fn<RecipeAsk>()} />);
  const initial = parentRender.mock.calls.length;
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '蛋');
  await fireEvent.press(screen.getByRole('button', { name: '类别：素菜' }));
  expect(parentRender).toHaveBeenCalledTimes(initial);
});

test('上滑收起类别栏只留搜索框，下滑或回到顶部再展开', async () => {
  await render(<Harness ask={jest.fn<RecipeAsk>()} />);
  expect(screen.getByLabelText('搜索菜名').props.placeholder).toBe('今天想吃什么？');
  const scrollTo = (y: number) => fireEvent.scroll(screen.getByTestId('recipe-list'), { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 9000 }, layoutMeasurement: { width: 390, height: 600 } } });
  const hidden = () => screen.getByTestId('recipe-categories', { includeHiddenElements: true }).props.accessibilityElementsHidden;
  expect(hidden()).toBe(false);
  await scrollTo(200);
  expect(hidden()).toBe(true);
  await scrollTo(205);
  expect(hidden()).toBe(true);
  await scrollTo(150);
  expect(hidden()).toBe(false);
  await scrollTo(400);
  expect(hidden()).toBe(true);
  await scrollTo(0);
  expect(hidden()).toBe(false);
});

test('详情盖在列表上：打开时列表不卸载（对读屏隐藏），返回播完退出动效后回到同一个列表', async () => {
  function Stack() {
    const session = useRecipeSession(jest.fn<RecipeAsk>(), onKeyChanged);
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
