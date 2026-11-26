import { useEffect, useState } from 'react';
import type { CatalogResult } from '../../application/deps.ts';

export function useRecipeResource<T>(load: ((force: boolean, signal: AbortSignal, onCached: (result: CatalogResult<T>) => void) => Promise<CatalogResult<T>>) | null, online: boolean | null, delay = 0) {
  const [request, retry] = useState(0);
  const [state, setState] = useState<{ load: typeof load; value?: T; cached?: boolean; error?: boolean }>({ load: null });
  useEffect(() => {
    if (!load) return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void load(request > 0, controller.signal, result => {
        if (!cancelled) setState({ load, ...result });
      }).then(
        result => { if (!cancelled) setState({ load, ...result }); },
        () => { if (!cancelled) setState({ load, error: true }); },
      );
    }, delay);
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [load, online, delay, request]);
  return {
    ...state.load === load ? state : {},
    loading: !!load && state.load !== load,
    retry: () => retry(number => number + 1),
  };
}
