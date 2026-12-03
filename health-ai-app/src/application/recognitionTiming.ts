import { logger } from '../infrastructure/logging/logger.ts';
import type { SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';
import type { RecognitionResult, VisionStatus } from './accounts/visionGateway.ts';

type Stage = 'prepareStarted' | 'photoPrepared' | 'postSent' | 'postAcknowledged' | 'successObserved';
type Timing = Partial<Record<Stage, number>> & {
  confirmedAt: number;
  attemptId: string;
  progressAt?: number;
  requestId?: string;
  // Leaving closes the frame pair while request and persistence events can still arrive.
  closed?: true | 'left_page';
  settled?: { at: number; providerMs: number | null; completionTokens: number | null; promptCacheHitTokens: number | null };
};

const traces = new WeakMap<SqlDatabaseSource, Map<string, Timing>>();
const MAX_TRACES = 32;
const session = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
let nextAttempt = 0;

function identity(jobId: string, timing: Timing) {
  return { jobId, attemptId: timing.attemptId, operationId: jobId };
}

export function startRecognitionTiming(db: SqlDatabaseSource, jobId: string, confirmedAt: number, source?: 'camera' | 'album' | 'retry') {
  let jobs = traces.get(db);
  if (!jobs) {
    jobs = new Map();
    traces.set(db, jobs);
  }
  endRecognitionTiming(db, jobId, 'missing', 'superseded');
  const timing = { confirmedAt, attemptId: `${session}-${++nextAttempt}` };
  jobs.delete(jobId);
  jobs.set(jobId, timing);
  logger.info('recognition.timing', { phase: 'attempt', ...identity(jobId, timing), source, confirmedAt });
  const oldest = jobs.keys().next().value;
  if (jobs.size > MAX_TRACES && oldest !== undefined) {
    endRecognitionTiming(db, oldest, 'missing', 'trace_evicted');
    jobs.delete(oldest);
  }
}

export function markRecognitionProgressFrame(db: SqlDatabaseSource, jobId: string) {
  const timing = traces.get(db)?.get(jobId);
  if (!timing || timing.closed || timing.progressAt !== undefined) return;
  timing.progressAt = performance.now();
  logger.info('recognition.timing', { phase: 'progress_frame', ...identity(jobId, timing), at: timing.progressAt });
}

export function observeRecognitionStatus(db: SqlDatabaseSource, jobId: string, status: VisionStatus, via: 'submit' | 'lookup') {
  const timing = traces.get(db)?.get(jobId);
  if (!timing || timing.closed === true) return;
  if (status.requestId && status.requestId !== timing.requestId) {
    logger.info('recognition.timing', { phase: 'request_id', ...identity(jobId, timing), requestId: status.requestId, via });
    timing.requestId = status.requestId;
  }
  if (via !== 'lookup' || status.state === 'accepted' || status.state === 'queued' || status.state === 'dispatching') return;
  const query = status.lookupTiming;
  logger.info('recognition.timing', {
    phase: 'terminal_query', ...identity(jobId, timing), requestId: status.requestId ?? null, state: status.state,
    fetchStartedAt: query?.startedAt ?? null, responseAt: query?.responseAt ?? null,
    roundTripMs: query ? query.responseAt - query.startedAt : null,
    ...(query?.waitMs === undefined ? {} : { requestedWaitMs: query.waitMs }),
    missingReason: query ? null : 'http_boundaries_unavailable',
  });
}

export function endRecognitionTiming(db: SqlDatabaseSource, jobId: string,
  outcome: 'failed' | 'timeout' | 'cancelled' | 'missing' | 'left_page', reason: string, httpStatus?: number) {
  const timing = traces.get(db)?.get(jobId);
  if (!timing || timing.closed) return;
  timing.closed = outcome === 'left_page' ? outcome : true;
  logger.info('recognition.timing', {
    phase: 'outcome', ...identity(jobId, timing), outcome, reason, httpStatus, at: performance.now(),
    missingReason: timing.progressAt === undefined ? 'progress_frame_unobserved' : null,
  });
}

export function markRecognitionTiming(db: SqlDatabaseSource, jobId: string, stage: Stage, at?: number) {
  const timing = traces.get(db)?.get(jobId);
  if (timing && timing.closed !== true && timing[stage] === undefined) timing[stage] = at ?? performance.now();
}

export function settleRecognitionTiming(db: SqlDatabaseSource, jobId: string, result: RecognitionResult) {
  const timing = traces.get(db)?.get(jobId);
  if (!timing || timing.closed === true) return;
  timing.settled = {
    at: performance.now(), providerMs: result.latencyMs,
    completionTokens: result.usage?.completionTokens ?? null,
    promptCacheHitTokens: result.usage?.promptCacheHitTokens ?? null,
  };
  logger.info('recognition.timing', { phase: 'persisted', ...identity(jobId, timing), at: timing.settled.at });
}

/** Run after the committed result view reaches the next foreground frame. */
export function reportRecognitionTiming(db: SqlDatabaseSource, jobId: string) {
  const timing = traces.get(db)?.get(jobId);
  if (!timing?.settled || timing.closed) return;
  timing.closed = true;
  const resultAt = performance.now();
  logger.info('recognition.timing', {
    phase: 'result_frame', ...identity(jobId, timing), at: resultAt,
    elapsedMs: timing.progressAt === undefined ? null : resultAt - timing.progressAt,
    missingReason: timing.progressAt === undefined ? 'progress_frame_unobserved' : null,
  });
  const elapsed = (at: number | undefined) => at === undefined ? null : Math.round(at - timing.confirmedAt);
  const resultFrameMs = Math.round(resultAt - timing.confirmedAt);
  const { at, providerMs, completionTokens, promptCacheHitTokens } = timing.settled;
  logger.info('recognition.timing', {
    phase: 'legacy_summary', ...identity(jobId, timing), prepareStartedMs: elapsed(timing.prepareStarted), photoPreparedMs: elapsed(timing.photoPrepared),
    postSentMs: elapsed(timing.postSent), postAcknowledgedMs: elapsed(timing.postAcknowledged),
    successObservedMs: elapsed(timing.successObserved), persistedMs: elapsed(at), resultFrameMs,
    providerMs, completionTokens, promptCacheHitTokens,
  });
}
