import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { createBackRegistry } from '../ui/navigation/BackContext.tsx';
import { currentRoute, initialNav, navReducer, type Route } from './navigation/stack.ts';

export function useNavigation() {
  const registry = useMemo(() => createBackRegistry(), []);
  const [nav, dispatch] = useReducer(navReducer, initialNav());
  const navRef = useRef(nav);
  const routeBackRef = useRef<(() => boolean) | null>(null);
  // 提交后、绘制前同步：同一次提交里触发的返回键 / isCurrentRoute 不会读到上一帧的栈。
  useLayoutEffect(() => { navRef.current = nav; }, [nav]);
  const route = currentRoute(nav);
  const push = useCallback((route: Route) => dispatch({ type: 'push', route }), []);
  const pop = useCallback(() => dispatch({ type: 'pop' }), []);

  return { nav, route, navRef, routeBackRef, registry, dispatch, push, pop };
}
