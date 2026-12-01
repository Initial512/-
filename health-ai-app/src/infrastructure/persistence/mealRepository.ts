import { estimateManualFood, readManualFood, type FoodCorrection, type PortionEstimate } from '../../domain/meals/manualNutrition.ts';
import { INTAKE_PORTIONS, type IntakePortion } from '../../domain/meals/intakePortion.ts';
import { unestimatedFoods } from '../../domain/recognition/foodRecognition.ts';
import { insertActiveFoodRows, recognitionFoodValues } from './recognitionFoodValues.ts';
import { MealEditDeletedError } from '../../domain/meals/mealEditError.ts';
import { assertEditingAvailable } from '../maintenanceLock.ts';
import { loadFoodAttribution } from './foodAttributionRepository.ts';
import { jsonObject, objectField } from '../../domain/meals/foodAttribution.ts';
import { replaceReview, validReplaceTarget, discardReplacement, applyReplacement } from './replacePhotoRepository.ts';
import { officialPhoto, retiredReplaceJob } from './jobFilters.ts';
import { MEAL_STATUS_DRIFT, syncMealStatusFromJobs } from './mealStatusSync.ts';
import { activeResultJson, foodCorrectionsJson, snapshotFoodsJson } from './sqlFragments.ts';
import { clearMealTaskText } from './mealTaskPrivacy.ts';
/**
 * Meal / MealPhoto / AIJob 的持久化操作。所有关联写入都在单一事务内完成。
 */
import type { ErrorClass, FailureDecision, JobState } from '../../domain/jobs/jobPolicy.ts';
import { MAX_ATTEMPTS, PROCESSING_LEASE_MS } from '../../domain/jobs/jobPolicy.ts';
import { parseFoodRecognition } from '../deepseek/foodRecognition.ts';
import { computeMealDateEdit, type MealDateEditInput } from '../../domain/time/mealDateEdit.ts';
import { formatClock } from '../../domain/time/display.ts';
import { periodOf } from '../../domain/meals/period.ts';
import { applyAppend, assertMealCanChangePhotos } from './appendPhotoRepository.ts';
import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { createDatabaseScope, isDatabaseScopeSource, type DatabaseScopeSource, type SqlDatabase, type SqlDatabaseSource, type SqlExecutor } from './sqlDatabase.ts';
import { REPLACE_PREFIX } from '../../domain/meals/replaceOperation.ts';


/** 追加 / 纠正任务的本次说明存在 result_json.task_description 里。 */
function taskDescriptionOf(json: string | null): string | null {
  const value = jsonObject(json).task_description;
  return typeof value === 'string' ? value : null;
}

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
  retake?: { oldMealId: string; mealType: string | null };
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
export async function createMealWithPhotoAndJob(rawDb: SqlDatabaseSource, i: NewMealInput): Promise<CreateMealResult> {
  const db = createDatabaseScope(rawDb);
  let result: CreateMealResult = { created: false, mealId: '' };
  await db.transaction(async (txn) => {
    if (i.retake) {
      const existing = await txn.getFirstAsync<{ id: string }>('SELECT id FROM meals WHERE client_op_id=?', [i.clientOpId]);
      if (existing) { result = { created: false, mealId: existing.id }; return; }
      await assertRetakeAvailable(txn, i.retake.oldMealId);
    }
    const ins = await txn.runAsync(
      `INSERT INTO meals (id, client_op_id, captured_at_utc, local_tz_offset_min, statistics_date, meal_type, status, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', 1, ?, ?)
       ON CONFLICT(client_op_id) DO NOTHING`,
      [i.mealId, i.clientOpId, i.capturedAtUtc, i.tzOffsetMin, i.statisticsDate, i.retake?.mealType ?? null, i.now, i.now],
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
      await grantJobConsent(txn, i.jobId, i.consent.keyInstanceId, i.now, i.consent.source, i.consent.allowedRequests);
    }
    if (i.retake) {
      await txn.runAsync(
        `INSERT INTO retake_operations (operation_id, old_meal_id, new_meal_id, photo_id, job_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
        [i.clientOpId, i.retake.oldMealId, i.mealId, i.photoId, i.jobId, i.now, i.now],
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

/**
 * 原子领取一个到期任务：queued/retry_wait → processing，attempts+1
 *
 * `validate` 在事务**之前**执行：它要读 SecureStore 与原生网络状态，放进 BEGIN IMMEDIATE
 * 会让整个本地读写（包括首页渲染要的查询）排队等它几十毫秒。
 * 原子性不依赖它：事务内的 WHERE 已覆盖 online 标记、consent.key_instance_id、暂停标记、
 * 餐食未删除、租约与 next_attempt_at；UPDATE 还要求 `changes === 1`，所以并发领取仍然只有一个成功。
 */
export async function claimNextJob(rawDb: SqlDatabaseSource, now: number, keyInstanceId = '', online = false, validate?: () => Promise<boolean>, promptVersion?: string, targetJobId?: string): Promise<ClaimedJob | null> {
  const db = createDatabaseScope(rawDb);
  if (validate && !(await validate())) return null;
  let claimed: ClaimedJob | null = null;
  await db.transaction(async (txn) => {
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
          AND (? IS NULL OR j.id = ?)
          AND c.state = 'granted' AND c.remaining_requests > 0 AND c.key_instance_id = ?
          AND ? = 1
          AND (j.next_attempt_at IS NULL OR j.next_attempt_at <= ?)
          AND m.deleted_at IS NULL
          AND NOT ${retiredReplaceJob('j')}
        ORDER BY j.created_at ASC
        LIMIT 1`,
      [targetJobId ?? null, targetJobId ?? null, keyInstanceId, online ? 1 : 0, now],
    );
    if (!row) return;
    const upd = await txn.runAsync(
      `UPDATE ai_jobs SET state = 'processing', locked_at = ?, attempts = attempts + 1,
              prompt_version = COALESCE(?, prompt_version), updated_at = ?
        WHERE id = ? AND state IN ('queued','retry_wait')`,
      [now, promptVersion ?? null, now, row.id],
    );
    if (upd.changes !== 1) return;
    await syncMealStatusFromJobs(txn, now, [row.meal_id]);
    claimed = {
      jobId: row.id,
      mealId: row.meal_id,
      photoId: row.photo_id,
      relativePath: row.relative_path,
      attempts: row.attempts + 1,
      userDescription: jobDescription(row.idempotency_key, row.result_json, row.user_description),
      isAppend: row.idempotency_key.startsWith(APPEND_PREFIX),
    };
  });
  return claimed;
}

/** 只读：任务当前状态，不存在时为 null。供调度器在授权前判断任务是否已完成或在途。 */
export async function getJobState(db: SqlDatabaseSource, jobId: string): Promise<JobState | null> {
  const row = await createDatabaseScope(db).getFirstAsync<{ state: JobState }>('SELECT state FROM ai_jobs WHERE id=?', [jobId]);
  return row?.state ?? null;
}

/** 明确同意后只授权指定任务；不存在或已删除/在途的任务不能获得授权。 */
export async function authorizeJobs(rawDb: SqlDatabaseSource, jobIds: string[], keyInstanceId: string, now: number, source: 'manual', allowedRequests = MAX_ATTEMPTS): Promise<number> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  if (!keyInstanceId || !Number.isInteger(allowedRequests) || allowedRequests < 1 || allowedRequests > MAX_ATTEMPTS) throw new Error('授权参数无效');
  const ids = [...new Set(jobIds)];
  let count = 0;
  const affected = new Set<string>();
  await db.transaction(async (txn) => {
    for (const id of ids) {
      const row = await txn.getFirstAsync<{ id: string; meal_id: string }>(`SELECT j.id, j.meal_id FROM ai_jobs j JOIN meals m ON m.id=j.meal_id
        JOIN meal_photos p ON p.id=j.photo_id WHERE j.id=? AND j.state IN ('queued','retry_wait','failed_final')
        AND m.deleted_at IS NULL AND p.status='local_saved' AND NOT ${retiredReplaceJob('j')}`, [id]);
      if (!row) throw new Error('任务已变化，请重新确认');
      affected.add(row.meal_id);
      await grantJobConsent(txn, id, keyInstanceId, now, source, allowedRequests);
      await txn.runAsync(`UPDATE ai_jobs SET state='queued', attempts=0, next_attempt_at=?, locked_at=NULL, updated_at=? WHERE id=?`, [now, now, id]);
      count += 1;
    }
    await syncMealStatusFromJobs(txn, now, [...affected]);
  });
  return count;
}

async function grantJobConsent(txn: Pick<SqlDatabase, 'runAsync'>, jobId: string, keyInstanceId: string, now: number,
  source: 'manual' | 'new_photo', allowedRequests = MAX_ATTEMPTS): Promise<void> {
  const budget = allowedRequests;
  await txn.runAsync(`INSERT INTO job_cost_consents (job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
    VALUES (?, 'granted', ?, ?, 'cost-notice-v1', 'queue-v1', ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET state='granted', authorized_at=excluded.authorized_at, source=excluded.source,
    notice_version=excluded.notice_version, rule_version=excluded.rule_version, allowed_requests=excluded.allowed_requests,
    remaining_requests=excluded.remaining_requests, key_instance_id=excluded.key_instance_id`,
  [jobId, now, source, budget, budget, keyInstanceId]);
}

/** Save the hint locally and enqueue a new job against the existing photo. */
export async function queueMealCorrection(rawDb: SqlDatabaseSource, i: {
  mealId: string; jobId: string; description: string; promptVersion: string; now: number; keyInstanceId: string; targetPhotoId?: string; rerecognize?: boolean;
}): Promise<string> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  const description = i.description.trim();
  if ((!description && !i.rerecognize) || description.length > 1000) throw new Error('补充说明需要在 1–1000 个字符之间');
  if (!i.keyInstanceId && !i.rerecognize) throw new Error('请先登录轻食记后再识别');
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
      if (i.keyInstanceId) await grantJobConsent(txn, i.jobId, i.keyInstanceId, i.now, 'manual');
      photoId = i.targetPhotoId;
      return;
    }
    if (photos[0]!.status !== 'local_saved' || (i.targetPhotoId && i.targetPhotoId !== photos[0]!.id)) throw new Error('本地照片不可用，请重新选择照片');
    const meal = { photo_id: photos[0]!.id };
    if (!i.rerecognize) await txn.runAsync('UPDATE meals SET user_description=?,updated_at=? WHERE id=? AND deleted_at IS NULL',
      [description, i.now, i.mealId]);
    // 本次纠正说明存进任务本身（result_json.task_description），连续纠正各用各的文字，互不覆盖。
    await txn.runAsync(
      `INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,result_json,created_at,updated_at)
       VALUES (?,?,'recognize_photo',?,?,'queued',0,?,?,?,?,?)`,
      [i.jobId, `recognize_photo:${meal.photo_id}:${i.promptVersion}:${i.jobId}`, i.mealId, meal.photo_id, i.now, i.promptVersion,
        description ? JSON.stringify({ task_description: description }) : null, i.now, i.now]);
    if (i.keyInstanceId) await grantJobConsent(txn, i.jobId, i.keyInstanceId, i.now, 'manual');
    photoId = meal.photo_id;
  });
  return photoId;
}

/**
 * 请求前先记录可能送达并扣预算；崩溃时保守要求重新确认。
 *
 * `validate` 与 claimNextJob 一样在事务**之前**执行（读 SecureStore 与原生网络状态，不该占着写锁）。
 * 事务内 WHERE 核对授权的归属、剩余额度与任务状态。
 */
const gatewayOperation = (jobId: string) => 'ai_gateway_operation:' + jobId;

export async function hasGatewayOperation(db: SqlDatabaseSource, jobId: string): Promise<boolean> {
  return !!await createDatabaseScope(db).getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [gatewayOperation(jobId)]);
}

/** 服务端已终态的托管任务只能由用户显式新建一次重试；原任务、授权与费用记录全部保留。 */
export async function retrySubmittedMealJob(rawDb: SqlDatabaseSource, i: { sourceJobId: string; jobId: string; now: number }): Promise<void> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  await db.transaction(async txn => {
    const source = await txn.getFirstAsync<{ meal_id: string; photo_id: string; idempotency_key: string; prompt_version: string; result_json: string | null }>(
      `SELECT j.meal_id,j.photo_id,j.idempotency_key,j.prompt_version,j.result_json
       FROM ai_jobs j JOIN meals m ON m.id=j.meal_id JOIN meal_photos p ON p.id=j.photo_id
       JOIN app_settings s ON s.key='ai_gateway_operation:'||j.id
       WHERE j.id=? AND j.state='failed_final' AND j.last_error_class IS NOT 'result_save'
         AND m.deleted_at IS NULL AND p.status='local_saved' AND NOT ${retiredReplaceJob('j')}`,
      [i.sourceJobId],
    );
    if (!source) throw new Error('任务已变化，请重新确认');
    const replacement = source.idempotency_key.startsWith(REPLACE_PREFIX);
    if (replacement) {
      const review = replaceReview(source.result_json);
      if (review?.mode !== 'correction' || review.status !== 'pending' || review.targetPhotoId !== source.photo_id
        || !await validReplaceTarget(txn, source.meal_id, review)) throw new Error('餐食已变化，请重新读取后再试');
      // Transfer the review to the retry while keeping the failed task and its request history.
      await txn.runAsync(`UPDATE ai_jobs SET result_json=json_set(result_json,'$.replace_review.status','discarded'),updated_at=? WHERE id=?`,
        [i.now, i.sourceJobId]);
    } else {
      await assertMealCanChangePhotos(txn, source.meal_id);
    }
    const latest = await txn.getFirstAsync<{ created_at: number }>('SELECT MAX(created_at) created_at FROM ai_jobs WHERE meal_id=?', [source.meal_id]);
    const idempotencyKey = replacement ? `${REPLACE_PREFIX}correction:${i.jobId}` : `${source.idempotency_key}:retry:${i.jobId}`;
    await txn.runAsync(`INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,result_json,created_at,updated_at)
      VALUES (?,?,'recognize_photo',?,?,'queued',0,?,?,?,?,?)`,
    [i.jobId, idempotencyKey, source.meal_id, source.photo_id, i.now, source.prompt_version, source.result_json,
      Math.max(i.now, (latest?.created_at ?? i.now - 1) + 1), i.now]);
    await txn.runAsync("UPDATE retake_operations SET job_id=?,updated_at=? WHERE job_id=? AND status='pending'", [i.jobId, i.now, i.sourceJobId]);
    await syncMealStatusFromJobs(txn, i.now, [source.meal_id]);
  });
}

export async function reserveRequest(rawDb: SqlDatabaseSource, jobId: string, instance: string, now: number, online: boolean, validate?: () => Promise<boolean>, singleRequest = false, throughGateway = false): Promise<boolean> {
  const db = createDatabaseScope(rawDb);
  if (validate && !(await validate())) return false;
  let reserved = false;
  await db.transaction(async (txn) => {
    if (await txn.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [gatewayOperation(jobId)])) return;
    const update = await txn.runAsync(`UPDATE job_cost_consents SET remaining_requests=CASE WHEN ?=1 THEN 0 ELSE remaining_requests-1 END
      WHERE job_id=? AND state='granted' AND key_instance_id=? AND remaining_requests>0 AND ?=1
      AND EXISTS (SELECT 1 FROM ai_jobs j JOIN meals m ON m.id=j.meal_id WHERE j.id=job_cost_consents.job_id AND j.state='processing' AND m.deleted_at IS NULL AND NOT ${retiredReplaceJob('j')})`,
    [singleRequest ? 1 : 0, jobId, instance, online ? 1 : 0]);
    if (!update.changes) return;
    await txn.runAsync(`INSERT INTO job_request_attempts (job_id,started_at,outcome) VALUES (?,?,'reserved')`, [jobId, now]);
    if (throughGateway) await txn.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [gatewayOperation(jobId), String(now)]);
    reserved = true;
  });
  return reserved;
}

function jobDescription(key: string, task: string | null, meal: string | null): string | null {
  const description = taskDescriptionOf(task);
  return key.startsWith(APPEND_PREFIX) || key.startsWith(REPLACE_PREFIX) ? description : description || meal;
}

export async function gatewayPendingJobs(db: SqlDatabaseSource, target?: string, after?: { createdAt: number; jobId: string }) {
  const rows = await createDatabaseScope(db).getAllAsync<{ jobId: string; mealId: string; attempts: number; isAppend: number; startedAt: number; createdAt: number;
    idempotency_key: string; result_json: string | null; user_description: string | null }>(
    `SELECT j.id AS jobId, j.meal_id AS mealId, j.attempts, j.idempotency_key, j.result_json, m.user_description,
      j.idempotency_key LIKE '${APPEND_PREFIX}%' AS isAppend, CAST(s.value AS INTEGER) AS startedAt, j.created_at AS createdAt
      FROM ai_jobs j JOIN meals m ON m.id=j.meal_id
      JOIN app_settings s ON s.key='ai_gateway_operation:'||j.id
      WHERE (j.state='processing' OR (j.state='failed_final' AND j.last_error_class='result_save') OR (j.state='queued' AND EXISTS (
        SELECT 1 FROM job_cost_consents c WHERE c.job_id=j.id AND c.state='delivery_uncertain')))
        AND m.deleted_at IS NULL AND (? IS NULL OR j.id=?)
        AND (? IS NULL OR j.created_at>? OR (j.created_at=? AND j.id>?))
      ORDER BY j.created_at,j.id LIMIT 10`,
    [target ?? null, target ?? null, after?.createdAt ?? null, after?.createdAt ?? null, after?.createdAt ?? null, after?.jobId ?? null]);
  return rows.map(({ idempotency_key, result_json, user_description, ...job }) => ({
    ...job, userDescription: jobDescription(idempotency_key, result_json, user_description),
  }));
}

/** 恢复已提交任务的原查询，包括服务端成功但本地保存失败的任务。 */
export async function resumeGatewayOperation(rawDb: SqlDatabaseSource, jobId: string, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  await db.transaction(async txn => {
    const resumed = await txn.runAsync(`UPDATE ai_jobs SET state='processing',locked_at=NULL,updated_at=?
      WHERE id=? AND ((state='failed_final' AND last_error_class='result_save') OR (state='queued'
        AND EXISTS (SELECT 1 FROM job_cost_consents c WHERE c.job_id=ai_jobs.id AND c.state='delivery_uncertain')))
      AND EXISTS (SELECT 1 FROM app_settings s WHERE s.key='ai_gateway_operation:'||ai_jobs.id)
      AND EXISTS (SELECT 1 FROM meals m WHERE m.id=ai_jobs.meal_id AND m.deleted_at IS NULL)`, [now, jobId]);
    if (!resumed.changes) return;
    const job = await txn.getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId]);
    if (job) await syncMealStatusFromJobs(txn, now, [job.meal_id]);
  });
}

/** Only after the server definitively rejected the submission: no server task exists for this operation. */
export async function clearGatewayOperation(db: SqlDatabaseSource, jobId: string) {
  await createDatabaseScope(db).runAsync("DELETE FROM app_settings WHERE key=? AND EXISTS (SELECT 1 FROM ai_jobs WHERE id=? AND state='failed_final')", [gatewayOperation(jobId), jobId]);
}

export async function noteGatewayPending(db: SqlDatabaseSource, jobId: string, message: string) {
  await createDatabaseScope(db).runAsync("UPDATE ai_jobs SET last_error_message=? WHERE id=? AND state='processing'", [message, jobId]);
}

export async function markDeliveryUncertain(rawDb: SqlDatabaseSource, jobId: string, now: number, errorClass: ErrorClass = 'unknown'): Promise<void> {
  const db = createDatabaseScope(rawDb);
  await db.transaction(async (txn) => {
    const job = await txn.getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId]);
    await txn.runAsync(`UPDATE job_request_attempts SET outcome='delivery_uncertain', finished_at=? WHERE job_id=? AND outcome='reserved'`, [now, jobId]);
    await txn.runAsync(`UPDATE job_cost_consents SET state='delivery_uncertain' WHERE job_id=?`, [jobId]);
    await txn.runAsync(`UPDATE ai_jobs SET state='queued', locked_at=NULL, last_error_class=?, last_error_message='请求可能已送达，请确认后继续', updated_at=? WHERE id=? AND state='processing'`, [errorClass, now, jobId]);
    if (job) await syncMealStatusFromJobs(txn, now, [job.meal_id]);
  });
}

/** Unexpected failure before transport invocation: release budget and the processing lease. */
export async function requeueUnsentJob(rawDb: SqlDatabaseSource, jobId: string, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  await db.transaction(async tx => {
    const job = await tx.getFirstAsync<{ meal_id: string }>("SELECT meal_id FROM ai_jobs WHERE id=? AND state='processing'", [jobId]);
    await tx.runAsync('DELETE FROM app_settings WHERE key=?', [gatewayOperation(jobId)]);
    await releaseReservedRequest(tx, jobId, now);
    if (!job) return;
    await tx.runAsync(`UPDATE ai_jobs SET state='queued', attempts=MAX(0,attempts-1), locked_at=NULL,
      next_attempt_at=?, last_error_class='unknown', last_error_message='本地处理失败，请重试', updated_at=? WHERE id=? AND state='processing'`, [now, now, jobId]);
    await syncMealStatusFromJobs(tx, now, [job.meal_id]);
  });
}

/** 退回一次「已预留但确定未发送」的请求额度；返回是否真的退回过。 */
export async function releaseReservedRequest(txn: Pick<SqlDatabase, 'runAsync'>, jobId: string, now: number): Promise<boolean> {
  const released = await txn.runAsync(
    `UPDATE job_request_attempts SET outcome='not_sent', finished_at=? WHERE job_id=? AND outcome='reserved'`,
    [now, jobId],
  );
  if (!released.changes) return false;
  await txn.runAsync(`UPDATE job_cost_consents SET remaining_requests=MIN(allowed_requests,remaining_requests+1)
    WHERE job_id=? AND state='granted'`, [jobId]);
  return true;
}

/** Invoke the transport synchronously while the same write boundary excludes meal deletion. */
export async function startReservedMealRequest(
  rawDb: SqlDatabaseSource, jobId: string, now: () => number, start: () => boolean,
): Promise<'started' | 'inactive' | 'aborted'> {
  const db = createDatabaseScope(rawDb);
  let result: 'started' | 'inactive' | 'aborted' = 'inactive';
  await db.transaction(async tx => {
    const live = await tx.getFirstAsync(
      `SELECT 1 FROM ai_jobs j JOIN meals m ON m.id=j.meal_id
       WHERE j.id=? AND j.state='processing' AND m.deleted_at IS NULL`, [jobId]);
    if (live) {
      if (start()) {
        result = 'started';
        return;
      }
      result = 'aborted';
    }
    await releaseReservedRequest(tx, jobId, now());
  });
  return result;
}

/** 本地 transport 在 fetch 前明确阻止请求：退回预留额度并停止任务，禁止自动重发。 */
export async function markRequestNotSent(rawDb: SqlDatabaseSource, jobId: string, now: number, message: string): Promise<void> {
  const db = createDatabaseScope(rawDb);
  await db.transaction(async (txn) => {
    const job = await txn.getFirstAsync<{ id: string; meal_id: string }>(`SELECT id, meal_id FROM ai_jobs WHERE id=? AND state='processing'`, [jobId]);
    if (!job) return;
    if (await releaseReservedRequest(txn, jobId, now)) {
      await txn.runAsync(`UPDATE ai_jobs SET attempts=MAX(0,attempts-1) WHERE id=? AND state='processing'`, [jobId]);
    }
    await txn.runAsync(`UPDATE ai_jobs SET state='failed_final', locked_at=NULL, next_attempt_at=NULL,
      last_error_class='transport_blocked', last_error_message=?, updated_at=? WHERE id=? AND state='processing'`,
    [message, now, jobId]);
    await syncMealStatusFromJobs(txn, now, [job.meal_id]);
  });
}

/**
 * 恢复被中断的 processing 任务（进程被杀/卡死）。请求可能已发出并计费，
 * 因此已计入的 attempts 不回退；已达上限的直接 failed_final。
 *
 * sweepAllMeals：仅冷启动传 true。旧版本遗留的状态镜像按当前 schema 版本修复一次，
 * 标记与修复同事务提交；失败不留标记。后续启动/心跳只同步真正受影响的餐食。
 * 这不是任务恢复的水位：每次仍检查 processing 租约，不会漏掉崩溃中断的任务。
 */
export async function recoverInterruptedJobs(rawDb: SqlDatabaseSource, now: number, olderThanMs: number, sweepAllMeals = false): Promise<number> {
  const db = createDatabaseScope(rawDb);
  const cutoff = now - olderThanMs;
  const localOnly = "NOT EXISTS (SELECT 1 FROM app_settings s WHERE s.key='ai_gateway_operation:'||ai_jobs.id)";
  const staleMeals = `SELECT DISTINCT meal_id FROM ai_jobs WHERE state='processing' AND locked_at<=? AND ${localOnly}`;
  const activeMeals = "SELECT DISTINCT meal_id FROM ai_jobs WHERE state IN ('queued','processing','retry_wait')";
  const repairKey = 'startup_meal_status_repair_v1';
  // 只读预检：没有超过租约仍停在 processing 的任务时直接返回，不开写事务、不写任何行。
  // 受影响餐食必须在 UPDATE 之前取：更新后这些行就不再满足 state='processing'。
  // 冷启动把租约、修复标记和在途餐食合成一次只读查询，首屏前少几次驱动往返。
  const startup = sweepAllMeals ? await db.getFirstAsync<{ version: number; done: string | null; stale: string; active: string }>(
    `SELECT (SELECT COALESCE(MAX(version),0) FROM schema_migrations) AS version,
      (SELECT value FROM app_settings WHERE key=?) AS done,
      (SELECT json_group_array(meal_id) FROM (${staleMeals})) AS stale,
      (SELECT json_group_array(meal_id) FROM (${activeMeals})) AS active`,
    [repairKey, cutoff]) : null;
  const stale = startup ? JSON.parse(startup.stale) as string[]
    : (await db.getAllAsync<{ meal_id: string }>(staleMeals, [cutoff])).map((row) => row.meal_id);
  const needsSweep = !!startup && startup.done !== String(startup.version);
  // 新提交的纠正/追加可能尚未领取，meals 仍保留先前快照状态。它们不是旧 schema 遗留：
  // 每次启动仍按 state 索引取得全部在途餐食，并在首屏前定向同步，不能只靠一次性标记。
  const active = startup && !needsSweep ? JSON.parse(startup.active) as string[] : [];
  if (!stale.length && !needsSweep) {
    if (!active.length) return 0;
    // 在途餐食的镜像都已一致时，定向同步不会改写任何行，不为它开写事务。
    const drift = await db.getFirstAsync<{ drift: number }>(
      `SELECT EXISTS (SELECT 1 FROM meals WHERE deleted_at IS NULL AND id IN (${activeMeals}) AND ${MEAL_STATUS_DRIFT}) AS drift`);
    if (!drift?.drift) return 0;
  }
  const mealIds = [...new Set([...stale, ...active])];
  let recovered = 0;
  await db.transaction(async (txn) => {
    if (stale.length) {
      await txn.runAsync(`UPDATE job_cost_consents SET state='delivery_uncertain' WHERE job_id IN
        (SELECT ai_jobs.id FROM ai_jobs JOIN job_request_attempts a ON a.job_id=ai_jobs.id WHERE ai_jobs.state='processing' AND ai_jobs.locked_at<=? AND a.outcome='reserved' AND ${localOnly})`, [cutoff]);
      await txn.runAsync(`UPDATE job_request_attempts SET outcome='delivery_uncertain', finished_at=? WHERE outcome='reserved' AND job_id IN
        (SELECT id FROM ai_jobs WHERE state='processing' AND locked_at<=? AND ${localOnly})`, [now, cutoff]);
      const exhausted = await txn.runAsync(
        `UPDATE ai_jobs SET state = 'failed_final', locked_at = NULL, last_error_class = 'unknown',
                last_error_message = '处理被中断且已达重试上限', updated_at = ?
          WHERE state = 'processing' AND locked_at <= ? AND attempts >= ? AND ${localOnly}`,
        [now, cutoff, MAX_ATTEMPTS],
      );
      const requeued = await txn.runAsync(
        `UPDATE ai_jobs SET state = 'queued', locked_at = NULL, next_attempt_at = ?, updated_at = ?
          WHERE state = 'processing' AND locked_at <= ? AND ${localOnly}`,
        [now, now, cutoff],
      );
      recovered = exhausted.changes + requeued.changes;
    }
    // 并发启动可能已完成同版本修复；事务内重读，避免重复全表工作。
    const current = needsSweep ? await txn.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key=?', [repairKey]) : null;
    if (needsSweep && current?.value !== String(startup!.version)) {
      await syncMealStatusFromJobs(txn, now);
      await txn.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
        [repairKey, String(startup!.version)]);
    } else if (recovered > 0 || active.length) {
      for (let offset = 0; offset < mealIds.length; offset += 200) {
        await syncMealStatusFromJobs(txn, now, mealIds.slice(offset, offset + 200));
      }
    }
  });
  return recovered;
}

export interface JobSuccessInput {
  autoApply?: boolean;
  jobId: string;
  now: number;
  httpStatus: number;
  model: string | null;
  finishReason: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  latencyMs: number | null;
  resultJson: string;
}

export type CommitOutcome = 'committed' | 'discarded';

/** 晚到结果保护：任务必须仍为 processing 且餐食未被删除，否则丢弃 */
export async function completeJob(rawDb: SqlDatabaseSource, i: JobSuccessInput): Promise<CommitOutcome> {
  const db = createDatabaseScope(rawDb);
  const recognition = parseFoodRecognition(i.resultJson);
  if (!recognition.ok) throw new Error('无法保存未校验的识别结果');
  if (recognition.value.food_items.some((food) => food.kcal === null || food.protein_g === null || food.fat_g === null || food.carbs_g === null)) {
    throw new Error('新识别结果缺少营养估算');
  }
  let outcome: CommitOutcome = 'discarded';
  await db.transaction(async (txn) => {
    const row = await txn.getFirstAsync<{ state: JobState; meal_id: string; meal_revision: number; prompt_version: string; idempotency_key: string; result_json: string | null; deleted_at: number | null; last_error_class: string | null }>(
      `SELECT j.state, j.meal_id, m.revision AS meal_revision, j.prompt_version, j.idempotency_key, j.result_json, m.deleted_at, j.last_error_class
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
    let originPhotoId: string | null = null;
    if (hasNutrition && !isAppend && !isReplace) {
      const originJob = await txn.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [i.jobId]);
      originPhotoId = originJob?.photo_id ?? null;
    }
    const result = { ...jsonObject(row.result_json), ...jsonObject(i.resultJson) };
    if (isAppend && hasNutrition) result.append_review = { ...objectField(result.append_review), status: 'pending', baseRevision: row.meal_revision };
    if (isReplace) result.replace_review = review;
    const resultJson = JSON.stringify(result);
    await txn.runAsync(`UPDATE job_request_attempts SET outcome='succeeded', finished_at=? WHERE job_id=?
      AND (outcome='reserved' OR (?='result_save' AND outcome='failed'
        AND EXISTS (SELECT 1 FROM app_settings WHERE key=?)))`, [i.now, i.jobId, row.last_error_class, gatewayOperation(i.jobId)]);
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
    // A sync receipt can carry this operation's foods before its lookup returns.
    // Keep the applied snapshot and any intake edits while settling the local job.
    if (hasNutrition && !isAppend && !isReplace && await txn.getFirstAsync(
      "SELECT 1 FROM food_items WHERE meal_id=? AND meal_revision=? AND source_job_id=? AND status='active' LIMIT 1",
      [row.meal_id, row.meal_revision, i.jobId],
    )) {
      await syncMealStatusFromJobs(txn, i.now, [row.meal_id]);
      outcome = 'committed';
      return;
    }
    const nextRevision = row.meal_revision + 1;
    if (isAppend && hasNutrition && i.autoApply) {
      await applyAppend(txn, row.meal_id, i.jobId, recognition.value.food_items.map((_, index) => index), i.now);
      outcome = 'committed';
      return;
    }
    if (isReplace && hasNutrition && i.autoApply) {
      await applyReplacement(txn, row.meal_id, i.jobId, true, i.now);
      outcome = 'committed';
      return;
    }
    if (!hasNutrition && i.autoApply && await txn.getFirstAsync(
      "SELECT id FROM food_items WHERE meal_id=? AND meal_revision=? AND status='active' LIMIT 1", [row.meal_id, row.meal_revision])) {
      await txn.runAsync("UPDATE ai_jobs SET state='failed_final',last_error_class='response_parse',last_error_message=? WHERE id=?",
        ['未得到可靠的新结果，已保留上次结果', i.jobId]);
      await syncMealStatusFromJobs(txn, i.now, [row.meal_id]);
      outcome = 'committed';
      return;
    }
    if (isAppend || isReplace || !hasNutrition) {
      if ((isAppend || isReplace) && !hasNutrition) await txn.runAsync(`UPDATE ai_jobs SET state='failed_final',last_error_class='response_parse',last_error_message=? WHERE id=?`, [isReplace ? '补充线索下没有得到可靠的食物营养结果，已保留原识别' : '照片已加入，更新失败，沿用上次结果', i.jobId]);
      await syncMealStatusFromJobs(txn, i.now, [row.meal_id]);
      outcome = 'committed';
      return;
    }
    if (hasNutrition) {
      await txn.runAsync(`UPDATE food_items SET status='deleted',updated_at=? WHERE meal_id=? AND status!='deleted'`, [i.now, row.meal_id]);
      await insertActiveFoodRows(txn, recognition.value.food_items.map((food, index) => [`${i.jobId}:${index}`, row.meal_id, nextRevision, food.display_name,
        ...recognitionFoodValues(food, `deepseek:${i.model ?? 'vision'}`, row.prompt_version, recognition.value.uncertainty_notes),
        i.now, originPhotoId, i.jobId, index, 1]));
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

export async function failJob(rawDb: SqlDatabaseSource, i: JobFailureInput): Promise<CommitOutcome> {
  const db = createDatabaseScope(rawDb);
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
    await syncMealStatusFromJobs(txn, i.now, [row.meal_id]);
    outcome = 'committed';
  });
  return outcome;
}

/** 用户删除餐食：软删除 + 取消任务。照片文件由调用方在事务提交后删除。 */
export async function cancelMeal(rawDb: SqlDatabaseSource, mealId: string, now: number, unapprovedOnly = false): Promise<string[]> {
  const db = createDatabaseScope(rawDb);
  let paths: string[] = [];
  await db.transaction(async (txn) => {
    if (unapprovedOnly && !await txn.getFirstAsync(
      `SELECT 1 FROM meals m JOIN ai_jobs j ON j.meal_id=m.id
       WHERE m.id=? AND m.deleted_at IS NULL AND m.status='queued' AND m.revision=1
         AND j.state='queued' AND j.attempts=0 AND j.kind='recognize_photo'
         AND (SELECT COUNT(*) FROM ai_jobs WHERE meal_id=m.id)=1
         AND (SELECT COUNT(*) FROM meal_photos WHERE meal_id=m.id)=1
         AND NOT EXISTS (SELECT 1 FROM job_cost_consents WHERE job_id=j.id)
         AND NOT EXISTS (SELECT 1 FROM job_request_attempts WHERE job_id=j.id)
         AND NOT EXISTS (SELECT 1 FROM food_items WHERE meal_id=m.id)`, [mealId],
    )) throw new Error('记录状态已变化，请返回查看最新状态。');
    paths = await cancelMealInTransaction(txn, mealId, now);
  });
  return paths;
}

export async function cancelMealInTransaction(txn: SqlExecutor, mealId: string, now: number): Promise<string[]> {
  await txn.runAsync(
    `UPDATE meals SET status = 'cancelled', deleted_at = ?, updated_at = ?, revision = revision + 1, user_description = NULL
      WHERE id = ? AND deleted_at IS NULL`,
    [now, now, mealId],
  );
  await txn.runAsync(
    `UPDATE ai_jobs SET state = 'cancelled', locked_at = NULL, updated_at = ?
      WHERE meal_id = ? AND state NOT IN ('completed','cancelled')`,
    [now, mealId],
  );
  await clearMealTaskText(txn, mealId);
  await txn.runAsync('DELETE FROM meal_food_corrections WHERE meal_id=?', [mealId]);
  const rows = await txn.getAllAsync<{ relative_path: string }>(
    `SELECT relative_path FROM meal_photos WHERE meal_id = ? AND status != 'deleted'`,
    [mealId],
  );
  await txn.runAsync(`UPDATE meal_photos SET status = 'deleted' WHERE meal_id = ?`, [mealId]);
  return rows.map(r => r.relative_path);
}

export async function markPhotoMissing(db: SqlDatabaseSource, photoId: string): Promise<void> {
  await createDatabaseScope(db).runAsync(`UPDATE meal_photos SET status = 'missing' WHERE id = ? AND status = 'local_saved'`, [photoId]);
}

/** 用户修复照片/重新提交：仅允许 failed_final 的任务重新排队，并重置计数 */
export async function requeueFailedJob(rawDb: SqlDatabaseSource, jobId: string, now: number): Promise<boolean> {
  const db = createDatabaseScope(rawDb);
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
    if (ok) {
      const job = await txn.getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId]);
      if (job) await syncMealStatusFromJobs(txn, now, [job.meal_id]);
    }
  });
  return ok;
}

export interface MealListRow {
  meal_id: string;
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
  job_photo_id?: string;
  append_review_status?: string | null;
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
  food_corrections_json?: string;
  food_source_photos_json?: string;
  idempotency_key?: string;
  consent_state?: 'granted' | 'revoked' | 'delivery_uncertain' | null;
  remaining_requests?: number | null;
  consent_key_instance_id?: string | null;
}

/**
 * 餐食列表行（MealListRow）的列清单与「首张正式照片」JOIN，listActiveMeals 与 findMealRecord 共用。
 * 两者只在「取哪一条任务」和 WHERE 上不同，列清单改一处即可。
 */
const MEAL_LIST_SELECT = (includeFoodSources = false) => `SELECT m.id AS meal_id, m.captured_at_utc, m.local_tz_offset_min, m.meal_type, m.statistics_date, m.status AS meal_status, m.user_description, m.revision,
            p.id AS photo_id, p.relative_path, p.status AS photo_status, p.byte_size,
            j.id AS job_id, j.photo_id AS job_photo_id, j.idempotency_key,
            json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json ELSE '{}' END,'$.append_review.status') AS append_review_status, j.state AS job_state, j.attempts, j.next_attempt_at, j.last_error_class,
            j.last_error_message, j.last_http_status, j.model, j.finish_reason, j.prompt_tokens,
            j.completion_tokens, j.total_tokens, j.latency_ms,
            ${activeResultJson('m')} AS result_json,
            ${snapshotFoodsJson('m')} AS snapshot_foods_json,
            ${foodCorrectionsJson('m')} AS food_corrections_json,
            ${includeFoodSources ? `json_object(
              'foods', (SELECT json_group_object(f.id, f.source_photo_id) FROM food_items f
                WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active'),
              'corrections', (SELECT json_group_object(c.id, f.source_photo_id) FROM meal_food_corrections c
                LEFT JOIN food_items f ON f.id=c.food_id AND f.meal_id=c.meal_id
                WHERE c.meal_id=m.id AND (c.food_id IS NULL OR c.linked_revision=m.revision))
            ) AS food_source_photos_json,` : ''}
            j.raw_content_excerpt,
            c.state AS consent_state, c.remaining_requests, c.key_instance_id AS consent_key_instance_id
       FROM meals m
       JOIN meal_photos p ON p.id=COALESCE(
         (SELECT official.id FROM meal_photos official WHERE official.meal_id=m.id AND official.status!='deleted'
          AND ${officialPhoto('official')} ORDER BY official.created_at,official.id LIMIT 1),
         (SELECT removed.id FROM meal_photos removed WHERE removed.meal_id=m.id AND removed.status='deleted'
          AND ${officialPhoto('removed')} ORDER BY removed.created_at,removed.id LIMIT 1))`;

export async function listActiveMeals(db: SqlDatabaseSource, limit = 50): Promise<MealListRow[]> {
  return createDatabaseScope(db).getAllAsync<MealListRow>(
    `${MEAL_LIST_SELECT()}
       JOIN ai_jobs j ON j.meal_id = m.id AND j.id = (SELECT latest.id FROM ai_jobs latest WHERE latest.meal_id=m.id AND (latest.state!='cancelled' OR latest.id='cloud-sync-'||latest.meal_id) AND NOT ${retiredReplaceJob('latest')} ORDER BY (latest.id='cloud-sync-'||latest.meal_id),latest.created_at DESC,latest.id DESC LIMIT 1)
       LEFT JOIN job_cost_consents c ON c.job_id = j.id
      WHERE m.deleted_at IS NULL
      ORDER BY m.captured_at_utc DESC
      LIMIT ?`,
    [limit],
  );
}

/** W1-09：打开任意一天的餐食详情时按 id 读这一餐（不受「最近 50 条」限制）。只读。 */
export async function findMealRecord(db: SqlDatabaseSource, mealId: string, jobId?: string): Promise<MealListRow | null> {
  return createDatabaseScope(db).getFirstAsync<MealListRow>(
    `${MEAL_LIST_SELECT(true)}
       JOIN ai_jobs j ON j.meal_id = m.id
       LEFT JOIN job_cost_consents c ON c.job_id = j.id
      WHERE m.deleted_at IS NULL AND m.id = ? AND NOT ${retiredReplaceJob('j')}
        ${jobId ? 'AND j.id=?' : "AND (j.state!='cancelled' OR j.id='cloud-sync-'||m.id)"}
      ORDER BY (j.id='cloud-sync-'||m.id), j.created_at DESC, j.id DESC
      LIMIT 1`,
    jobId ? [mealId, jobId] : [mealId],
  );
}

/** W1-11：M2「识别未完成 N 条」。只读。 */
export async function countFailedRecognition(db: SqlDatabaseSource): Promise<number> {
  // 只统计「当前仍没有可用营养、且最新有效任务失败」的餐食：
  // 旧任务作为审计保留，不能因为曾经失败一次就永久计入；纠正任务成功后应回到 0。
  const r = await createDatabaseScope(db).getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM meals m
      WHERE m.deleted_at IS NULL AND m.status = 'failed_final'
        AND NOT EXISTS (
          SELECT 1 FROM food_items f
          WHERE f.meal_id = m.id AND f.meal_revision = m.revision AND f.status = 'active'
        )`,
  );
  return r?.n ?? 0;
}

export async function listReferencedPhotoPaths(db: SqlDatabaseSource): Promise<string[]> {
  const rows = await createDatabaseScope(db).getAllAsync<{ relative_path: string }>(
    `SELECT relative_path FROM meal_photos WHERE status != 'deleted'`,
  );
  return rows.map((r) => r.relative_path);
}

/**
 * 识别中心跳用的轻量指纹：在途任务的条数 + 最新更新时刻。走 state 索引，一条 SQL。
 * 指纹不变说明首页要显示的内容没变，心跳就不读整份快照、不 setState。
 * 任务完成会离开在途集合（条数或时刻变化），因此完成那一刻一定会刷新。
 */
export async function inFlightJobSignature(db: SqlDatabaseSource): Promise<string> {
  const r = await createDatabaseScope(db).getFirstAsync<{ n: number; u: number | null }>(
    `SELECT COUNT(*) AS n, MAX(updated_at) AS u FROM ai_jobs WHERE state IN ('queued','processing','retry_wait')`);
  return `${r?.n ?? 0}:${r?.u ?? 0}`;
}

/** 没有网关时，只为超出租约的本机在途任务启动状态恢复。 */
export async function hasInterruptedJobs(db: SqlDatabaseSource, now: number): Promise<boolean> {
  const r = await createDatabaseScope(db).getFirstAsync<{ ok: number }>(
    `SELECT 1 AS ok FROM ai_jobs j JOIN meals m ON m.id = j.meal_id
      WHERE m.deleted_at IS NULL AND NOT ${retiredReplaceJob('j')}
        AND j.state = 'processing' AND j.locked_at <= ?
        AND NOT EXISTS (SELECT 1 FROM app_settings s WHERE s.key = 'ai_gateway_operation:' || j.id)
      LIMIT 1`, [now - PROCESSING_LEASE_MS],
  );
  return r?.ok === 1;
}

/**
 * 查待识别数量（排队或等待重试、餐食未删除）。只读。
 */
export async function countPendingRecognition(db: SqlDatabaseSource): Promise<number> {
  const r = await createDatabaseScope(db).getFirstAsync<{ n: number }>(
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
export async function countResumableAuthorizedJobs(db: SqlDatabaseSource, keyInstanceId: string): Promise<ResumableAuthorizedJobs> {
  if (!keyInstanceId) return { taskCount: 0, remainingRequests: 0 };
  const r = await createDatabaseScope(db).getFirstAsync<{ task_count: number; remaining_requests: number }>(
    `SELECT COUNT(*) AS task_count, COALESCE(SUM(MIN(c.remaining_requests, ?)), 0) AS remaining_requests
       FROM ai_jobs j
       JOIN meals m ON m.id=j.meal_id
       JOIN meal_photos p ON p.id=j.photo_id
       JOIN job_cost_consents c ON c.job_id=j.id
      WHERE j.state IN ('queued','retry_wait') AND m.deleted_at IS NULL AND p.status='local_saved' AND NOT ${retiredReplaceJob('j')}
        AND c.state='granted' AND c.remaining_requests>0 AND c.key_instance_id=?`,
    [MAX_ATTEMPTS, keyInstanceId],
  );
  return { taskCount: r?.task_count ?? 0, remainingRequests: r?.remaining_requests ?? 0 };
}

/**
 * 重新拍摄：只有单张正式照片、没有有效营养或前景食物线索、也没有在途任务的记录，
 * 才会在新照片保存成功后按普通删除流程（软删除）移除。只读。
 */
export async function canDiscardForRetake(db: SqlExecutor | DatabaseScopeSource, mealId: string): Promise<boolean> {
  const exec = isDatabaseScopeSource(db) ? db.openScope() : db;
  const r = await exec.getFirstAsync<{ ok: number; result_json: string | null }>(
    `SELECT ((SELECT COUNT(*) FROM meal_photos p WHERE p.meal_id=m.id AND p.status!='deleted' AND ${officialPhoto('p')}) = 1
        AND NOT EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active')
        AND NOT EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id=m.id AND j.state IN ('queued','processing','retry_wait') AND NOT ${retiredReplaceJob('j')})) AS ok, ${activeResultJson('m')} AS result_json
       FROM meals m WHERE m.id=? AND m.deleted_at IS NULL`, [mealId],
  );
  if (r?.ok !== 1) return false;
  const parsed = r.result_json ? parseFoodRecognition(r.result_json) : null;
  return !parsed?.ok || !unestimatedFoods(parsed.value).length;
}

export class RetakeUnavailableError extends Error {}

export async function assertRetakeAvailable(db: SqlExecutor | DatabaseScopeSource, mealId: string): Promise<void> {
  const exec = isDatabaseScopeSource(db) ? db.openScope() : db;
  const pending = await exec.getFirstAsync(
    "SELECT 1 FROM retake_operations WHERE status='pending' AND (old_meal_id=? OR new_meal_id=?)",
    [mealId, mealId],
  );
  if (pending) throw new RetakeUnavailableError('这条记录已有待处理的重新拍摄，请先在餐食详情中处理。');
  if (!await canDiscardForRetake(exec, mealId)) {
    throw new RetakeUnavailableError('原记录状态已变化，暂时无法重新拍摄。请返回查看原记录。');
  }
}

/** W1-09：删除确认框写「这一餐的 N 张照片」。只读。 */
export async function countMealPhotos(db: SqlDatabaseSource, mealId: string): Promise<number> {
  const r = await createDatabaseScope(db).getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM meal_photos p WHERE meal_id = ? AND status != 'deleted' AND ${officialPhoto('p')}`, [mealId],
  );
  return r?.n ?? 0;
}

/** W1-06：R2 选日期里标「有记录」的统计日（未删除、未取消）。只读。 */
export async function listRecordDates(db: SqlDatabaseSource, from: string, to: string): Promise<string[]> {
  // Return one native row even for years of history; SQLite still deduplicates and sorts the dates.
  const row = await createDatabaseScope(db).getFirstAsync<{ dates: string }>(
    `SELECT json_group_array(statistics_date) AS dates FROM (
      SELECT statistics_date FROM meal_days
        WHERE statistics_date BETWEEN ? AND ? ORDER BY statistics_date
    )`, [from, to],
  );
  return JSON.parse(row?.dates ?? '[]') as string[];
}

export async function countMeals(db: SqlDatabaseSource): Promise<number> {
  const r = await createDatabaseScope(db).getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM meals');
  return r?.n ?? 0;
}

/** 只保存餐次，不影响识别版本、记录时间或统计日。 */
export async function setMealType(db: SqlDatabaseSource, mealId: string, slot: '早餐' | '午餐' | '晚餐' | '加餐', now: number): Promise<void> {
  assertEditingAvailable();
  const result = await createDatabaseScope(db).runAsync('UPDATE meals SET meal_type=?, updated_at=? WHERE id=? AND deleted_at IS NULL', [slot, now, mealId]);
  if (result.changes !== 1) throw new MealEditDeletedError();
}

export async function updateMealDate(rawDb: SqlDatabaseSource, mealId: string,
  input: Omit<MealDateEditInput, 'capturedAtUtc' | 'tzOffsetMin'>): Promise<void> {
  const db = createDatabaseScope(rawDb);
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
export async function setPhotoTaskDescription(rawDb: SqlDatabaseSource, jobId: string, description: string, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  if (description.trim().length > 1000) throw new Error('本次说明最多 1000 个字符');
  await db.transaction(async tx => {
    const job = await tx.getFirstAsync<{ result_json: string | null }>(`SELECT result_json FROM ai_jobs WHERE id=? AND state IN ('queued','retry_wait','failed_final') AND idempotency_key LIKE '${APPEND_PREFIX}%'`, [jobId]);
    if (!job) throw new Error('任务已变化，请刷新');
    await tx.runAsync('UPDATE ai_jobs SET result_json=?,updated_at=? WHERE id=?', [JSON.stringify({ ...jsonObject(job.result_json), task_description: description.trim() || null }), now, jobId]);
  });
}

/** Edit only the current active row. The original estimate remains the basis of every calculation. */
export async function setFoodIntake(rawDb: SqlDatabaseSource, mealId: string, foodId: string, ratio: IntakePortion, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  if (!INTAKE_PORTIONS.some(option => option.value === ratio)) throw new Error('无效的摄入比例');
  await db.transaction(async tx => {
    const updated = await tx.runAsync(`UPDATE food_items SET intake_ratio=?,updated_at=?
      WHERE id=? AND meal_id=? AND status='active' AND meal_revision=(
        SELECT revision FROM meals WHERE id=? AND deleted_at IS NULL
      )`, [ratio, now, foodId, mealId, mealId]);
    if (updated.changes) return;
    const manual = await tx.runAsync(`UPDATE meal_food_corrections SET intake_ratio=?
      WHERE id=? AND meal_id=? AND estimate_json IS NOT NULL AND display_name IS NOT NULL
        AND EXISTS (SELECT 1 FROM meals WHERE id=? AND deleted_at IS NULL AND status!='cancelled'
          AND (meal_food_corrections.food_id IS NULL OR revision=meal_food_corrections.linked_revision))`,
    [ratio, foodId, mealId, mealId]);
    if (!manual.changes) throw new Error('食物记录已更新，请刷新后再试');
  });
}

/** Update the current food snapshot and its linked corrections together. A null source groups foods without a photo. */
export async function setPhotoIntake(rawDb: SqlDatabaseSource, mealId: string, photoId: string | null, ratio: IntakePortion, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  if (!INTAKE_PORTIONS.some(option => option.value === ratio)) throw new Error('无效的摄入比例');
  await db.transaction(async tx => {
    const meal = await tx.getFirstAsync<{ revision: number }>(
      `SELECT revision FROM meals WHERE id=? AND deleted_at IS NULL AND status!='cancelled'`, [mealId]);
    if (!meal) throw new MealEditDeletedError();
    await assertMealCanChangePhotos(tx, mealId);
    const scope = [mealId, meal.revision, photoId];
    const foods = "meal_id=? AND meal_revision=? AND source_photo_id IS ? AND status='active'";
    const corrections = `meal_id=? AND (food_id IS NULL OR linked_revision=?)
      AND (SELECT f.source_photo_id FROM food_items f
        WHERE f.id=meal_food_corrections.food_id AND f.meal_id=meal_food_corrections.meal_id) IS ?
      AND estimate_json IS NOT NULL AND display_name IS NOT NULL`;
    const updatedFoods = await tx.runAsync(`UPDATE food_items SET intake_ratio=?,updated_at=?
      WHERE ${foods} AND intake_ratio!=?`, [ratio, now, ...scope, ratio]);
    const updatedCorrections = await tx.runAsync(`UPDATE meal_food_corrections SET intake_ratio=?
      WHERE ${corrections} AND intake_ratio!=?`, [ratio, ...scope, ratio]);
    if (updatedFoods.changes || updatedCorrections.changes) return;
    // Repeating the selected ratio is a no-op; an empty scope means the displayed snapshot is stale.
    if (!await tx.getFirstAsync(`SELECT id FROM food_items WHERE ${foods} LIMIT 1`, scope)
      && !await tx.getFirstAsync(`SELECT id FROM meal_food_corrections WHERE ${corrections} LIMIT 1`, scope)) {
      throw new Error('食物记录已更新，请刷新后再试');
    }
  });
}

function correctionOriginal(tx: SqlExecutor, mealId: string, foodId: string) {
  return tx.getFirstAsync<{ display_name: string; meal_revision: number; status: string; grams: number | null;
    kcal_est: number; kcal_low: number; kcal_high: number; protein_g: number; fat_g: number; carbs_g: number;
    source_ref: string; source_version: string }>(
    `SELECT f.*, CASE WHEN json_valid(j.result_json) AND f.candidate_index IS NOT NULL
       THEN json_extract(j.result_json, '$.food_items[' || f.candidate_index || '].estimated_portion_g') END AS grams
     FROM food_items f LEFT JOIN ai_jobs j ON j.id=f.source_job_id WHERE f.id=? AND f.meal_id=?`, [foodId, mealId]);
}

function originalNutrition(row: Awaited<ReturnType<typeof correctionOriginal>>, name: string | null): PortionEstimate | null {
  if (!row || name !== row.display_name) return null;
  return { grams: row.grams, source: row.source_ref, version: row.source_version,
    nutrients: { kcal: row.kcal_est, low: row.kcal_low, high: row.kcal_high,
      protein: row.protein_g, fat: row.fat_g, carbs: row.carbs_g } };
}

/** Keep the original AI snapshot. A different food requires its own nutrition evidence. */
export async function saveFoodCorrection(rawDb: SqlDatabaseSource, mealId: string, id: string, correction: FoodCorrection, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  const input = correction.name === null ? null : readManualFood(correction.name.trim(), correction.portion.trim());
  const name = input?.name ?? null;
  const portion = input?.portion ?? '';
  if ((name !== null && (!name || name.length > 80)) || portion.length > 60 || (!correction.foodId && !correction.existingId && !name)) {
    throw new Error('请填写有效的食物名称和份量');
  }
  await db.transaction(async tx => {
    const meal = await tx.getFirstAsync<{ revision: number }>(`SELECT revision FROM meals m
      WHERE m.id=? AND m.deleted_at IS NULL AND m.status!='cancelled'
       AND NOT EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id=m.id AND j.state IN ('queued','processing','retry_wait'))`, [mealId]);
    if (!meal) throw new Error('餐食正在识别或已变化，请刷新后再试');
    if (correction.existingId) {
      const current = await tx.getFirstAsync<{ display_name: string | null; portion_note: string; food_id: string | null }>(
        `SELECT display_name,portion_note,food_id FROM meal_food_corrections
         WHERE id=? AND meal_id=? AND (food_id IS NULL OR linked_revision=?)`,
        [correction.existingId, mealId, meal.revision]);
      if (!current?.display_name) throw new Error('食物记录已更新，请刷新后再试');
      if (name === null && current.food_id === null) {
        await tx.runAsync('DELETE FROM meal_food_corrections WHERE id=?', [correction.existingId]);
        return;
      }
      if (name === current.display_name && portion === current.portion_note) return;
      const row = current.food_id && name ? await correctionOriginal(tx, mealId, current.food_id) : null;
      const original = originalNutrition(row, name);
      const estimate = name && estimateManualFood(name, portion, original);
      await tx.runAsync(`UPDATE meal_food_corrections SET display_name=?,portion_note=?,estimate_json=?,intake_ratio=1 WHERE id=?`,
        [name, portion, estimate ? JSON.stringify(estimate) : null, correction.existingId]);
      return;
    }
    const row = correction.foodId ? await correctionOriginal(tx, mealId, correction.foodId) : null;
    if (correction.foodId) {
      if (!row || row.meal_revision !== meal.revision || row.status !== 'active') throw new Error('食物记录已更新，请刷新后再试');
      await tx.runAsync("UPDATE food_items SET status='deleted',updated_at=? WHERE id=?", [now, correction.foodId]);
    }
    const estimate = name && estimateManualFood(name, portion, originalNutrition(row, name));
    await tx.runAsync(`INSERT INTO meal_food_corrections
      (id,meal_id,food_id,display_name,portion_note,created_at,estimate_json,linked_revision) VALUES (?,?,?,?,?,?,?,?)`,
    [id, mealId, correction.foodId, name, portion, now, estimate ? JSON.stringify(estimate) : null,
      correction.foodId ? meal.revision : null]);
  });
}
