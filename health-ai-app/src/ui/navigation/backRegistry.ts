/** 后进先出的返回拦截器登记表。处理器返回 true 表示已处理。 */
export interface BackRegistry {
  register(handler: () => boolean): () => void;
  dispatch(): boolean;
  size(): number;
}

export function createBackRegistry(): BackRegistry {
  const handlers: (() => boolean)[] = [];
  return {
    register(handler) {
      handlers.push(handler);
      return () => { const i = handlers.lastIndexOf(handler); if (i >= 0) handlers.splice(i, 1); };
    },
    dispatch() {
      for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i]!()) return true;
      return false;
    },
    size: () => handlers.length,
  };
}
