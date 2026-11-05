import { useCallback, useRef, useState } from 'react';
import type { ToastItem } from './ToastStack.tsx';

/** 同时最多 3 条，后面的只露一点边。 */
export const TOAST_LIMIT = 3;
export const TOAST_DURATION_MS = 4000;

/**
 * 轻提示队列。只报异步结果，不带撤销：删除会删照片、取消任务，撤销是假承诺。
 * 最新一条在最前；同样的文案不重复堆叠。
 */
export function useToastQueue() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const show = useCallback((message: string) => {
    seq.current += 1;
    const item = { id: `t${seq.current}`, message };
    setToasts(prev => [item, ...prev.filter(t => t.message !== message)].slice(0, TOAST_LIMIT));
  }, []);
  const expire = useCallback((id: string) => setToasts(prev => prev.filter(t => t.id !== id)), []);
  return { toasts, show, expire };
}
