/**
 * 食谱页在本次运行期间的状态：浏览条件（搜索、类别、滚动位置）和 AI 面板的当前对话。
 * 放在 App 根部，进入详情时保留；主动关闭面板立即结束会话，所有对话只存在于内存。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RecipeAskResult } from '../../application/recipeAssistant.ts';
import { normalizeRecipeCategory, type RecipeCategory } from '../../domain/recipes/catalog.ts';
import type { RecipeExchange, RecipePick } from '../../domain/recipes/recommendation.ts';
import { describeAskFailure } from './assistantCopy.ts';

export type AssistantMessage =
  | { key: number; role: 'user'; text: string }
  | { key: number; role: 'assistant'; reply: string; picks: RecipePick[] }
  | { key: number; role: 'notice'; text: string; needsLogin?: boolean; operationId?: string };
type NewMessage = AssistantMessage extends infer M ? (M extends AssistantMessage ? Omit<M, 'key'> : never) : never;

export type RecipeAsk = (history: readonly RecipeExchange[], question: string, signal: AbortSignal) => Promise<RecipeAskResult>;

export interface RecipeChipBox { x: number; y: number; width: number; height: number }
export interface RecipeChipLayout {
  fontScale: number;
  boxes: Record<string, RecipeChipBox>;
}

interface PendingRecovery {
  controller: AbortController;
  notice: number;
  question: string;
  turn: number;
  resume: (signal: AbortSignal) => Promise<RecipeAskResult>;
  running: Promise<void> | null;
  stopped: boolean;
  attempt: number;
}

function abortRecoveries(recoveries: Map<string, PendingRecovery>) {
  for (const { controller } of recoveries.values()) controller.abort();
  recoveries.clear();
}

export function useRecipeSession(ask: RecipeAsk | null) {
  const filters = useRef<{ query: string; category: RecipeCategory | null }>({ query: '', category: null });
  const saveFilters = useCallback((query: string, category: RecipeCategory | null) => {
    filters.current = { query, category: normalizeRecipeCategory(category) };
  }, []);
  const savedFilters = useCallback(() => ({
    query: filters.current.query,
    category: normalizeRecipeCategory(filters.current.category),
  }), []);
  const scrollOffset = useRef(0);
  const chipScrollOffset = useRef(0);
  const chipLayout = useRef<RecipeChipLayout | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraftState] = useState('');
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [sending, setSending] = useState(false);
  const exchanges = useRef(new Map<number, RecipeExchange>());
  const state = useRef({
    abort: null as AbortController | null,
    recoveries: new Map<string, PendingRecovery>(),
    generation: 0,
    key: 0,
    blocked: false,
    closePending: false,
  });
  const setDraft = useCallback((value: string) => {
    if (!state.current.blocked) setDraftState(value);
  }, []);
  useEffect(() => {
    const session = state.current;
    const sessionExchanges = exchanges.current;
    return () => {
      session.closePending = false;
      session.blocked = true;
      session.generation += 1;
      session.abort?.abort();
      session.abort = null;
      abortRecoveries(session.recoveries);
      sessionExchanges.clear();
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
    recovery.stopped = true;
    recovery.controller.abort();
    replace(recovery.notice, { role: 'notice', text: '已停止查询。服务器可能仍会完成这次推荐。' });
  }, [replace]);

  /** 只读恢复同一操作；暂态未决时保留原 operationId 和恢复入口。 */
  const pollRecovery = useCallback(async (operationId: string, recovery: PendingRecovery, generation: number) => {
    const session = state.current;
    if (session.generation !== generation || session.recoveries.get(operationId) !== recovery) return;
    if (recovery.running) {
      if (!recovery.stopped) return;
      const observed = recovery.running;
      await observed;
      if (!recovery.stopped || (recovery.running && recovery.running !== observed)) return;
    }
    if (session.generation !== generation || session.recoveries.get(operationId) !== recovery) return;
    if (recovery.controller.signal.aborted) recovery.controller = new AbortController();
    recovery.stopped = false;
    const controller = recovery.controller;
    const attempt = ++recovery.attempt;
    replace(recovery.notice, { role: 'notice', text: '会继续查询这次推荐的结果。', operationId });
    const running = (async () => {
      let result: RecipeAskResult;
      try { result = await recovery.resume(controller.signal); } catch { result = { kind: 'server_pending' }; }
      if (session.generation !== generation || session.recoveries.get(operationId) !== recovery || recovery.attempt !== attempt) return;
      if (recovery.stopped && controller.signal.aborted) return;
      const publish = (message: NewMessage) => replace(recovery.notice, message);
      if (result.kind === 'ok') {
        session.recoveries.delete(operationId);
        exchanges.current.set(recovery.turn, { question: recovery.question, answer: result.answer });
        publish({ role: 'assistant', reply: result.answer.reply, picks: result.answer.picks });
        return;
      }
      if (result.kind === 'server_pending' && result.resume && !controller.signal.aborted) {
        recovery.resume = result.resume;
        return;
      }
      session.recoveries.delete(operationId);
      publish({ role: 'notice', ...describeAskFailure(result), ...(result.kind === 'sign_in' ? { needsLogin: true } : {}) });
    })();
    recovery.running = running;
    try { await running; }
    finally { if (recovery.running === running) recovery.running = null; }
  }, [replace]);

  /** 每调用一次就是用户对一次请求的授权；这里只发一次，不重试。 */
  const send = useCallback(async (input: string) => {
    const question = input.trim();
    const session = state.current;
    const generation = session.generation;
    if (!question || session.blocked) return;
    const pending = [...session.recoveries.entries()].find(([, recovery]) => recovery.question === question);
    if (pending) {
      await pollRecovery(pending[0], pending[1], generation);
      return;
    }
    if (!ask || session.abort) return;
    const controller = new AbortController();
    session.abort = controller;
    const turn = append({ role: 'user', text: question });
    setSending(true);
    const history = [...exchanges.current.entries()].sort(([a], [b]) => a - b).map(([, exchange]) => exchange);
    let result: RecipeAskResult;
    try { result = await ask(history, question, controller.signal); } catch { result = { kind: 'unavailable' }; }
    if (session.generation !== generation || session.abort !== controller) return;
    session.abort = null;
    setSending(false);
    if (result.kind === 'server_pending' && result.resume) {
      const { operationId } = result;
      const notice = append({ role: 'notice', text: '会继续查询这次推荐的结果。', operationId });
      const recovery: PendingRecovery = { controller, notice, question, turn, resume: result.resume, running: null, stopped: false, attempt: 0 };
      session.recoveries.set(operationId, recovery);
      await pollRecovery(operationId, recovery, generation);
      return;
    }
    if (result.kind === 'ok') {
      exchanges.current.set(turn, { question, answer: result.answer });
      append({ role: 'assistant', reply: result.answer.reply, picks: result.answer.picks });
      return;
    }
    append({ role: 'notice', ...describeAskFailure(result), ...(result.kind === 'sign_in' ? { needsLogin: true } : {}) });
  }, [ask, append, pollRecovery]);

  const openPanel = useCallback(() => {
    if (state.current.closePending) return;
    state.current.blocked = false;
    setPanelOpen(true);
  }, []);
  const invalidatePanel = useCallback(() => {
    const session = state.current;
    session.blocked = true;
    session.closePending = true;
    session.generation += 1;
    session.abort?.abort();
    session.abort = null;
    abortRecoveries(session.recoveries);
    exchanges.current.clear();
    return session.generation;
  }, []);
  const finishClose = useCallback((generation = state.current.generation): boolean => {
    const session = state.current;
    if (!session.closePending || session.generation !== generation) return false;
    session.closePending = false;
    setMessages([]);
    setDraftState('');
    setSending(false);
    setPanelOpen(false);
    return true;
  }, []);
  const collapsePanel = useCallback(() => {
    finishClose(invalidatePanel());
  }, [finishClose, invalidatePanel]);

  // 列表与分类栏滚动及测量位置不触发渲染，用存取函数交给页面。
  const saveScroll = useCallback((offset: number) => { scrollOffset.current = offset; }, []);
  const savedScroll = useCallback(() => scrollOffset.current, []);
  const saveChipScroll = useCallback((offset: number) => { chipScrollOffset.current = Math.max(0, offset); }, []);
  const savedChipScroll = useCallback(() => chipScrollOffset.current, []);
  const saveChipLayout = useCallback((layout: RecipeChipLayout) => { chipLayout.current = layout; }, []);
  const savedChipLayout = useCallback(() => chipLayout.current, []);

  return useMemo(() => ({
    saveFilters, savedFilters, saveScroll, savedScroll, saveChipScroll, savedChipScroll, saveChipLayout, savedChipLayout,
    panelOpen, draft, setDraft, messages, sending, send, openPanel, collapsePanel, invalidatePanel, finishClose, cancelRecovery,
  }), [saveFilters, savedFilters, saveScroll, savedScroll, saveChipScroll, savedChipScroll, saveChipLayout, savedChipLayout,
    panelOpen, draft, messages, sending, send, openPanel, collapsePanel, invalidatePanel, finishClose, cancelRecovery, setDraft]);
}
export type RecipeSession = ReturnType<typeof useRecipeSession>;
