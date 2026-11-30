import { authorizeJobs, claimNextJob, completeJob } from '../../src/infrastructure/persistence/mealRepository.ts';
import { parseFoodRecognition } from '../../src/infrastructure/deepseek/foodRecognition.ts';
import { estimateRecognizedMeal } from '../../src/domain/recognition/portionValidation.ts';
import { VALID_RECOGNITION, type TestEnv } from './nodeAdapters.ts';
import { createDatabaseScope } from '../../src/infrastructure/persistence/sqlDatabase.ts';
import type { AppDeps } from '../../src/application/deps.ts';
import { runPendingJobs, type RunOptions } from '../../src/application/jobRunner.ts';

/** Test helper for a user explicitly starting the latest saved photo. */
export async function recognizeLatestPhoto(deps: AppDeps, options: RunOptions = {}) {
  const row = options.targetJobId ? null : await createDatabaseScope(deps.db).getFirstAsync<{ id: string }>(
    "SELECT id FROM ai_jobs WHERE state IN ('queued', 'retry_wait', 'failed_final') ORDER BY created_at DESC, rowid DESC LIMIT 1",
  );
  return runPendingJobs(deps, { ...options, targetJobId: options.targetJobId ?? row?.id });
}

/** Creates a pending review in the format left by older versions, without submitting a new request. */
export async function seedLegacyReview(env: TestEnv, jobId: string, content = VALID_RECOGNITION) {
  const identity = env.deps.visionGateway?.identity() ?? 'synthetic-account';
  const now = env.clock.t;
  const parsed = parseFoodRecognition(content, { requirePortion: true });
  if (!parsed.ok) throw new Error(parsed.reason);
  await authorizeJobs(env.deps.db, [jobId], identity, now, 'manual', 1);
  if (!await claimNextJob(env.deps.db, now, identity, true, undefined, undefined, jobId)) throw new Error('Missing fixture job');
  if (await completeJob(env.deps.db, {
    jobId, now, httpStatus: 200, model: 'fixture', finishReason: 'stop', promptTokens: null, completionTokens: null,
    totalTokens: null, latencyMs: 0, resultJson: JSON.stringify(estimateRecognizedMeal(parsed.value)), autoApply: false,
  }) !== 'committed') throw new Error('Legacy append fixture was not committed');
}
