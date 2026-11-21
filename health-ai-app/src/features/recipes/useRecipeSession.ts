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
  | { key: number; role: 'notice'; text: string; action?: 'aiKey'; operationId?: string };
type NewMessage = AssistantMessage extends infer M ? (M extends AssistantMessage ? Omit<M, 'key'> : never) : never;

export type RecipeAsk = (history: readonly RecipeExchange[], question: string, signal: AbortSignal) => Promise<RecipeAskResult>;

interface PendingRecovery {
  controller: AbortController;
  notice: number;
}

function abortRecoveries(recoveries: Map<string, PendingRecovery>) {
  for (const { controller } of recoveries.values()) controller.abort();
  recoveries.clear();
}

export function useRecipeSession(ask: RecipeAsk | null, onKeyStateChanged: () => void) {
  const filters = useRef<{ query: string; category: RecipeCategory | null }>({ query: '', category: null });
  const saveFilters = useCallback((query: string, category: RecipeCategory | null) => { filters.current = { query, category }; }, []);
  const savedFilters = useCallback(() => filters.current, []);
  const scrollOffset = useRef(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [sending, setSending] = useState(false);
  const exchanges = useRef(new Map<number, RecipeExchange>());
  const state = useRef({
    abort: null as AbortController | null,
    recoveries: new Map<string, PendingRecovery>(),
    key: 0,
  });
  useEffect(() => {
    const session = state.current;
    return () => {
      session.abort?.abort();
      session.abort = null;
      abortRecoveries(session.recoveries);
    };
  }, []);

  const append = useCallback((message: NewMessage) => {
    const key = ++state.current.key;
    setMessages(list => [...list, { ...message, key } as AssistantMessage]);
    return key;
  }, []);

  const replace = useCallback((key: number, message: NewMessage) => {
    setMessages(list => list.map(item => item.key === key ? { ...message, key } as AssistantMessage : item));
  }, []);

  const cancelRecovery = useCallback((operationId: string) => {
    const recovery = state.current.recoveries.get(operationId);
    if (!recovery) return;
    state.current.recoveries.delete(operationId);
    recovery.controller.abort();
    replace(recovery.notice, { role: 'notice', text: '已停止查询。服务器可能仍会完成这次推荐。' });
  }, [replace]);

  /** 每调用一次就是用户对一次请求的授权；这里只发一次，不重试。 */
  const send = useCallback(async (input: string) => {
    const question = input.trim();
    const session = state.current;
    if (!ask || !question || session.abort) return;
    const controller = new AbortController();
    session.abort = controller;
    const turn = append({ role: 'user', text: question });
    setSending(true);
    const history = [...exchanges.current.entries()].sort(([a], [b]) => a - b).map(([, exchange]) => exchange);
    let result: RecipeAskResult;
    try { result = await ask(history, question, controller.signal); } catch { result = { kind: 'unavailable' }; }
    if (session.abort !== controller) return;
    session.abort = null;
    setSending(false);
    let notice: number | undefined;
    if (result.kind === 'server_pending' && result.resume) {
      const { operationId } = result;
      notice = append({ role: 'notice', text: '会继续查询这次推荐的结果。', operationId });
      const recovery = { controller, notice };
      session.recoveries.set(operationId, recovery);
      try { result = await result.resume(controller.signal); } catch { result = { kind: 'server_pending' }; }
      if (session.recoveries.get(operationId) !== recovery) return;
      session.recoveries.delete(operationId);
    }
    const publish = (message: NewMessage) => notice === undefined ? append(message) : replace(notice, message);
    if (result.kind === 'ok') {
      exchanges.current.set(turn, { question, answer: result.answer });
      publish({ role: 'assistant', reply: result.answer.reply, picks: result.answer.picks });
      return;
    }
    publish({ role: 'notice', ...describeAskFailure(result) });
    if (result.kind === 'failed' && result.keyPaused) onKeyStateChanged();
  }, [ask, append, replace, onKeyStateChanged]);

  const openPanel = useCallback(() => setPanelOpen(true), []);
  /** 用户主动关闭：取消在途请求并清除本次对话。 */
  const closePanel = useCallback(() => {
    state.current.abort?.abort();
    state.current.abort = null;
    abortRecoveries(state.current.recoveries);
    exchanges.current.clear();
    setMessages([]);
    setSending(false);
    setPanelOpen(false);
  }, []);

  // 列表滚动位置不触发渲染，用存取函数交给页面。
  const saveScroll = useCallback((offset: number) => { scrollOffset.current = offset; }, []);
  const savedScroll = useCallback(() => scrollOffset.current, []);

  return useMemo(() => ({ saveFilters, savedFilters, saveScroll, savedScroll, panelOpen, messages, sending, send, openPanel, closePanel, cancelRecovery }),
    [saveFilters, savedFilters, saveScroll, savedScroll, panelOpen, messages, sending, send, openPanel, closePanel, cancelRecovery]);
}
export type RecipeSession = ReturnType<typeof useRecipeSession>;
