/** Reuse one initialized resource across overlapping UI lifecycles; a failed open can be retried. */
export function shareInitialization<T>(open: () => Promise<T>): () => Promise<T> {
  let current: Promise<T> | null = null;
  return () => {
    if (!current) current = Promise.resolve().then(open).catch((error) => { current = null; throw error; });
    return current;
  };
}
