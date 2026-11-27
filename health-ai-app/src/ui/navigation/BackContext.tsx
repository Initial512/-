/**
 * W1-02：返回拦截器的 React 接口。页面里展开的面板、表单步骤用它拦截返回键；
 * 对话框和 sheet 是 RN Modal，由 Modal 的 onRequestClose 自己处理，不经过这里。
 */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { createBackRegistry, type BackRegistry } from './backRegistry.ts';

const Context = createContext<BackRegistry | null>(null);

export function BackProvider({ registry, children }: { registry: BackRegistry; children: ReactNode }) {
  return <Context.Provider value={registry}>{children}</Context.Provider>;
}

/** 转场期间仍挂载的页面只在前台处理系统返回键。 */
export function BackScope({ active, children }: { active: boolean; children: ReactNode }) {
  const parent = useContext(Context);
  const activeRef = useRef(active);
  useLayoutEffect(() => { activeRef.current = active; }, [active]);
  const registry = useMemo<BackRegistry | null>(() => parent && {
    ...parent,
    register: handler => parent.register(() => activeRef.current && handler()),
  }, [parent]);
  return <Context.Provider value={registry}>{children}</Context.Provider>;
}

function useBackRegistry(): BackRegistry {
  const value = useContext(Context);
  if (!value) throw new Error('BackProvider is required');
  return value;
}

/** active 为真时拦截返回键并调用 handler（handler 已处理就返回 true / 不返回值）。 */
export function useBackInterceptor(active: boolean, handler: () => boolean | void): void {
  const registry = useBackRegistry();
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; }, [handler]);
  useEffect(() => {
    if (!active) return;
    return registry.register(() => ref.current() !== false);
  }, [active, registry]);
}

/** 同 useBackInterceptor，但没有 BackProvider 时（如单独渲染的组件测试）不拦截、也不报错。 */
export function useOptionalBackInterceptor(active: boolean, handler: () => boolean | void): void {
  const registry = useContext(Context);
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; }, [handler]);
  useEffect(() => {
    if (!active || !registry) return;
    return registry.register(() => ref.current() !== false);
  }, [active, registry]);
}

export { createBackRegistry };
