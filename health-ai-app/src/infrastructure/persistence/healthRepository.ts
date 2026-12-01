import { assertEditingAvailable } from '../maintenanceLock.ts';
import { emptyProfileDetails, pickProfileDetails, validateProfileDetails, BODY_METRIC_VERSION, type ProfileDetails } from '../../domain/health/profileDetails.ts';
import { assessHealth, emptyHealthInput, LEGACY_METHOD_VERSION_V1, METHOD_VERSION, reviewStatus, type HealthInput, type LegacyPlanEstimateV1, type StoredPlanEstimate } from '../../domain/health/nutritionPlan.ts';
import { createDatabaseScope, type SqlDatabaseSource, type SqlExecutor } from './sqlDatabase.ts';

export interface HealthProfile { details?: ProfileDetails; revision: number; input: HealthInput; eligibility: string; updatedAt: number }
export interface StoredPlan {
  id: string; confirmed_at: number | null; effective_at: number; created_at: number | null;
  kcal_target: number; protein_g: number; fat_g: number; carbs_g: number; method_version: string;
  profile_revision: number | null; input_json: string | null; calculation_json: string | null;
  version: number | null; previous_plan_id: string | null; confirmation_kind: 'new' | 'keep' | null;
}
export interface PlanningState {
  profile: HealthProfile | null; current: StoredPlan | null; draft: StoredPlan | null;
  history: StoredPlan[]; onboardingSeen: boolean;
  review: ReturnType<typeof reviewStatus> | null;
}
export class PlanningError extends Error {
  readonly code: 'invalid' | 'incomplete' | 'unsupported' | 'stale' | 'clock' | 'missing' | 'corrupt';
  constructor(code: PlanningError['code']) { super(code); this.code = code; }
}
const safeTime = (now: number) => { if (!Number.isSafeInteger(now) || now < 0) throw new PlanningError('clock'); };

async function readProfile(tx: SqlExecutor): Promise<HealthProfile | null> {
  const row = await tx.getFirstAsync<{ revision: number; input_json: string; eligibility_status: string; updated_at: number }>("SELECT * FROM health_profiles WHERE id='local'");
  if (!row) return null;
  let input: HealthInput;
  try { input = JSON.parse(row.input_json) as HealthInput; if (assessHealth(input).kind === 'invalid') throw new Error(); }
  catch { throw new PlanningError('corrupt'); }
  let details = emptyProfileDetails();
  const extra = await tx.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='health_profile_details_v1'");
  if (extra) {
    try {
      const saved = JSON.parse(extra.value);
      const picked = pickProfileDetails(saved?.details);
      if (saved.profileRevision === row.revision && picked && validateProfileDetails(picked)) details = picked;
    } catch { /* Invalid supplemental metadata is not used to fabricate a body metric. */ }
  }
  return { revision: row.revision, input, eligibility: row.eligibility_status, updatedAt: row.updated_at, details };
}
async function latestPlan(tx: SqlExecutor): Promise<StoredPlan | null> {
  return tx.getFirstAsync<StoredPlan>(`SELECT * FROM nutrition_plans WHERE confirmed_at IS NOT NULL
    ORDER BY version IS NOT NULL DESC,confirmed_at DESC,version DESC,id DESC LIMIT 1`);
}

export async function readCurrentPlanning(tx: SqlExecutor) {
  const profile = await readProfile(tx);
  const current = await latestPlan(tx);
  return { profile, current };
}

export async function loadPlanningState(
  rawDb: SqlDatabaseSource,
  now: number,
  options: { includePlanDetails?: boolean } = {},
): Promise<PlanningState> {
  const db = createDatabaseScope(rawDb);
  safeTime(now);
  let result!: PlanningState;
  // 纯查询：用只读事务，避免 30 秒心跳每次刷新都去拿写锁。
  await db.readTransaction(async (tx) => {
    const { profile, current } = await readCurrentPlanning(tx);
    const seen = await tx.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='health_onboarding_seen'");
    // 首页快照只需要档案/当前计划/引导标记；草稿与 20 条历史只在测试或未来历史页按需读取。
    const draft = options.includePlanDetails && profile ? await tx.getFirstAsync<StoredPlan>(
      'SELECT * FROM nutrition_plans WHERE confirmed_at IS NULL AND profile_revision=? ORDER BY created_at DESC,id DESC LIMIT 1', [profile.revision]) : null;
    const history = options.includePlanDetails
      ? await tx.getAllAsync<StoredPlan>(`SELECT * FROM nutrition_plans WHERE confirmed_at IS NOT NULL
        ORDER BY version IS NOT NULL DESC,confirmed_at DESC,version DESC,id DESC LIMIT 20`)
      : [];
    result = { profile, current, draft, history, onboardingSeen: seen?.value === '1',
      review: current?.confirmed_at !== null && current?.confirmed_at !== undefined ? reviewStatus(current.confirmed_at, now) : null };
  });
  return result;
}

export async function skipHealthOnboarding(db: SqlDatabaseSource): Promise<void> {
  assertEditingAvailable();
  await createDatabaseScope(db).runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1') ON CONFLICT(key) DO UPDATE SET value='1'");
}

/** Invalid values are rejected; missing values can be saved as an explicit incomplete profile. */
export async function saveHealthProfile(rawDb: SqlDatabaseSource, input: HealthInput, expectedRevision: number | null, now: number, details?: ProfileDetails): Promise<HealthProfile> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  safeTime(now);
  // Store only the declared fields, never arbitrary caller payloads.
  const clean = Object.fromEntries(Object.keys(emptyHealthInput()).map((k) => [k, input[k as keyof HealthInput]])) as unknown as HealthInput;
  const extra: ProfileDetails | undefined = details ? { exerciseFrequency: details.exerciseFrequency } : undefined;
  const assessment = assessHealth(clean);
  if (assessment.kind === 'invalid' || (extra && !validateProfileDetails(extra))) throw new PlanningError('invalid');
  let saved!: HealthProfile;
  await db.transaction(async (tx) => {
    const old = await readProfile(tx);
    if ((old?.revision ?? null) !== expectedRevision) throw new PlanningError('stale');
    if (old && now < old.updatedAt) throw new PlanningError('clock');
    const json = JSON.stringify(clean);
    if (old && JSON.stringify(old.input) === json && (!extra || JSON.stringify(old.details) === JSON.stringify(extra))) { saved = old; return; }
    const revision = (old?.revision ?? 0) + 1;
    await tx.runAsync(`INSERT INTO health_profiles(id,revision,input_json,eligibility_status,updated_at) VALUES('local',?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,input_json=excluded.input_json,eligibility_status=excluded.eligibility_status,updated_at=excluded.updated_at`,
    [revision, json, assessment.kind, now]);
    await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1') ON CONFLICT(key) DO UPDATE SET value='1'");
    const nextDetails = extra ?? old?.details ?? emptyProfileDetails();
    if (!validateProfileDetails(nextDetails)) throw new PlanningError('invalid');
    await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('health_profile_details_v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [JSON.stringify({ profileRevision: revision, details: nextDetails, bodyMetricVersion: BODY_METRIC_VERSION })]);
    if (clean.weightKg !== null && clean.weightKg !== old?.input.weightKg) await tx.runAsync(`INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at)
      VALUES(?,?,?,'profile',?,?) ON CONFLICT(id) DO UPDATE SET measured_at=excluded.measured_at,weight_kg=excluded.weight_kg,updated_at=excluded.updated_at,deleted_at=NULL`,
    [`profile-${revision}`, now, clean.weightKg, now, now]);
    saved = { revision, input: clean, eligibility: assessment.kind, updatedAt: now, details: nextDetails };
  });
  return saved;
}

/**
 * Validate a stored plan by its own method version.
 * v1 (historical): only the kcal/macro columns are checked against the stored snapshot; the snapshot is returned
 * as-is, never recalculated with the current method and never rewritten. v2: full recalculation must match exactly.
 */
export function estimateFromPlan(plan: StoredPlan): StoredPlanEstimate {
  try {
    if (!plan.input_json || !plan.calculation_json) throw new Error();
    let e: StoredPlanEstimate;
    if (plan.method_version === LEGACY_METHOD_VERSION_V1) {
      const snapshot = JSON.parse(plan.calculation_json) as LegacyPlanEstimateV1 | null;
      if (!snapshot || typeof snapshot !== 'object' || snapshot.methodVersion !== LEGACY_METHOD_VERSION_V1) throw new Error();
      e = snapshot;
    } else if (plan.method_version === METHOD_VERSION) {
      const assessment = assessHealth(JSON.parse(plan.input_json) as HealthInput);
      if (assessment.kind !== 'eligible' || JSON.stringify(assessment.estimate) !== plan.calculation_json) throw new Error();
      e = assessment.estimate;
    } else throw new Error();
    if (e.kcal !== plan.kcal_target || e.protein !== plan.protein_g || e.fat !== plan.fat_g || e.carbs !== plan.carbs_g) throw new Error();
    return e;
  } catch { throw new PlanningError('corrupt'); }
}

/** Preview is persisted but never effective. Repeated preview with the same id is idempotent. */
export async function prepareNutritionPlan(rawDb: SqlDatabaseSource, id: string, revision: number, now: number, kind: 'new' | 'keep' = 'new'): Promise<StoredPlan> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  safeTime(now);
  let result!: StoredPlan;
  await db.transaction(async (tx) => {
    const existing = await tx.getFirstAsync<StoredPlan>('SELECT * FROM nutrition_plans WHERE id=?', [id]);
    if (existing) { result = existing; return; }
    const profile = await readProfile(tx);
    if (!profile || profile.revision !== revision) throw new PlanningError('stale');
    if (now < profile.updatedAt) throw new PlanningError('clock');
    const assessment = assessHealth(profile.input);
    if (assessment.kind !== 'eligible') throw new PlanningError(assessment.kind);
    const previous = await latestPlan(tx);
    if (previous && now < previous.confirmed_at!) throw new PlanningError('clock');
    if (kind === 'keep' && (!previous || previous.profile_revision !== revision || !reviewStatus(previous.confirmed_at!, now).due)) throw new PlanningError('stale');
    const e = kind === 'keep' ? estimateFromPlan(previous!) : assessment.estimate;
    await tx.runAsync(`INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version,
      profile_revision,input_json,calculation_json,version,previous_plan_id,created_at,confirmation_kind)
      VALUES(?,?,NULL,?,?,?,?,?,?,?,?,NULL,?,?,?)`,
    [id, now, e.kcal, e.protein, e.fat, e.carbs, e.methodVersion, revision, JSON.stringify(e.input), JSON.stringify(e), previous?.id ?? null, now, kind]);
    result = (await tx.getFirstAsync<StoredPlan>('SELECT * FROM nutrition_plans WHERE id=?', [id]))!;
  });
  return result;
}

/** Revalidate inside the same transaction; stale profile/plan cannot be confirmed. */
export async function confirmNutritionPlan(rawDb: SqlDatabaseSource, id: string, now: number): Promise<StoredPlan> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  safeTime(now);
  let result!: StoredPlan;
  await db.transaction(async (tx) => {
    const draft = await tx.getFirstAsync<StoredPlan>('SELECT * FROM nutrition_plans WHERE id=?', [id]);
    if (!draft) throw new PlanningError('missing');
    if (draft.confirmed_at !== null) { result = draft; return; }
    const profile = await readProfile(tx);
    if (!profile || profile.revision !== draft.profile_revision || profile.eligibility !== 'eligible') throw new PlanningError('stale');
    if (JSON.stringify(profile.input) !== draft.input_json) throw new PlanningError('stale');
    estimateFromPlan(draft);
    const previous = await latestPlan(tx);
    if ((previous?.id ?? null) !== draft.previous_plan_id) throw new PlanningError('stale');
    if (now < profile.updatedAt || now < (draft.created_at ?? now) || (previous && now < previous.confirmed_at!)) throw new PlanningError('clock');
    const version = (await tx.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(version),0)+1 n FROM nutrition_plans'))!.n;
    await tx.runAsync('UPDATE nutrition_plans SET confirmed_at=?,effective_at=?,version=? WHERE id=? AND confirmed_at IS NULL', [now, now, version, id]);
    result = { ...draft, confirmed_at: now, effective_at: now, version };
  });
  return result;
}

/**
 * 只读：日期下限的来源时间（UTC 毫秒）。计划表三列各自取 MIN（列级最小，可能来自不同的计划行；SQLite MIN 忽略 NULL），
 * 加上健康档案 updated_at。调用方 selectableMinDate 只取这些时间里最早的一个，所以列级取最小与逐行取最小结果相同。
 * 若以后要按「同一份计划」的时间做判断，需要改成逐行查询。没有数据时返回空数组。不写库、不依赖 schema 变更。
 */
export async function loadDateFloorSources(db: SqlDatabaseSource): Promise<number[]> {
  const row = await createDatabaseScope(db).getFirstAsync<{
    created_at: number | null; confirmed_at: number | null; effective_at: number | null; updated_at: number | null;
  }>(`SELECT MIN(created_at) AS created_at, MIN(confirmed_at) AS confirmed_at, MIN(effective_at) AS effective_at,
            (SELECT MIN(updated_at) FROM health_profiles) AS updated_at FROM nutrition_plans`);
  return [row?.created_at, row?.confirmed_at, row?.effective_at, row?.updated_at]
    .filter((ts): ts is number => typeof ts === 'number' && Number.isFinite(ts));
}
