import { officialPhoto, retiredReplaceJob } from './replacePhotoRepository.ts';
import { aggregateDashboard, addNutrients, validNutrients, zeroNutrients,
  type DashboardData, type DashboardMeal, type Nutrients, type NutritionTarget,
} from '../../domain/dashboard/dashboard.ts';
import { computeStatisticsDate } from '../../domain/time/statisticsDate.ts';
import { parseFoodRecognition, summarizeRecognition } from '../deepseek/foodRecognition.ts';
import type { SqlDatabase } from './sqlDatabase.ts';

interface MealRow {
  id: string; captured_at_utc: number; local_tz_offset_min: number; meal_type: string | null;
  status: string; revision: number; photo_path: string | null; result_json: string | null;
  capture_source: string | null; job_state: string | null;
}
interface FoodRow {
  meal_id: string; meal_revision: number; display_name: string; status: string;
  kcal_est: number; kcal_low: number; kcal_high: number; protein_g: number; fat_g: number; carbs_g: number;
  source_kind: string; source_ref: string; source_version: string;
}

/**
 * Single serialized transaction gives a coherent snapshot; no 50-record UI limit.
 * W1-06：可选 forDate 读某一个统计日（R1 / R2），只是查询条件，不改表结构。
 */
export async function loadDashboard(db: SqlDatabase, now: number, tzOffset: number, forDate?: string): Promise<DashboardData> {
  const date = forDate ?? computeStatisticsDate(now, tzOffset); // same default 04:00 cutoff as submitPhoto
  let meals: DashboardMeal[] = [];
  let target: NutritionTarget | null = null;
  await db.transaction(async (tx) => {
    const rows = await tx.getAllAsync<MealRow>(
      `SELECT m.id, m.captured_at_utc, m.local_tz_offset_min, m.meal_type, m.status, m.revision,
        (SELECT relative_path FROM meal_photos p WHERE meal_id=m.id AND status='local_saved' AND ${officialPhoto('p')} ORDER BY created_at,id LIMIT 1) AS photo_path,
        (SELECT old.result_json FROM ai_jobs old WHERE old.meal_id=m.id AND old.state='completed' AND old.result_json IS NOT NULL
              AND (old.idempotency_key NOT LIKE 'replace_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.replace_review.status')='accepted')
              AND (old.idempotency_key NOT LIKE 'append_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.append_review.status')='accepted')
              ORDER BY CASE WHEN EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=m.id AND f.meal_revision=m.revision AND f.status='active')
                AND CASE WHEN json_valid(old.result_json) THEN (json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.unreliable_image')=1 OR json_array_length(old.result_json,'$.food_items')=0) ELSE 1 END THEN 1 ELSE 0 END,old.updated_at DESC,old.id DESC LIMIT 1) AS result_json,
        (SELECT capture_source FROM meal_photos p WHERE meal_id=m.id AND status!='deleted' AND ${officialPhoto('p')} ORDER BY created_at,id LIMIT 1) AS capture_source,
        (SELECT j.state FROM ai_jobs j WHERE j.meal_id=m.id AND j.state!='cancelled' AND NOT ${retiredReplaceJob('j')} ORDER BY j.created_at DESC,j.id LIMIT 1) AS job_state
       FROM meals m WHERE deleted_at IS NULL AND status != 'cancelled' AND statistics_date=?
       ORDER BY captured_at_utc DESC,id`, [date]);
    const foods = await tx.getAllAsync<FoodRow>(
      `SELECT f.* FROM food_items f JOIN meals m ON m.id=f.meal_id
       WHERE m.deleted_at IS NULL AND m.statistics_date=? AND f.status != 'deleted'`, [date]);
    const grouped = new Map<string, FoodRow[]>();
    for (const f of foods) grouped.set(f.meal_id, [...(grouped.get(f.meal_id) ?? []), f]);
    meals = rows.map((m) => {
      const items = grouped.get(m.id) ?? [];
      let sum = zeroNutrients();
      let valid = 0;
      let incomplete = !items.length;
      const names: string[] = [];
      for (const f of items) {
        const n: Nutrients = { kcal: f.kcal_est, low: f.kcal_low, high: f.kcal_high,
          protein: f.protein_g, fat: f.fat_g, carbs: f.carbs_g };
        if (f.status !== 'active' || f.meal_revision !== m.revision || !validNutrients(n)
          || !['database', 'recipe_template', 'ai_fallback'].includes(f.source_kind)
          || !f.source_ref.trim() || !f.source_version.trim()) { incomplete = true; continue; }
        valid++;
        sum = addNutrients(sum, n);
        names.push(f.display_name);
      }
      if (!names.length && m.result_json) {
        try {
          const recognition = parseFoodRecognition(m.result_json);
          if (recognition.ok) names.push(...recognition.value.food_items.map((f) => f.display_name));
        } catch { /* Legacy/corrupt recognition is not a nutrition source. */ }
      }
      return { id: m.id, capturedAt: m.captured_at_utc, tzOffset: m.local_tz_offset_min,
        mealType: m.meal_type, status: m.status, photoPath: m.photo_path, names,
        nutrition: valid ? sum : null, incomplete,
        recognition: summarizeRecognition(m.result_json ? 'completed' : null, m.result_json),
        photoAvailable: m.photo_path !== null, captureSource: m.capture_source, jobState: m.job_state };
    });
    const plan = await tx.getFirstAsync<{
      kcal_target: number; protein_g: number; fat_g: number; carbs_g: number; method_version: string;
    }>(`SELECT * FROM nutrition_plans WHERE confirmed_at IS NOT NULL AND confirmed_at<=? AND effective_at<=?
        AND EXISTS (SELECT 1 FROM health_profiles WHERE eligibility_status = 'eligible')
        AND (version IS NULL OR version=(SELECT MAX(version) FROM nutrition_plans WHERE confirmed_at IS NOT NULL))
        ORDER BY effective_at DESC, confirmed_at DESC, id DESC LIMIT 1`, [now, now]);
    if (plan) target = { kcal: plan.kcal_target, protein: plan.protein_g, fat: plan.fat_g,
      carbs: plan.carbs_g, methodVersion: plan.method_version };
  });
  return aggregateDashboard(date, meals, target);
}
