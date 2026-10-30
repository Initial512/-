/** Local reads only: retries never start AI jobs or issue network requests. */
export type LocalReadResult<T> = { value: T; retry: boolean };
export type Wait = (ms: number) => Promise<void>;
export const localWait: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Network recovery may use the existing queue only after local state is known and unpaused. */
export function canResumeOnNetwork(recovering: boolean, hasKey: boolean | null, pauseReason: string | null): boolean {
  return !recovering && hasKey === true && !pauseReason;
}

/** Reuse one initialized resource across overlapping UI lifecycles; a failed open can be retried. */
export function shareInitialization<T>(open: () => Promise<T>): () => Promise<T> {
  let current: Promise<T> | null = null;
  return () => {
    if (!current) current = Promise.resolve().then(open).catch((error) => { current = null; throw error; });
    return current;
  };
}

/** Retry transient initialization failures; callers must check lifecycle before using results. */
export async function retryLocal<T>(operation: () => Promise<T>, active: () => boolean, wait: Wait = localWait): Promise<T> {
  const delays = [300, 1000];
  for (let i = 0; ; i += 1) {
    if (!active()) throw new Error('local operation cancelled');
    try { return await operation(); } catch (error) {
      if (!active() || i >= delays.length) throw error;
      await wait(delays[i]!);
    }
  }
}

/** Serial, latest-wins local reader. Bursts coalesce into a single follow-up read. */
export function createLocalReader<P, T>(options: {
  load: (param: P) => Promise<LocalReadResult<T>>;
  publish: (value: T) => void;
  onError: () => void;
  wait?: Wait;
}) {
  let requested = 0;
  let completed = 0;
  let disposed = false;
  let latest: P;
  let running: Promise<void> | null = null;
  const wait = options.wait ?? localWait;
  const delays = [300, 1000, 3000];

  const launch = () => {
    const work = (async () => {
      while (!disposed && completed < requested) {
        const ticket = requested;
        const param = latest;
        for (let attempt = 0; attempt <= delays.length; attempt += 1) {
          if (disposed || ticket !== requested) break;
          let shouldRetry = true;
          try {
            const result = await options.load(param);
            if (disposed || ticket !== requested) break;
            options.publish(result.value);
            shouldRetry = result.retry;
          } catch {
            if (disposed || ticket !== requested) break;
            options.onError();
          }
          if (!shouldRetry || attempt === delays.length) break;
          await wait(delays[attempt]!);
        }
        completed = ticket;
      }
    })();
    running = work.finally(() => {
      running = null;
      if (!disposed && completed < requested) launch();
    });
  };
  return {
    request(param: P): Promise<void> {
      if (disposed) return Promise.resolve();
      latest = param;
      requested += 1;
      if (!running) launch();
      return running!;
    },
    dispose() { disposed = true; requested += 1; },
  };
}
