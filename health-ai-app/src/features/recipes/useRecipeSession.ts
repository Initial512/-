/**
 * 食谱页在本次运行期间的状态：浏览条件（搜索、类别、滚动位置）和 AI 面板的对话。
 * 放在 App 根部，进入食谱详情再返回时页面会重建，但这里的状态还在。
 * 对话只在内存里：主动关闭面板即清除，不写入数据库。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RecipeAskResult } from '../../application/recipeAssistant.ts';
import type { RecipeCategory } from '../../domain/recipes/catalog.ts';
import type { RecipeExchange, RecipePick } from '../../domain/recipes/recommendation.ts';
import { describeAskFailure } from './assistantCopy.ts';

export type AssistantMessage =
  | { key: number; role: 'user'; text: string }
  | { key: number; role: 'assistant'; reply: string; picks: RecipePick[] }
  | { key: number; role: 'notice'; text: string; action?: 'aiKey' };
type NewMessage = AssistantMessage extends infer M ? (M extends AssistantMessage ? Omit<M, 'key'> : never) : never;

export type RecipeAsk = (history: readonly RecipeExchange[], question: string, signal: AbortSignal) => Promise<RecipeAskResult>;

export function useRecipeSession(ask: RecipeAsk | null, onKeyStateChanged: () => void) {
  const filters = useRef<{ query: string; category: RecipeCategory | null }>({ query: '', category: null });
  const saveFilters = useCallback((query: string, category: RecipeCategory | null) => { filters.current = { query, category }; }, []);
  const savedFilters = useCallback(() => filters.current, []);
  const scrollOffset = useRef(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [sending, setSending] = useState(false);
  const exchanges = useRef<RecipeExchange[]>([]);
  // run 每次发送或关闭都递增：关闭面板后才回来的结果对不上号，直接丢弃。
  const state = useRef<{ run: number; abort: AbortController | null; key: number }>({ run: 0, abort: null, key: 0 });
  useEffect(() => {
    const session = state.current;
    return () => {
      session.run += 1;
      session.abort?.abort();
      session.abort = null;
    };
  }, []);

  const append = useCallback((message: NewMessage) => {
    const key = ++state.current.key;
    setMessages(list => [...list, { ...message, key } as AssistantMessage]);
  }, []);

  /** 每调用一次就是用户对一次请求的授权；这里只发一次，不重试。 */
  const send = useCallback(async (input: string) => {
    const question = input.trim();
    if (!ask || !question || state.current.abort) return;
    const controller = new AbortController();
    const run = ++state.current.run;
    state.current.abort = controller;
    append({ role: 'user', text: question });
    setSending(true);
    let result: RecipeAskResult;
    try { result = await ask(exchanges.current, question, controller.signal); } catch { result = { kind: 'unavailable' }; }
    if (state.current.run !== run) return;
    state.current.abort = null;
    setSending(false);
    if (result.kind === 'ok') {
      exchanges.current = [...exchanges.current, { question, answer: result.answer }];
      append({ role: 'assistant', reply: result.answer.reply, picks: result.answer.picks });
      return;
    }
    append({ role: 'notice', ...describeAskFailure(result) });
    if (result.kind === 'failed' && result.keyPaused) onKeyStateChanged();
  }, [ask, append, onKeyStateChanged]);

  const openPanel = useCallback(() => setPanelOpen(true), []);
  /** 用户主动关闭：取消在途请求并清除本次对话。 */
  const closePanel = useCallback(() => {
    state.current.abort?.abort();
    state.current.abort = null;
    state.current.run += 1;
    exchanges.current = [];
    setMessages([]);
    setSending(false);
    setPanelOpen(false);
  }, []);

  // 列表滚动位置不触发渲染，用存取函数交给页面。
  const saveScroll = useCallback((offset: number) => { scrollOffset.current = offset; }, []);
  const savedScroll = useCallback(() => scrollOffset.current, []);

  return useMemo(() => ({ saveFilters, savedFilters, saveScroll, savedScroll, panelOpen, messages, sending, send, openPanel, closePanel }),
    [saveFilters, savedFilters, saveScroll, savedScroll, panelOpen, messages, sending, send, openPanel, closePanel]);
}
export type RecipeSession = ReturnType<typeof useRecipeSession>;
