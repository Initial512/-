/**
 * 进程级维护锁：数据清除期间关闭写入准入，并等待在途操作结束。
 * 由 application 迁入 infrastructure，避免 Persistence 反向依赖 Application；全局状态仅此一份。
 */
/** The lock closes admission synchronously, then drains complete queue/photo operations. */
let locked = false;
let pendingCleanup = false;
export function setCleanupPending(value: boolean): void { pendingCleanup = value; }
const active = new Set<Promise<unknown>>();
export function isMaintenanceActive(): boolean { return locked || pendingCleanup; }
/** 孤儿照片扫描期间新的照片写入排在扫描之后，而不是被拒绝；扫描只是列目录 + 一条 SQL，很快。 */
let scanning: Promise<unknown> | null = null;
/** 正在落盘照片的操作。扫描只等它们，不等识别队列（一次网络请求可能要几十秒）。 */
const photoWrites = new Set<Promise<unknown>>();
export function withLocalActivity<T>(work: () => Promise<T>, writesPhotos = false): Promise<T> {
  if (isMaintenanceActive()) return Promise.reject(new Error('正在清除数据，请稍后再试'));
  const promise = writesPhotos && scanning ? scanning.catch(() => undefined).then(work) : work();
  active.add(promise);
  if (writesPhotos) photoWrites.add(promise);
  void promise.finally(() => { active.delete(promise); photoWrites.delete(promise); }).catch(() => undefined);
  return promise;
}
export async function withMaintenance<T>(work: () => Promise<T>): Promise<T> {
  if (locked) throw new Error('正在清除数据，请稍后再试');
  locked = true;
  try {
    await Promise.allSettled(scanning ? [...active, scanning] : [...active]);
    return await work();
  } finally { locked = false; }
}
export function assertEditingAvailable(): void {
  if (isMaintenanceActive()) throw new Error('正在清除数据，请稍后再试');
}

/**
 * 首屏之后的孤儿扫描：先等在途的照片保存做完，扫描期间新的照片写入排队等候。
 * 否则「照片已落盘、数据库还没写」的那一刻会被误判为孤儿删掉。
 */
export async function withPhotoScan<T>(work: () => Promise<T>): Promise<T> {
  while (scanning) {
    assertEditingAvailable();
    await scanning.catch(() => undefined);
  }
  assertEditingAvailable();
  const run = Promise.allSettled([...photoWrites]).then(work);
  scanning = run;
  try { return await run; } finally { if (scanning === run) scanning = null; }
}
