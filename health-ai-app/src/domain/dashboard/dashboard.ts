/** PRD §3.1: only valid, current snapshots count; unknown is never zero. */
export interface Nutrients {
  kcal: number;
  low: number;
  high: number;
  protein: number;
  fat: number;
  carbs: number;
}

export interface NutritionTarget {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  methodVersion: string;
}

export interface DashboardMeal {
  id: string;
  capturedAt: number;
  tzOffset: number;
  mealType: string | null;
  status: string;
  names: string[];
  photoPath: string | null;
  nutrition: Nutrients | null;
  incomplete: boolean;
  manualNutrition?: boolean;
  /** W1-01（F-01）：已完成任务的识别结果是否可靠；只读展示，不参与营养计算 */
  recognition?: { quality: 'none' | 'reliable' | 'unreliable' | 'invalid'; candidateCount: number; unestimatedCount?: number };
  /** 照片文件是否仍可用（meal_photos.status = local_saved） */
  photoAvailable?: boolean;
  /** 'camera' | 'library'：v4 之前只能据此写时间来源标签 */
  captureSource?: string | null;
  /** 任务状态（ai_jobs.state），删除确认框用来判断请求是否已发出 */
  jobState?: string | null;
}

export interface DashboardData {
  statisticsDate: string;
  meals: DashboardMeal[];
  total: Nutrients | null;
  target: NutritionTarget | null;
  remaining: number | null;
  incompleteCount: number;
}

export const zeroNutrients = (): Nutrients => ({ kcal: 0, low: 0, high: 0, protein: 0, fat: 0, carbs: 0 });

export function validNutrients(n: Nutrients): boolean {
  return Object.values(n).every((v) => Number.isFinite(v) && v >= 0 && v <= 1_000_000)
    && n.low <= n.kcal && n.kcal <= n.high;
}

export function addNutrients(a: Nutrients, b: Nutrients): Nutrients {
  return { kcal: a.kcal + b.kcal, low: a.low + b.low, high: a.high + b.high,
    protein: a.protein + b.protein, fat: a.fat + b.fat, carbs: a.carbs + b.carbs };
}

export function normalizeNutritionTarget(target: NutritionTarget | null): NutritionTarget | null {
  return target && [target.kcal, target.protein, target.fat, target.carbs]
    .every((v) => Number.isFinite(v) && v > 0 && v <= 1_000_000) && target.methodVersion.trim() ? target : null;
}

export function aggregateDashboard(
  statisticsDate: string, meals: DashboardMeal[], target: NutritionTarget | null,
): DashboardData {
  const validTarget = normalizeNutritionTarget(target);
  const normalized = meals.map((m) => {
    const nutrition = (m.status === 'completed' || m.manualNutrition) && m.nutrition && validNutrients(m.nutrition) ? m.nutrition : null;
    return { ...m, nutrition, incomplete: m.incomplete || nutrition === null };
  });
  const counted = normalized.filter((m) => m.nutrition !== null);
  const total = counted.length || !meals.length
    ? counted.reduce((sum, m) => addNutrients(sum, m.nutrition!), zeroNutrients()) : null;
  const incompleteCount = normalized.filter((m) => m.incomplete).length;
  return { statisticsDate, meals: normalized, total, target: validTarget, incompleteCount,
    remaining: validTarget && total && !incompleteCount ? validTarget.kcal - total.kcal : null };
}

export function progress(value: number | null, target: number | undefined): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 && target && Number.isFinite(target) && target > 0
    ? Math.min(1, value / target) : null;
}
