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

/** Stop awaiting the final response at the polling deadline, even if transport is still finishing. */
export async function readFinalPoll<T>(lookup: () => Promise<T>, deadline: number, signal?: AbortSignal): Promise<T | undefined> {
  const remaining = deadline - Date.now();
  if (remaining <= 0 || signal?.aborted) return;
  const controller = new AbortController();
  const stopWaiting = () => controller.abort();
  signal?.addEventListener('abort', stopWaiting, { once: true });
  try {
    const expired = waitForPoll(remaining, controller.signal).then(() => undefined);
    return await Promise.race([expired, lookup()]);
  } finally {
    stopWaiting();
    signal?.removeEventListener('abort', stopWaiting);
  }
}
