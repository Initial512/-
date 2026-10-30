/** 串行化本进程的 Key 变更和付费请求，避免变更过程中把旧 Key 与新实例配对。 */
let tail: Promise<unknown> = Promise.resolve();
export function withKeyGate<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.then(() => undefined, () => undefined);
  return run;
}
