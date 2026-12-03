import type { SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';
import { readPollBeforeDeadline } from './gatewayPolling.ts';

const screens = new WeakMap<SqlDatabaseSource, Map<string, AbortController>>();

export function showRecognitionScreen(db: SqlDatabaseSource, jobId: string): () => void {
  let visible = screens.get(db);
  if (!visible) screens.set(db, visible = new Map());
  const controller = new AbortController();
  visible.get(jobId)?.abort();
  visible.set(jobId, controller);
  return () => {
    if (visible.get(jobId) === controller) visible.delete(jobId);
    controller.abort();
  };
}

export function recognitionScreenSignal(db: SqlDatabaseSource, jobId: string): AbortSignal | undefined {
  return screens.get(db)?.get(jobId)?.signal;
}

/** This controller only owns a GET. Leaving the screen cannot cancel the job. */
export async function readRecognitionQuery<T>(
  read: (signal: AbortSignal) => Promise<T>, deadline: number, run?: AbortSignal, page?: AbortSignal,
): Promise<T | undefined> {
  if (run?.aborted || page?.aborted) return;
  const controller = new AbortController();
  const abort = () => controller.abort();
  run?.addEventListener('abort', abort, { once: true });
  page?.addEventListener('abort', abort, { once: true });
  try {
    return await readPollBeforeDeadline(() => read(controller.signal), deadline, controller.signal);
  } finally {
    abort();
    run?.removeEventListener('abort', abort);
    page?.removeEventListener('abort', abort);
  }
}
