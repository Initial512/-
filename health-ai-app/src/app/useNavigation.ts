import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { createBackRegistry } from '../ui/navigation/BackContext.tsx';
import { currentRoute, initialNav, navReducer, type Route } from './navigation/stack.ts';

export function useNavigation() {
  const registry = useMemo(() => createBackRegistry(), []);
  const [nav, dispatch] = useReducer(navReducer, initialNav());
  const navRef = useRef(nav);
  useEffect(() => { navRef.current = nav; }, [nav]);
  const route = currentRoute(nav);
  const push = useCallback((route: Route) => dispatch({ type: 'push', route }), []);
  const pop = useCallback(() => dispatch({ type: 'pop' }), []);

  return { nav, route, navRef, registry, dispatch, push, pop };
}
