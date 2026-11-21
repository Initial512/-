/** Each operation backs off only while the server repeats the same status. */
export function createPollBackoff(delays: readonly [number, ...number[]]) {
  let previous: string | undefined;
  let index = 0;
  return (state: string) => {
    index = state === previous ? Math.min(index + 1, delays.length - 1) : 0;
    previous = state;
    return delays[index] ?? delays[0];
  };
}

export function waitForPoll(delay: number, signal?: AbortSignal): Promise<void> {
  if (delay <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal?.addEventListener('abort', finish, { once: true });
  });
}

/** Stop awaiting a response at the polling deadline, even if transport is still finishing. */
export async function readPollBeforeDeadline<T>(lookup: () => Promise<T>, deadline: number, signal?: AbortSignal): Promise<T | undefined> {
  const remaining = deadline - Date.now();
  if (remaining <= 0 || signal?.aborted) return;
  const controller = new AbortController();
  const stopWaiting = () => controller.abort();
  signal?.addEventListener('abort', stopWaiting, { once: true });
  try {
    const expired = waitForPoll(remaining, controller.signal).then(() => undefined);
    const result = await Promise.race([expired, lookup()]);
    if (!signal?.aborted && Date.now() < deadline) return result;
  } finally {
    stopWaiting();
    signal?.removeEventListener('abort', stopWaiting);
  }
}

export interface PollingActivity {
  isActive(): boolean;
  /** Subscribe to future activity changes. */
  subscribe(listener: () => void): () => void;
}

/** Pause reads while the app is inactive, subject to the existing wall-clock deadline. */
export function waitForPollingForeground(deadline: number | null, activity?: PollingActivity, signal?: AbortSignal): Promise<boolean> {
  const canWait = () => !signal?.aborted && (deadline === null || Date.now() < deadline);
  if (!canWait() || !activity || activity.isActive()) return Promise.resolve(canWait());

  return new Promise(resolve => {
    const finish = (ready: boolean) => {
      if (timer !== undefined) clearTimeout(timer);
      unsubscribe();
      signal?.removeEventListener('abort', onAbort);
      resolve(ready);
    };
    const onAbort = () => finish(false);
    const onChange = () => { if (activity.isActive()) finish(canWait()); };
    const timer = deadline === null ? undefined : setTimeout(onAbort, Math.max(0, deadline - Date.now()));
    signal?.addEventListener('abort', onAbort, { once: true });
    const unsubscribe = activity.subscribe(onChange);
    if (!canWait()) finish(false);
    else onChange();
  });
}
