import { scaleNutrients, type StoredFoodCorrection } from '../../domain/meals/manualNutrition.ts';
import { unestimatedFoods } from '../../domain/recognition/foodRecognition.ts';
import { deletedPhotoNutrition, officialPhoto, retiredReplaceJob } from './jobFilters.ts';
import { activeResultJson, foodCorrectionsJson } from './sqlFragments.ts';
import { aggregateDashboard, addNutrients, validNutrients, zeroNutrients,
  type DashboardData, type DashboardMeal, type Nutrients, type NutritionTarget,
} from '../../domain/dashboard/dashboard.ts';
import { computeStatisticsDate } from '../../domain/time/statisticsDate.ts';
import { parseFoodRecognition, summarizeRecognition } from '../deepseek/foodRecognition.ts';
import { createDatabaseScope, type SqlDatabaseSource, type SqlExecutor } from './sqlDatabase.ts';

interface MealRow {
  id: string; captured_at_utc: number; local_tz_offset_min: number; meal_type: string | null;
  status: string; revision: number; photo_path: string | null; result_json: string | null;
  capture_source: string | null; job_state: string | null;
  food_corrections_json: string;
}
interface FoodRow {
  meal_id: string; meal_revision: number; display_name: string; status: string;
  intake_ratio: number;
  kcal_est: number; kcal_low: number; kcal_high: number; protein_g: number; fat_g: number; carbs_g: number;
  source_kind: string; source_ref: string; source_version: string;
}

const latestJobState = `(SELECT j.state FROM ai_jobs j WHERE j.meal_id=m.id AND j.state!='cancelled'
  AND NOT ${retiredReplaceJob('j')} AND NOT ${deletedPhotoNutrition('j')} ORDER BY j.created_at DESC,j.id LIMIT 1)`;

export function readDashboardJobStates(db: SqlDatabaseSource, date: string) {
  return createDatabaseScope(db).getAllAsync<{ id: string; status: string; jobState: string | null }>(
    `SELECT m.id, m.status, ${latestJobState} AS jobState FROM meals m
     WHERE m.deleted_at IS NULL AND m.status != 'cancelled' AND m.statistics_date=?`, [date]);
}

/** 读一个统计日的餐食（可只取其中一餐）；营养合计、目标由调用方决定是否计算。须在只读事务内调用。 */
async function readDashboardMeals(tx: SqlExecutor, date: string, mealId: string | null): Promise<DashboardMeal[]> {
  const idCondition = mealId === null ? '(? IS NULL OR m.id=?)' : 'm.id=?';
  const params = mealId === null ? [date, mealId, mealId] : [date, mealId];
  const rows = await tx.getAllAsync<MealRow>(
    `SELECT m.id, m.captured_at_utc, m.local_tz_offset_min, m.meal_type, m.status, m.revision,
      (SELECT relative_path FROM meal_photos p WHERE meal_id=m.id AND status='local_saved' AND ${officialPhoto('p')} ORDER BY created_at,id LIMIT 1) AS photo_path,
      ${activeResultJson('m')} AS result_json,
      ${foodCorrectionsJson('m')} AS food_corrections_json,
      (SELECT capture_source FROM meal_photos p WHERE meal_id=m.id AND status!='deleted' AND ${officialPhoto('p')} ORDER BY created_at,id LIMIT 1) AS capture_source,
      ${latestJobState} AS job_state
     FROM meals m WHERE deleted_at IS NULL AND status != 'cancelled' AND statistics_date=? AND ${idCondition}
     ORDER BY captured_at_utc DESC,id`, params);
  const foods = await tx.getAllAsync<FoodRow>(
    `SELECT f.* FROM food_items f JOIN meals m ON m.id=f.meal_id
     WHERE m.deleted_at IS NULL AND m.statistics_date=? AND ${idCondition} AND f.status != 'deleted' AND f.meal_revision=m.revision`, params);
  const grouped = new Map<string, FoodRow[]>();
  // 原地 push：原来的 [...arr, f] 每个元素都复制一次数组，k 个食物是 k²/2 次拷贝。
  for (const f of foods) {
    const bucket = grouped.get(f.meal_id);
    if (bucket) bucket.push(f);
    else grouped.set(f.meal_id, [f]);
  }
  return rows.map((m) => {
    const items = grouped.get(m.id) ?? [];
    let sum = zeroNutrients();
    let valid = 0;
    let incomplete = false;
    const names: string[] = [];
    for (const f of items) {
      const n: Nutrients = { kcal: f.kcal_est, low: f.kcal_low, high: f.kcal_high,
        protein: f.protein_g, fat: f.fat_g, carbs: f.carbs_g };
      if (f.status !== 'active' || f.meal_revision !== m.revision || !validNutrients(n)
        || !['database', 'recipe_template', 'ai_fallback'].includes(f.source_kind)
        || !f.source_ref.trim() || !f.source_version.trim()) { incomplete = true; continue; }
      valid++;
      sum = addNutrients(sum, scaleNutrients(n, f.intake_ratio));
      names.push(f.display_name);
    }
    const corrections: StoredFoodCorrection[] = JSON.parse(m.food_corrections_json);
    let manualNutrition = false;
    for (const correction of corrections) {
      if (!correction.display_name) continue;
      names.push(correction.display_name);
      const estimate = correction.estimate?.nutrients;
      if (!estimate || !validNutrients(estimate)) {
        incomplete = true;
        continue;
      }
      manualNutrition = true;
      valid++;
      sum = addNutrients(sum, scaleNutrients(estimate, correction.intake_ratio));
    }
    if (!names.length && !corrections.length && m.result_json) {
      try {
        const recognition = parseFoodRecognition(m.result_json);
        if (recognition.ok) names.push(...[...recognition.value.food_items, ...unestimatedFoods(recognition.value)].map((f) => f.display_name));
      } catch { /* Legacy/corrupt recognition is not a nutrition source. */ }
    }
    return { id: m.id, capturedAt: m.captured_at_utc, tzOffset: m.local_tz_offset_min,
      mealType: m.meal_type, status: m.status, photoPath: m.photo_path, names,
      nutrition: valid ? sum : null, manualNutrition, incomplete: incomplete || !valid,
      recognition: summarizeRecognition(m.result_json ? 'completed' : null, m.result_json),
      photoAvailable: m.photo_path !== null, captureSource: m.capture_source, jobState: m.job_state };
  });
}

export async function readDashboardTarget(tx: SqlExecutor, now: number): Promise<NutritionTarget | null> {
  const plan = await tx.getFirstAsync<{
    kcal_target: number; protein_g: number; fat_g: number; carbs_g: number; method_version: string;
  }>(`SELECT kcal_target,protein_g,fat_g,carbs_g,method_version FROM nutrition_plans
      WHERE confirmed_at IS NOT NULL AND confirmed_at<=? AND effective_at<=?
      AND EXISTS (SELECT 1 FROM health_profiles WHERE eligibility_status = 'eligible')
      AND (version IS NULL OR id=(SELECT id FROM nutrition_plans WHERE confirmed_at IS NOT NULL AND version IS NOT NULL
        ORDER BY confirmed_at DESC,version DESC,id DESC LIMIT 1))
      ORDER BY effective_at DESC,confirmed_at DESC,id DESC LIMIT 1`, [now, now]);
  return plan ? { kcal: plan.kcal_target, protein: plan.protein_g, fat: plan.fat_g,
    carbs: plan.carbs_g, methodVersion: plan.method_version } : null;
}

/**
 * Single serialized transaction gives a coherent snapshot; no 50-record UI limit.
 * W1-06：可选 forDate 读某一个统计日（R1 / R2），只是查询条件，不改表结构。
 */
export async function loadDashboard(rawDb: SqlDatabaseSource, now: number, tzOffset: number, forDate?: string): Promise<DashboardData> {
  const db = createDatabaseScope(rawDb);
  const date = forDate ?? computeStatisticsDate(now, tzOffset); // same default 04:00 cutoff as submitPhoto
  let meals: DashboardMeal[] = [];
  let target: NutritionTarget | null = null;
  // 只读快照：DEFERRED 事务拿一致性视图，不抢写锁，也不占用写事务的排队位。
  await db.readTransaction(async (tx) => {
    meals = await readDashboardMeals(tx, date, null);
    target = await readDashboardTarget(tx, now);
  });
  return aggregateDashboard(date, meals, target);
}

/**
 * 详情页只要这一餐：不读整天其余餐食与营养目标。单餐归一化与 aggregateDashboard 完全一致
 * （它对每餐独立处理），所以结果与从整天看板里取出的同一餐相同。
 */
export async function loadDashboardMeal(rawDb: SqlDatabaseSource, date: string, mealId: string): Promise<DashboardMeal | null> {
  const db = createDatabaseScope(rawDb);
  let meals: DashboardMeal[] = [];
  await db.readTransaction(async (tx) => { meals = await readDashboardMeals(tx, date, mealId); });
  return aggregateDashboard(date, meals, null).meals[0] ?? null;
}
