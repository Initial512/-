import { assertEditingAvailable } from '../../application/maintenanceLock.ts';
import { loadFoodAttribution } from './foodAttributionRepository.ts';
import { jsonObject } from '../../domain/meals/foodAttribution.ts';
import { REPLACE_PREFIX, officialPhoto, replaceReview, retiredReplaceJob, validReplaceTarget, discardReplacement } from './replacePhotoRepository.ts';
/**
 * Meal / MealPhoto / AIJob 的持久化操作。所有关联写入都在单一事务内完成。
 */
import type { ErrorClass, FailureDecision, JobState } from '../../domain/jobs/jobPolicy.ts';
import { MAX_ATTEMPTS } from '../../domain/jobs/jobPolicy.ts';
import { parseFoodRecognition } from '../deepseek/foodRecognition.ts';
import { computeMealDateEdit, type MealDateEditInput } from '../../domain/time/mealDateEdit.ts';
import { formatClock } from '../../domain/time/display.ts';
import { periodOf } from '../../features/records/recordsModel.ts';
import { APPEND_PREFIX, assertMealCanChangePhotos } from './appendPhotoRepository.ts';
import type { SqlDatabase } from './sqlDatabase.ts';

export interface NewMealInput {
  clientOpId: string;
  mealId: string;
  photoId: string;
  jobId: string;
  relativePath: string;
  sha256: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  captureSource: 'camera' | 'library';
  capturedAtUtc: number;
  tzOffsetMin: number;
  statisticsDate: string;
  promptVersion: string;
  now: number;
  consent?: { keyInstanceId: string; source: 'new_photo'; allowedRequests: number };
}

export type CreateMealResult = { created: true; mealId: string } | { created: false; mealId: string };

export function recognizeJobIdempotencyKey(photoId: string, promptVersion: string): string {
  return `recognize_photo:${photoId}:${promptVersion}`;
}

/**
 * 同一 clientOpId 只会产生一条 Meal（UNIQUE + ON CONFLICT DO NOTHING）。
 * 调用前照片必须已经落盘到 relativePath。
 */
export async function createMealWithPhotoAndJob(db: SqlDatabase, i: NewMealInput): Promise<CreateMealResult> {
  let result: CreateMealResult = { created: false, mealId: '' };
  await db.transaction(async (txn) => {
    const ins = await txn.runAsync(
      `INSERT INTO meals (id, client_op_id, captured_at_utc, local_tz_offset_min, statistics_date, status, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'queued', 1, ?, ?)
       ON CONFLICT(client_op_id) DO NOTHING`,
      [i.mealId, i.clientOpId, i.capturedAtUtc, i.tzOffsetMin, i.statisticsDate, i.now, i.now],
    );
    if (ins.changes === 0) {
      const existing = await txn.getFirstAsync<{ id: string }>('SELECT id FROM meals WHERE client_op_id = ?', [
        i.clientOpId,
      ]);
      result = { created: false, mealId: existing?.id ?? '' };
      return;
    }
    await txn.runAsync(
      `INSERT INTO meal_photos (id, meal_id, relative_path, sha256, byte_size, width, height, capture_source, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'local_saved', ?)`,
      [i.photoId, i.mealId, i.relativePath, i.sha256, i.byteSize, i.width, i.height, i.captureSource, i.now],
    );
    await txn.runAsync(
      `INSERT INTO ai_jobs (id, idempotency_key, kind, meal_id, photo_id, state, attempts, next_attempt_at, prompt_version, created_at, updated_at)
       VALUES (?, ?, 'recognize_photo', ?, ?, 'queued', 0, ?, ?, ?, ?)`,
      [
        i.jobId,
        recognizeJobIdempotencyKey(i.photoId, i.promptVersion),
        i.mealId,
        i.photoId,
        i.now,
        i.promptVersion,
        i.now,
        i.now,
      ],
    );
    if (i.consent) {
      await txn.runAsync(
        `INSERT INTO job_cost_consents (job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
         VALUES (?, 'granted', ?, ?, 'cost-notice-v1', 'queue-v1', ?, ?, ?)`,
        [i.jobId, i.now, i.consent.source, i.consent.allowedRequests, i.consent.allowedRequests, i.consent.keyInstanceId],
      );
    }
    result = { created: true, mealId: i.mealId };
  });
  return result;
}

export interface ClaimedJob {
  jobId: string;
  mealId: string;
  photoId: string;
  relativePath: string;
  attempts: number;
  userDescription: string | null;
  isAppend?: boolean;
}

/** 原子领取一个到期任务：queued/retry_wait → processing，attempts+1 */
export async function claimNextJob(db: SqlDatabase, now: number, keyInstanceId = '', online = false, validate?: () => Promise<boolean>, promptVersion?: string): Promise<ClaimedJob | null> {
  let claimed: ClaimedJob | null = null;
  await db.transaction(async (txn) => {
    if (validate && !(await validate())) return;
    const row = await txn.getFirstAsync<{
      id: string;
      meal_id: string;
      photo_id: string;
      relative_path: string;
      attempts: number;
      user_description: string | null;
      idempotency_key: string;
      result_json: string | null;
    }>(
      `SELECT j.id, j.meal_id, j.photo_id, p.relative_path, j.attempts, m.user_description, j.idempotency_key, j.result_json
         FROM ai_jobs j
         JOIN meals m ON m.id = j.meal_id
         JOIN meal_photos p ON p.id = j.photo_id
         JOIN job_cost_consents c ON c.job_id = j.id
        WHERE j.state IN ('queued','retry_wait')
          AND c.state = 'granted' AND c.remaining_requests > 0 AND c.key_instance_id = ?
          AND ? = 1 AND NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'deepseek_key_paused_reason')
          AND (j.next_attempt_at IS NULL OR j.next_attempt_at <= ?)
          AND m.deleted_at IS NULL
          AND NOT ${retiredReplaceJob('j')}
        ORDER BY j.created_at ASC
        LIMIT 1`,
      [keyInstanceId, online ? 1 : 0, now],
    );
    if (!row) return;
    const upd = await txn.runAsync(
      `UPDATE ai_jobs SET state = 'processing', locked_at = ?, attempts = attempts + 1,
              prompt_version = COALESCE(?, prompt_version), updated_at = ?
        WHERE id = ? AND state IN ('queued','retry_wait')`,
      [now, promptVersion ?? null, now, row.id],
    );
    if (upd.changes !== 1) return;
    await syncMealStatusFromJobs(txn, now, row.meal_id);
    claimed = {
      jobId: row.id,
      mealId: row.meal_id,
      photoId: row.photo_id,
      relativePath: row.relative_path,
      attempts: row.attempts + 1,
      userDescription: row.idempotency_key.startsWith(APPEND_PREFIX) || row.idempotency_key.startsWith(REPLACE_PREFIX) ? jsonObject(row.result_json).task_description ?? null : row.user_description,
      isAppend: row.idempotency_key.startsWith(APPEND_PREFIX),
    };
  });
  return claimed;
}

/** 明确同意后只授权指定任务；不存在或已删除/在途的任务不能获得授权。 */
export async function authorizeJobs(db: SqlDatabase, jobIds: string[], keyInstanceId: string, now: number, source: 'manual', allowedRequests = 3): Promise<number> {
  assertEditingAvailable();
  if (!keyInstanceId || !Number.isInteger(allowedRequests) || allowedRequests < 1 || allowedRequests > 3) throw new Error('授权参数无效');
  const ids = [...new Set(jobIds)];
  let count = 0;
  await db.transaction(async (txn) => {
    for (const id of ids) {
      const row = await txn.getFirstAsync<{ id: string }>(`SELECT j.id FROM ai_jobs j JOIN meals m ON m.id=j.meal_id
        JOIN meal_photos p ON p.id=j.photo_id WHERE j.id=? AND j.state IN ('queued','retry_wait','failed_final')
        AND m.deleted_at IS NULL AND p.status='local_saved' AND NOT ${retiredReplaceJob('j')}`, [id]);
      if (!row) throw new Error('任务已变化，请重新确认');
      await grantJobConsent(txn, id, keyInstanceId, now, source, allowedRequests);
      await txn.runAsync(`UPDATE ai_jobs SET state='queued', attempts=0, next_attempt_at=?, locked_at=NULL, updated_at=? WHERE id=?`, [now, now, id]);
      count += 1;
    }
    await syncMealStatusFromJobs(txn, now);
  });
  return count;
}

async function grantJobConsent(txn: Pick<SqlDatabase, 'runAsync'>, jobId: string, keyInstanceId: string, now: number,
  source: 'manual', allowedRequests: number): Promise<void> {
  await txn.runAsync(`INSERT INTO job_cost_consents (job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
    VALUES (?, 'granted', ?, ?, 'cost-notice-v1', 'queue-v1', ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET state='granted', authorized_at=excluded.authorized_at, source=excluded.source,
    notice_version=excluded.notice_version, rule_version=excluded.rule_version, allowed_requests=excluded.allowed_requests,
    remaining_requests=excluded.remaining_requests, key_instance_id=excluded.key_instance_id`,
  [jobId, now, source, allowedRequests, allowedRequests, keyInstanceId]);
}

/** Save the hint locally and enqueue a new job against the existing photo. */
export async function queueMealCorrection(db: SqlDatabase, i: {
  mealId: string; jobId: string; description: string; promptVersion: string; now: number; keyInstanceId: string; targetPhotoId?: string;
}): Promise<string> {
  assertEditingAvailable();
  const description = i.description.trim();
  if (!description || description.length > 1000) throw new Error('补充说明需要在 1–1000 个字符之间');
  if (!i.keyInstanceId) throw new Error('请先重新测试 AI Key');
  let photoId = '';
  await db.transaction(async (txn) => {
    await assertMealCanChangePhotos(txn, i.mealId);
    const photos = await txn.getAllAsync<{ id: string; status: string }>(`SELECT p.id,p.status FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')} ORDER BY p.created_at,p.id`, [i.mealId]);
    if (!photos.length) throw new Error('本地照片不可用，请重新选择照片');
    if (photos.length > 1) {
      if (!i.targetPhotoId || !photos.some(p => p.id === i.targetPhotoId && p.status === 'local_saved')) throw new Error('请选择要补充说明的照片');
      const meal = await txn.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=? AND deleted_at IS NULL', [i.mealId]);
      await loadFoodAttribution(txn, i.mealId, meal!.revision);
      await txn.runAsync(`INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,result_json,created_at,updated_at)
        VALUES (?,?,'recognize_photo',?,?,'queued',0,?,?,?,?,?)`,
      [i.jobId, `${REPLACE_PREFIX}correction:${i.jobId}`, i.mealId, i.targetPhotoId, i.now, i.promptVersion,
        JSON.stringify({ task_description: description, replace_review: { status: 'pending', mode: 'correction', baseRevision: meal!.revision, targetPhotoId: i.targetPhotoId } }), i.now, i.now]);
      await grantJobConsent(txn, i.jobId, i.keyInstanceId, i.now, 'manual', 3);
      photoId = i.targetPhotoId;
      return;
    }
    if (photos[0]!.status !== 'local_saved' || (i.targetPhotoId && i.targetPhotoId !== photos[0]!.id)) throw new Error('本地照片不可用，请重新选择照片');
    const meal = { photo_id: photos[0]!.id };
    await txn.runAsync('UPDATE meals SET user_description=?,updated_at=? WHERE id=? AND deleted_at IS NULL',
      [description, i.now, i.mealId]);
    await txn.runAsync(
      `INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,created_at,updated_at)
       VALUES (?,?,'recognize_photo',?,?,'queued',0,?,?,?,?)`,
      [i.jobId, `recognize_photo:${meal.photo_id}:${i.promptVersion}:${i.jobId}`, i.mealId, meal.photo_id, i.now, i.promptVersion, i.now, i.now]);
    await grantJobConsent(txn, i.jobId, i.keyInstanceId, i.now, 'manual', 3);
    photoId = meal.photo_id;
  });
  return photoId;
}

/** 请求前先记录可能送达并扣预算；崩溃时保守要求重新确认。 */
export async function reserveRequest(db: SqlDatabase, jobId: string, instance: string, now: number, online: boolean, validate?: () => Promise<boolean>): Promise<boolean> {
  let reserved = false;
  await db.transaction(async (txn) => {
    if (validate && !(await validate())) return;
    const update = await txn.runAsync(`UPDATE job_cost_consents SET remaining_requests=remaining_requests-1
      WHERE job_id=? AND state='granted' AND key_instance_id=? AND remaining_requests>0 AND ?=1
      AND NOT EXISTS (SELECT 1 FROM app_settings WHERE key='deepseek_key_paused_reason')
      AND EXISTS (SELECT 1 FROM ai_jobs j JOIN meals m ON m.id=j.meal_id WHERE j.id=job_cost_consents.job_id AND j.state='processing' AND m.deleted_at IS NULL AND NOT ${retiredReplaceJob('j')})`,
    [jobId, instance, online ? 1 : 0]);
    if (!update.changes) return;
    await txn.runAsync(`INSERT INTO job_request_attempts (job_id,started_at,outcome) VALUES (?,?,'reserved')`, [jobId, now]);
    reserved = true;
  });
  return reserved;
}

export async function markDeliveryUncertain(db: SqlDatabase, jobId: string, now: number, errorClass: ErrorClass = 'unknown'): Promise<void> {
  await db.transaction(async (txn) => {
    await txn.runAsync(`UPDATE job_request_attempts SET outcome='delivery_uncertain', finished_at=? WHERE job_id=? AND outcome='reserved'`, [now, jobId]);
    await txn.runAsync(`UPDATE job_cost_consents SET state='delivery_uncertain' WHERE job_id=?`, [jobId]);
    await txn.runAsync(`UPDATE ai_jobs SET state='queued', locked_at=NULL, last_error_class=?, last_error_message='请求可能已送达，请确认后继续', updated_at=? WHERE id=? AND state='processing'`, [errorClass, now, jobId]);
    await syncMealStatusFromJobs(txn, now);
  });
}

/** 本地 transport 在 fetch 前明确阻止请求：退回预留额度并停止任务，禁止自动重发。 */
export async function markRequestNotSent(db: SqlDatabase, jobId: string, now: number, message: string): Promise<void> {
  await db.transaction(async (txn) => {
    const job = await txn.getFirstAsync<{ id: string }>(`SELECT id FROM ai_jobs WHERE id=? AND state='processing'`, [jobId]);
    if (!job) return;
    const released = await txn.runAsync(
      `UPDATE job_request_attempts SET outcome='not_sent', finished_at=? WHERE job_id=? AND outcome='reserved'`,
      [now, jobId],
    );
    if (released.changes) {
      await txn.runAsync(`UPDATE job_cost_consents SET remaining_requests=MIN(allowed_requests,remaining_requests+1)
        WHERE job_id=? AND state='granted'`, [jobId]);
      await txn.runAsync(`UPDATE ai_jobs SET attempts=MAX(0,attempts-1) WHERE id=? AND state='processing'`, [jobId]);
    }
    await txn.runAsync(`UPDATE ai_jobs SET state='failed_final', locked_at=NULL, next_attempt_at=NULL,
      last_error_class='transport_blocked', last_error_message=?, updated_at=? WHERE id=? AND state='processing'`,
    [message, now, jobId]);
    await syncMealStatusFromJobs(txn, now);
  });
}

/**
 * 恢复被中断的 processing 任务（进程被杀/卡死）。请求可能已发出并计费，
 * 因此已计入的 attempts 不回退；已达上限的直接 failed_final。
 */
export async function recoverInterruptedJobs(db: SqlDatabase, now: number, olderThanMs: number): Promise<number> {
  let recovered = 0;
  await db.transaction(async (txn) => {
    const cutoff = now - olderThanMs;
    await txn.runAsync(`UPDATE job_cost_consents SET state='delivery_uncertain' WHERE job_id IN
      (SELECT j.id FROM ai_jobs j JOIN job_request_attempts a ON a.job_id=j.id WHERE j.state='processing' AND j.locked_at<=? AND a.outcome='reserved')`, [cutoff]);
    await txn.runAsync(`UPDATE job_request_attempts SET outcome='delivery_uncertain', finished_at=? WHERE outcome='reserved' AND job_id IN
      (SELECT id FROM ai_jobs WHERE state='processing' AND locked_at<=?)`, [now, cutoff]);
    const exhausted = await txn.runAsync(
      `UPDATE ai_jobs SET state = 'failed_final', locked_at = NULL, last_error_class = 'unknown',
              last_error_message = '处理被中断且已达重试上限', updated_at = ?
        WHERE state = 'processing' AND locked_at <= ? AND attempts >= ?`,
      [now, cutoff, MAX_ATTEMPTS],
    );
    const requeued = await txn.runAsync(
      `UPDATE ai_jobs SET state = 'queued', locked_at = NULL, next_attempt_at = ?, updated_at = ?
        WHERE state = 'processing' AND locked_at <= ?`,
      [now, now, cutoff],
    );
    await syncMealStatusFromJobs(txn, now);
    recovered = exhausted.changes + requeued.changes;
  });
  return recovered;
}

async function syncMealStatusFromJobs(
  txn: Pick<SqlDatabase, 'runAsync'>,
  now: number,
  mealId?: string,
): Promise<void> {
  // Keep the last valid snapshot active while a same-meal correction is queued,
  // running, or fails. The latest AI job still carries its own state.
  await txn.runAsync(
    `UPDATE meals SET status = CASE WHEN EXISTS (
              SELECT 1 FROM food_items f WHERE f.meal_id = meals.id AND f.meal_revision = meals.revision AND f.status = 'active'
            ) THEN 'completed'
            ELSE (SELECT j.state FROM ai_jobs j WHERE j.meal_id = meals.id AND j.state!='cancelled' AND NOT ${retiredReplaceJob('j')} ORDER BY j.created_at DESC, j.id DESC LIMIT 1) END,
            updated_at = ?
      WHERE deleted_at IS NULL ${mealId ? 'AND id = ?' : ''}
        AND EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id = meals.id)`,
    mealId ? [now, mealId] : [now],
  );
}

export interface JobSuccessInput {
  jobId: string;
  now: number;
  httpStatus: number;
  model: string | null;
  finishReason: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  latencyMs: number;
  resultJson: string;
}

export type CommitOutcome = 'committed' | 'discarded';

/** 晚到结果保护：任务必须仍为 processing 且餐食未被删除，否则丢弃 */
export async function completeJob(db: SqlDatabase, i: JobSuccessInput): Promise<CommitOutcome> {
  const recognition = parseFoodRecognition(i.resultJson);
  if (!recognition.ok) throw new Error('无法保存未校验的识别结果');
  if (recognition.value.food_items.some((food) => food.kcal === null || food.protein_g === null || food.fat_g === null || food.carbs_g === null)) {
    throw new Error('新识别结果缺少营养估算');
  }
  let outcome: CommitOutcome = 'discarded';
  await db.transaction(async (txn) => {
    const row = await txn.getFirstAsync<{ state: JobState; meal_id: string; meal_revision: number; prompt_version: string; idempotency_key: string; result_json: string | null; deleted_at: number | null }>(
      `SELECT j.state, j.meal_id, m.revision AS meal_revision, j.prompt_version, j.idempotency_key, j.result_json, m.deleted_at
       FROM ai_jobs j JOIN meals m ON m.id = j.meal_id WHERE j.id = ?`,
      [i.jobId],
    );
    if (!row || row.state !== 'processing' || row.deleted_at !== null) return;
    const isAppend = row.idempotency_key.startsWith(APPEND_PREFIX);
    const isReplace = row.idempotency_key.startsWith(REPLACE_PREFIX);
    const review = replaceReview(row.result_json);
    if (isReplace && (!review || review.status !== 'pending' || !await validReplaceTarget(txn, row.meal_id, review))) {
      if (review) await discardReplacement(txn, i.jobId, row.result_json!, i.now);
      return;
    }
    const hasNutrition = !recognition.value.unreliable_image && recognition.value.food_items.length > 0;
    const result = { ...jsonObject(row.result_json), ...jsonObject(i.resultJson) };
    if (isAppend && hasNutrition) result.append_review = { ...result.append_review, status: 'pending', baseRevision: row.meal_revision };
    if (isReplace) result.replace_review = review;
    const resultJson = JSON.stringify(result);
    await txn.runAsync(`UPDATE job_request_attempts SET outcome='succeeded', finished_at=? WHERE job_id=? AND outcome='reserved'`, [i.now, i.jobId]);
    await txn.runAsync(
      `UPDATE ai_jobs SET state = 'completed', locked_at = NULL, next_attempt_at = NULL,
              last_error_class = NULL, last_error_message = NULL, last_http_status = ?,
              model = ?, finish_reason = ?, prompt_tokens = ?, completion_tokens = ?, total_tokens = ?,
              latency_ms = ?, result_json = ?, updated_at = ?
        WHERE id = ? AND state = 'processing'`,
      [
        i.httpStatus,
        i.model,
        i.finishReason,
        i.promptTokens,
        i.completionTokens,
        i.totalTokens,
        i.latencyMs,
        resultJson,
        i.now,
        i.jobId,
      ],
    );
    const nextRevision = row.meal_revision + 1;
    if (isAppend || isReplace || !hasNutrition) {
      if ((isAppend || isReplace) && !hasNutrition) await txn.runAsync(`UPDATE ai_jobs SET state='failed_final',last_error_class='response_parse',last_error_message=? WHERE id=?`, [isReplace ? '补充线索下没有得到可靠的食物营养结果，已保留原识别' : '照片已加入，更新失败，沿用上次结果', i.jobId]);
      await syncMealStatusFromJobs(txn, i.now, row.meal_id);
      outcome = 'committed';
      return;
    }
    const originJob = await txn.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [i.jobId]);
    if (hasNutrition) {
      await txn.runAsync(`UPDATE food_items SET status='deleted',updated_at=? WHERE meal_id=? AND status!='deleted'`, [i.now, row.meal_id]);
      for (const [index, food] of recognition.value.food_items.entries()) {
        await txn.runAsync(
          `INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,
            protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
           VALUES (?,?,?,?,'active',?,?,?,?,?,?, 'ai_fallback',?,?,?,?,?,?,?)`,
          [`${i.jobId}:${index}`, row.meal_id, nextRevision, food.display_name,
            food.kcal!, food.kcal!, food.kcal!, food.protein_g!, food.fat_g!, food.carbs_g!,
            `deepseek:${i.model ?? 'vision'}`, row.prompt_version, JSON.stringify(recognition.value.uncertainty_notes), i.now, originJob!.photo_id, i.jobId, index]);
      }
    }
    await txn.runAsync(`UPDATE meals SET status = 'completed', revision = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
      [nextRevision, i.now, row.meal_id]);
    outcome = 'committed';
  });
  return outcome;
}

export interface JobFailureInput {
  jobId: string;
  now: number;
  decision: FailureDecision;
  errorClass: ErrorClass;
  message: string;
  httpStatus: number | null;
  latencyMs: number | null;
  /** 解析失败时保存的模型原文片段（已脱敏/截断），用于诊断 */
  rawContentExcerpt?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
}

export async function failJob(db: SqlDatabase, i: JobFailureInput): Promise<CommitOutcome> {
  let outcome: CommitOutcome = 'discarded';
  await db.transaction(async (txn) => {
    const row = await txn.getFirstAsync<{ state: JobState; meal_id: string; idempotency_key: string; result_json: string | null; deleted_at: number | null }>(
      `SELECT j.state, j.meal_id, j.idempotency_key, j.result_json, m.deleted_at FROM ai_jobs j JOIN meals m ON m.id = j.meal_id WHERE j.id = ?`,
      [i.jobId],
    );
    if (!row || row.state !== 'processing' || row.deleted_at !== null) return;
    if (row.idempotency_key.startsWith(REPLACE_PREFIX)) {
      const review = replaceReview(row.result_json);
      if (!review || review.status !== 'pending' || !await validReplaceTarget(txn, row.meal_id, review)) {
        if (review) await discardReplacement(txn, i.jobId, row.result_json!, i.now);
        return;
      }
    }
    await txn.runAsync(`UPDATE job_request_attempts SET outcome='failed', finished_at=? WHERE job_id=? AND outcome='reserved'`, [i.now, i.jobId]);
    await txn.runAsync(
      `UPDATE ai_jobs SET state = ?, attempts = ?, next_attempt_at = ?, locked_at = NULL,
              last_error_class = ?, last_error_message = ?, last_http_status = ?, latency_ms = ?,
              raw_content_excerpt = COALESCE(?, raw_content_excerpt),
              prompt_tokens = COALESCE(?, prompt_tokens), completion_tokens = COALESCE(?, completion_tokens),
              total_tokens = COALESCE(?, total_tokens), updated_at = ?
        WHERE id = ? AND state = 'processing'`,
      [
        i.decision.state,
        i.decision.attempts,
        i.decision.nextAttemptAt,
        i.errorClass,
        i.message,
        i.httpStatus,
        i.latencyMs,
        i.rawContentExcerpt ?? null,
        i.promptTokens ?? null,
        i.completionTokens ?? null,
        i.totalTokens ?? null,
        i.now,
        i.jobId,
      ],
    );
    await syncMealStatusFromJobs(txn, i.now, row.meal_id);
    outcome = 'committed';
  });
  return outcome;
}

/** 用户删除餐食：软删除 + 取消任务。照片文件由调用方在事务提交后删除。 */
export async function cancelMeal(db: SqlDatabase, mealId: string, now: number): Promise<string[]> {
  let paths: string[] = [];
  await db.transaction(async (txn) => {
    await txn.runAsync(
      `UPDATE meals SET status = 'cancelled', deleted_at = ?, updated_at = ?, revision = revision + 1
        WHERE id = ? AND deleted_at IS NULL`,
      [now, now, mealId],
    );
    await txn.runAsync(
      `UPDATE ai_jobs SET state = 'cancelled', locked_at = NULL, updated_at = ?
        WHERE meal_id = ? AND state NOT IN ('completed','cancelled')`,
      [now, mealId],
    );
    const rows = await txn.getAllAsync<{ relative_path: string }>(
      `SELECT relative_path FROM meal_photos WHERE meal_id = ? AND status != 'deleted'`,
      [mealId],
    );
    await txn.runAsync(`UPDATE meal_photos SET status = 'deleted' WHERE meal_id = ?`, [mealId]);
    paths = rows.map((r) => r.relative_path);
  });
  return paths;
}

export async function markPhotoMissing(db: SqlDatabase, photoId: string): Promise<void> {
  await db.runAsync(`UPDATE meal_photos SET status = 'missing' WHERE id = ? AND status = 'local_saved'`, [photoId]);
}

/** 用户修复照片/重新提交：仅允许 failed_final 的任务重新排队，并重置计数 */
export async function requeueFailedJob(db: SqlDatabase, jobId: string, now: number): Promise<boolean> {
  let ok = false;
  await db.transaction(async (txn) => {
    const r = await txn.runAsync(
      `UPDATE ai_jobs SET state = 'queued', attempts = 0, next_attempt_at = ?, updated_at = ?
        WHERE id = ? AND state = 'failed_final'
          AND EXISTS (SELECT 1 FROM meals m WHERE m.id = ai_jobs.meal_id AND m.deleted_at IS NULL)
          AND NOT ${retiredReplaceJob('ai_jobs')}`,
      [now, now, jobId],
    );
    ok = r.changes === 1;
    if (ok) await syncMealStatusFromJobs(txn, now);
  });
  return ok;
}

export interface MealListRow {
  meal_id: string;
  client_op_id: string;
  captured_at_utc: number;
  statistics_date: string;
  meal_type?: string | null;
  local_tz_offset_min?: number;
  meal_status: string;
  user_description?: string | null;
  revision: number;
  photo_id: string;
  relative_path: string;
  photo_status: string;
  byte_size: number;
  job_id: string;
  job_state: JobState;
  attempts: number;
  next_attempt_at: number | null;
  last_error_class: string | null;
  last_error_message: string | null;
  last_http_status: number | null;
  model: string | null;
  finish_reason: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  latency_ms: number | null;
  result_json: string | null;
  raw_content_excerpt: string | null;
  snapshot_foods_json?: string;
  idempotency_key?: string;
  consent_state?: 'granted' | 'revoked' | 'delivery_uncertain' | null;
  remaining_requests?: number | null;
  consent_key_instance_id?: string | null;
}

export async function listActiveMeals(db: SqlDatabase, limit = 50): Promise<MealListRow[]> {
  return db.getAllAsync<MealListRow>(
    `SELECT m.id AS meal_id, m.client_op_id, m.captured_at_utc, m.local_tz_offset_min, m.meal_type, m.statistics_date, m.status AS meal_status, m.user_description, m.revision,
            p.id AS photo_id, p.relative_path, p.status AS photo_status, p.byte_size,
            j.id AS job_id, j.idempotency_key, j.state AS job_state, j.attempts, j.next_attempt_at, j.last_error_class,
            j.last_error_message, j.last_http_status, j.model, j.finish_reason, j.prompt_tokens,
            j.completion_tokens, j.total_tokens, j.latency_ms,
            (SELECT old.result_json FROM ai_jobs old WHERE old.meal_id=m.id AND old.state='completed' AND old.result_json IS NOT NULL
              AND (old.idempotency_key NOT LIKE 'replace_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.replace_review.status')='accepted')
              AND (old.idempotency_key NOT LIKE 'append_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.append_review.status')='accepted')
              ORDER BY CASE WHEN EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active')
                AND CASE WHEN json_valid(old.result_json) THEN (json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.unreliable_image')=1 OR json_array_length(old.result_json,'$.food_items')=0) ELSE 1 END THEN 1 ELSE 0 END,old.updated_at DESC,old.id DESC LIMIT 1) AS result_json,
            (SELECT json_group_array(json_object('display_name',f.display_name,'kcal',f.kcal_est)) FROM food_items f
              WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active') AS snapshot_foods_json,
            j.raw_content_excerpt,
            c.state AS consent_state, c.remaining_requests, c.key_instance_id AS consent_key_instance_id
       FROM meals m
       JOIN meal_photos p ON p.id=(SELECT official.id FROM meal_photos official WHERE official.meal_id=m.id AND official.status!='deleted' AND ${officialPhoto('official')} ORDER BY official.created_at,official.id LIMIT 1)
       JOIN ai_jobs j ON j.meal_id = m.id AND j.id = (SELECT latest.id FROM ai_jobs latest WHERE latest.meal_id=m.id AND latest.state!='cancelled' AND NOT ${retiredReplaceJob('latest')} ORDER BY latest.created_at DESC,latest.id DESC LIMIT 1)
       LEFT JOIN job_cost_consents c ON c.job_id = j.id
      WHERE m.deleted_at IS NULL
      ORDER BY m.captured_at_utc DESC
      LIMIT ?`,
    [limit],
  );
}

/** W1-09：打开任意一天的餐食详情时按 id 读这一餐（不受「最近 50 条」限制）。只读。 */
export async function findMealRecord(db: SqlDatabase, mealId: string): Promise<MealListRow | null> {
  return db.getFirstAsync<MealListRow>(
    `SELECT m.id AS meal_id, m.client_op_id, m.captured_at_utc, m.local_tz_offset_min, m.meal_type, m.statistics_date, m.status AS meal_status, m.user_description, m.revision,
            p.id AS photo_id, p.relative_path, p.status AS photo_status, p.byte_size,
            j.id AS job_id, j.idempotency_key, j.state AS job_state, j.attempts, j.next_attempt_at, j.last_error_class,
            j.last_error_message, j.last_http_status, j.model, j.finish_reason, j.prompt_tokens,
            j.completion_tokens, j.total_tokens, j.latency_ms,
            (SELECT old.result_json FROM ai_jobs old WHERE old.meal_id=m.id AND old.state='completed' AND old.result_json IS NOT NULL
              AND (old.idempotency_key NOT LIKE 'replace_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.replace_review.status')='accepted')
              AND (old.idempotency_key NOT LIKE 'append_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.append_review.status')='accepted')
              ORDER BY CASE WHEN EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active')
                AND CASE WHEN json_valid(old.result_json) THEN (json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.unreliable_image')=1 OR json_array_length(old.result_json,'$.food_items')=0) ELSE 1 END THEN 1 ELSE 0 END,old.updated_at DESC,old.id DESC LIMIT 1) AS result_json,
            (SELECT json_group_array(json_object('display_name',f.display_name,'kcal',f.kcal_est)) FROM food_items f
              WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active') AS snapshot_foods_json,
            j.raw_content_excerpt,
            c.state AS consent_state, c.remaining_requests, c.key_instance_id AS consent_key_instance_id
       FROM meals m
       JOIN meal_photos p ON p.id=(SELECT official.id FROM meal_photos official WHERE official.meal_id=m.id AND official.status!='deleted' AND ${officialPhoto('official')} ORDER BY official.created_at,official.id LIMIT 1)
       JOIN ai_jobs j ON j.meal_id = m.id
       LEFT JOIN job_cost_consents c ON c.job_id = j.id
      WHERE m.deleted_at IS NULL AND m.id = ? AND j.state!='cancelled' AND NOT ${retiredReplaceJob('j')}
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT 1`,
    [mealId],
  );
}

/** W1-11：M2「识别未完成 N 条」。只读。 */
export async function countFailedRecognition(db: SqlDatabase): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ai_jobs j JOIN meals m ON m.id = j.meal_id WHERE j.state = 'failed_final' AND m.deleted_at IS NULL AND NOT ${retiredReplaceJob('j')}`,
  );
  return r?.n ?? 0;
}

export async function listReferencedPhotoPaths(db: SqlDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ relative_path: string }>(
    `SELECT relative_path FROM meal_photos WHERE status != 'deleted'`,
  );
  return rows.map((r) => r.relative_path);
}

/**
 * W1-11：保存 / 替换 Key 前查真实的待识别数量（排队或等待重试、餐食未删除）。只读。
 */
export async function countPendingRecognition(db: SqlDatabase): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ai_jobs j JOIN meals m ON m.id = j.meal_id
      WHERE j.state IN ('queued','retry_wait') AND m.deleted_at IS NULL AND NOT ${retiredReplaceJob('j')}`,
  );
  return r?.n ?? 0;
}

export interface ResumableAuthorizedJobs {
  taskCount: number;
  remainingRequests: number;
}

/** 只计入当前 Key 实例可领取、仍获授权且照片可用的队列任务。 */
export async function countResumableAuthorizedJobs(db: SqlDatabase, keyInstanceId: string): Promise<ResumableAuthorizedJobs> {
  if (!keyInstanceId) return { taskCount: 0, remainingRequests: 0 };
  const r = await db.getFirstAsync<{ task_count: number; remaining_requests: number }>(
    `SELECT COUNT(*) AS task_count, COALESCE(SUM(c.remaining_requests), 0) AS remaining_requests
       FROM ai_jobs j
       JOIN meals m ON m.id=j.meal_id
       JOIN meal_photos p ON p.id=j.photo_id
       JOIN job_cost_consents c ON c.job_id=j.id
      WHERE j.state IN ('queued','retry_wait') AND m.deleted_at IS NULL AND p.status='local_saved' AND NOT ${retiredReplaceJob('j')}
        AND c.state='granted' AND c.remaining_requests>0 AND c.key_instance_id=?`,
    [keyInstanceId],
  );
  return { taskCount: r?.task_count ?? 0, remainingRequests: r?.remaining_requests ?? 0 };
}

/**
 * 重新拍摄：只有单张正式照片、当前版本没有有效食物、也没有在途识别任务的记录，
 * 才会在新照片保存成功后按普通删除流程（软删除）移除。只读。
 */
export async function canDiscardForRetake(db: SqlDatabase, mealId: string): Promise<boolean> {
  const r = await db.getFirstAsync<{ ok: number }>(
    `SELECT ((SELECT COUNT(*) FROM meal_photos p WHERE p.meal_id=m.id AND p.status!='deleted' AND ${officialPhoto('p')}) = 1
        AND NOT EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active')
        AND NOT EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id=m.id AND j.state IN ('queued','processing','retry_wait') AND NOT ${retiredReplaceJob('j')})) AS ok
       FROM meals m WHERE m.id=? AND m.deleted_at IS NULL`, [mealId],
  );
  return r?.ok === 1;
}

/** W1-09：删除确认框写「这一餐的 N 张照片」。只读。 */
export async function countMealPhotos(db: SqlDatabase, mealId: string): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM meal_photos p WHERE meal_id = ? AND status != 'deleted' AND ${officialPhoto('p')}`, [mealId],
  );
  return r?.n ?? 0;
}

/** W1-06：R2 选日期里标「有记录」的统计日（未删除、未取消）。只读。 */
export async function listRecordDates(db: SqlDatabase, from: string, to: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ statistics_date: string }>(
    `SELECT DISTINCT statistics_date FROM meals
      WHERE deleted_at IS NULL AND status != 'cancelled' AND statistics_date BETWEEN ? AND ?
      ORDER BY statistics_date`, [from, to],
  );
  return rows.map((r) => r.statistics_date);
}

export async function countMeals(db: SqlDatabase): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM meals');
  return r?.n ?? 0;
}

/* ---------- app_settings：Key 暂停标记 ---------- */

const KEY_PAUSE = 'deepseek_key_paused_reason';

export async function getKeyPauseReason(db: SqlDatabase): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [KEY_PAUSE]);
  return r?.value ?? null;
}

/** W1-11：'unverified' = 第一次保存的 Key 测试没成功（网络等原因），在测试成功前不自动识别 */
export type KeyPauseReason = ErrorClass | 'unverified' | 'awaiting_resume_confirmation';

export async function setKeyPauseReason(db: SqlDatabase, reason: KeyPauseReason | null): Promise<void> {
  if (reason === null) {
    await db.runAsync('DELETE FROM app_settings WHERE key = ?', [KEY_PAUSE]);
  } else {
    await db.runAsync(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [KEY_PAUSE, reason],
    );
  }
}

/** 只保存餐次，不影响识别版本、记录时间或统计日。 */
export async function setMealType(db: SqlDatabase, mealId: string, slot: '早餐' | '午餐' | '晚餐' | '加餐', now: number): Promise<void> {
  assertEditingAvailable();
  const result = await db.runAsync('UPDATE meals SET meal_type=?, updated_at=? WHERE id=? AND deleted_at IS NULL', [slot, now, mealId]);
  if (result.changes !== 1) throw new MealEditDeletedError();
}

/** Distinguishable for both local metadata editors; no AI work is scheduled. */
export class MealEditDeletedError extends Error {
  readonly code = 'meal_deleted';
  constructor() { super('记录不可用，无法保存'); this.name = 'MealEditDeletedError'; }
}

export async function updateMealDate(db: SqlDatabase, mealId: string,
  input: Omit<MealDateEditInput, 'capturedAtUtc' | 'tzOffsetMin'>): Promise<void> {
  assertEditingAvailable();
  await db.transaction(async txn => {
    const row = await txn.getFirstAsync<{
      captured_at_utc: number; local_tz_offset_min: number; statistics_date: string; meal_type: string | null;
    }>('SELECT captured_at_utc, local_tz_offset_min, statistics_date, meal_type FROM meals WHERE id=? AND deleted_at IS NULL', [mealId]);
    if (!row) throw new MealEditDeletedError();
    if (row.statistics_date === input.selectedDate) return;
    const edited = computeMealDateEdit({ ...input, capturedAtUtc: row.captured_at_utc, tzOffsetMin: row.local_tz_offset_min });
    const slot = periodOf(row.meal_type, formatClock(row.captured_at_utc, row.local_tz_offset_min));
    const needsSlot = row.meal_type !== slot;
    const result = await txn.runAsync(
      `UPDATE meals SET captured_at_utc=?, statistics_date=?, updated_at=?${needsSlot ? ', meal_type=?' : ''} WHERE id=? AND deleted_at IS NULL`,
      [edited.capturedAtUtc, edited.statisticsDate, input.now, ...(needsSlot ? [slot] : []), mealId]);
    if (result.changes !== 1) throw new MealEditDeletedError();
  });
}

/** Task-local hint, saved before this job's existing independent fee authorization. */
export async function setPhotoTaskDescription(db: SqlDatabase, jobId: string, description: string, now: number): Promise<void> {
  assertEditingAvailable();
  if (description.trim().length > 1000) throw new Error('本次说明最多 1000 个字符');
  await db.transaction(async tx => {
    const job = await tx.getFirstAsync<{ result_json: string | null }>(`SELECT result_json FROM ai_jobs WHERE id=? AND state IN ('queued','retry_wait','failed_final') AND idempotency_key LIKE 'append_photo:v1:%'`, [jobId]);
    if (!job) throw new Error('任务已变化，请刷新');
    await tx.runAsync('UPDATE ai_jobs SET result_json=?,updated_at=? WHERE id=?', [JSON.stringify({ ...jsonObject(job.result_json), task_description: description.trim() || null }), now, jobId]);
  });
}
