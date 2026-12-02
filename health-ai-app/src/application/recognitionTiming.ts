import { logger } from '../infrastructure/logging/logger.ts';
import type { SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';
import type { RecognitionResult } from './accounts/visionGateway.ts';

type Stage = 'prepareStarted' | 'photoPrepared' | 'postSent' | 'postAcknowledged' | 'successObserved';
type Timing = Partial<Record<Stage, number>> & {
  confirmedAt: number;
  settled?: { at: number; providerMs: number | null; completionTokens: number | null; promptCacheHitTokens: number | null };
};

const traces = new WeakMap<SqlDatabaseSource, Map<string, Timing>>();
const MAX_TRACES = 32;
const MAX_TRACE_AGE_MS = 120_000;

export function startRecognitionTiming(db: SqlDatabaseSource, jobId: string, confirmedAt: number) {
  let jobs = traces.get(db);
  if (!jobs) {
    jobs = new Map();
    traces.set(db, jobs);
  }
  jobs.delete(jobId);
  jobs.set(jobId, { confirmedAt });
  const oldest = jobs.keys().next().value;
  if (jobs.size > MAX_TRACES && oldest !== undefined) jobs.delete(oldest);
}

export function markRecognitionTiming(db: SqlDatabaseSource, jobId: string, stage: Stage, at?: number) {
  const timing = traces.get(db)?.get(jobId);
  if (timing && timing[stage] === undefined) timing[stage] = at ?? performance.now();
}

export function settleRecognitionTiming(db: SqlDatabaseSource, jobId: string, result: RecognitionResult) {
  const timing = traces.get(db)?.get(jobId);
  if (!timing) return;
  timing.settled = {
    at: performance.now(), providerMs: result.latencyMs,
    completionTokens: result.usage?.completionTokens ?? null,
    promptCacheHitTokens: result.usage?.promptCacheHitTokens ?? null,
  };
}

/** Run after the committed result view reaches the next foreground frame. */
export function reportRecognitionTiming(db: SqlDatabaseSource, jobId: string) {
  const jobs = traces.get(db);
  const timing = jobs?.get(jobId);
  if (!timing?.settled) return;
  jobs?.delete(jobId);
  const elapsed = (at: number | undefined) => at === undefined ? null : Math.round(at - timing.confirmedAt);
  const resultFrameMs = Math.round(performance.now() - timing.confirmedAt);
  if (resultFrameMs > MAX_TRACE_AGE_MS) return;
  const { at, providerMs, completionTokens, promptCacheHitTokens } = timing.settled;
  logger.info('recognition.timing', {
    prepareStartedMs: elapsed(timing.prepareStarted), photoPreparedMs: elapsed(timing.photoPrepared),
    postSentMs: elapsed(timing.postSent), postAcknowledgedMs: elapsed(timing.postAcknowledged),
    successObservedMs: elapsed(timing.successObserved), persistedMs: elapsed(at), resultFrameMs,
    providerMs, completionTokens, promptCacheHitTokens,
  });
}
