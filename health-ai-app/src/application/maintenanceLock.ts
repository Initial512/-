/** The lock closes admission synchronously, then drains complete queue/photo operations. */
let locked = false;
let pendingCleanup = false;
export function setCleanupPending(value: boolean): void { pendingCleanup = value; }
const active = new Set<Promise<unknown>>();
export function isMaintenanceActive(): boolean { return locked || pendingCleanup; }
export function withLocalActivity<T>(work: () => Promise<T>): Promise<T> {
  if (isMaintenanceActive()) return Promise.reject(new Error('正在清除数据，请稍后再试'));
  const promise = work();
  active.add(promise);
  void promise.finally(() => active.delete(promise)).catch(() => undefined);
  return promise;
}
export async function withMaintenance<T>(work: () => Promise<T>): Promise<T> {
  if (locked) throw new Error('正在清除数据，请稍后再试');
  locked = true;
  try {
    await Promise.allSettled([...active]);
    return await work();
  } finally { locked = false; }
}
export function assertEditingAvailable(): void {
  if (isMaintenanceActive()) throw new Error('正在清除数据，请稍后再试');
}
