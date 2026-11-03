import { parseFoodRecognition } from '../../infrastructure/deepseek/foodRecognition.ts';

export type UnknownAttributionPolicy = 'manual_select' | 'photo_only' | 'block';
export const UNKNOWN_ATTRIBUTION_POLICY: UnknownAttributionPolicy = 'manual_select';
export const UNKNOWN_ATTRIBUTION_COPY = '无法确定部分食物来自哪张照片，请勾选要移除的旧食物。未勾选的会保留，其他照片不会重新识别。';
export type FoodOrigin = { sourcePhotoId: string | null; sourceJobId: string | null; candidateIndex: number | null; attribution: 'direct' | 'user_confirmed' | 'unknown' };
export type OriginSnapshot = { version: 1; baseRevision: number; appliedRevision: number; origins: Record<string, FoodOrigin> };
export type AttributionFood = { id: string; meal_revision: number; display_name: string; kcal_est: number; protein_g: number; fat_g: number; carbs_g: number };
export type AttributionJob = { id: string; photo_id: string; idempotency_key: string; result_json: string | null; state: string };
export function jsonObject(json: string | null): Record<string, any> { // JSON extensions must survive parsing recognition fields.
  try { const value = JSON.parse(json ?? '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; }
}
const unknown = (): FoodOrigin => ({ sourcePhotoId: null, sourceJobId: null, candidateIndex: null, attribution: 'unknown' });
function validOrigin(o: FoodOrigin): boolean {
  return !!o && ['direct', 'user_confirmed', 'unknown'].includes(o.attribution)
    && (o.sourcePhotoId === null || typeof o.sourcePhotoId === 'string')
    && (o.sourceJobId === null || typeof o.sourceJobId === 'string')
    && (o.candidateIndex === null || (Number.isInteger(o.candidateIndex) && o.candidateIndex >= 0))
    && (o.attribution === 'unknown' || (!!o.sourcePhotoId && !!o.sourceJobId && o.candidateIndex !== null));
}
/** IDs identify candidates; names/macros only validate them, never discover a match. */
export function resolveFoodOrigins(foods: AttributionFood[], jobs: AttributionJob[], allFoods: AttributionFood[], photoIds: string[]): Record<string, FoodOrigin> {
  const byId = new Map(allFoods.map(f => [f.id, f]));
  const same = (a: AttributionFood, b: AttributionFood) => ['display_name', 'kcal_est', 'protein_g', 'fat_g', 'carbs_g'].every(k => a[k as keyof AttributionFood] === b[k as keyof AttributionFood]);
  const resolve = (food: AttributionFood, seen: Set<string>): FoodOrigin => {
    if (seen.has(food.id)) return unknown();
    seen.add(food.id);
    for (const j of jobs) {
      const result = jsonObject(j.result_json);
      for (const review of [result.nutrition_review, result.append_review, result.replace_review]) {
        const s = review?.attributionSnapshot as OriginSnapshot | undefined;
        if (s?.version === 1 && s.appliedRevision === food.meal_revision && s.baseRevision === s.appliedRevision - 1 && Object.hasOwn(s.origins ?? {}, food.id)) {
          return validOrigin(s.origins[food.id]!) ? s.origins[food.id]! : unknown();
        }
      }
    }
    for (const j of jobs) {
      if (j.state !== 'completed') continue;
      const result = jsonObject(j.result_json);
      const copyPrefix = `${j.id}:copy:`;
      if (food.id.startsWith(copyPrefix)) {
        const review = result.append_review ?? result.replace_review;
        const old = byId.get(food.id.slice(copyPrefix.length));
        if (review?.status !== 'accepted' || !old || review.baseRevision !== old.meal_revision || food.meal_revision !== old.meal_revision + 1 || !same(food, old)) return unknown();
        return resolve(old, seen);
      }
      const prefix = `${j.id}:`;
      if (!food.id.startsWith(prefix)) continue;
      const suffix = food.id.slice(prefix.length);
      if (!/^(0|[1-9]\d*)$/.test(suffix)) continue;
      const index = Number(suffix);
      const parsed = parseFoodRecognition(j.result_json ?? '');
      const candidate = parsed.ok ? parsed.value.food_items[index] : undefined;
      if (!candidate || candidate.display_name !== food.display_name || candidate.kcal !== food.kcal_est || candidate.protein_g !== food.protein_g || candidate.fat_g !== food.fat_g || candidate.carbs_g !== food.carbs_g) return unknown();
      const review = result.append_review ?? result.replace_review;
      if (j.idempotency_key.startsWith('append_photo:v1:') && (review?.status !== 'accepted' || !review.selectedIndices?.includes(index))) return unknown();
      if (j.idempotency_key.startsWith('replace_photo:v1:') && (review?.status !== 'accepted' || (review.selectedIndices && !review.selectedIndices.includes(index)))) return unknown();
      if ((j.idempotency_key.startsWith('append_photo:v1:') || j.idempotency_key.startsWith('replace_photo:v1:')) && review?.baseRevision !== food.meal_revision - 1) return unknown();
      const correction = j.idempotency_key.startsWith('recognize_photo:') && j.idempotency_key.endsWith(`:${j.id}`) && !review;
      return { sourcePhotoId: correction && photoIds.length !== 1 ? null : j.photo_id, sourceJobId: j.id, candidateIndex: index, attribution: correction && photoIds.length !== 1 ? 'unknown' : 'direct' };
    }
    return unknown();
  };
  return Object.fromEntries(foods.map(f => [f.id, resolve(f, new Set())]));
}
export function attributionPolicy(origins: Record<string, FoodOrigin>, target: string, policy: UnknownAttributionPolicy = UNKNOWN_ATTRIBUTION_POLICY) {
  const hasUnknown = Object.values(origins).some(o => o.attribution === 'unknown');
  return { hasUnknown, blocked: hasUnknown && policy === 'block', photoOnly: hasUnknown && policy === 'photo_only',
    defaultRemovedIds: hasUnknown && policy === 'photo_only' ? [] : Object.entries(origins).filter(([, o]) => o.attribution !== 'unknown' && o.sourcePhotoId === target).map(([id]) => id) };
}

export function validateAttributionSelection(policy: ReturnType<typeof attributionPolicy>, selection: { selectedIndices: number[]; removedFoodIds: string[]; confirmPhotoOnly?: boolean }): string[] {
  if (policy.blocked) throw new Error('食物归属不明，暂不能替换，请保留原结果');
  if (!selection.selectedIndices.length && !selection.confirmPhotoOnly) throw new Error('请明确确认仅换照片、保留食物；食物和营养估算未更新');
  const removed = selection.selectedIndices.length ? selection.removedFoodIds : [];
  if (policy.photoOnly && (selection.selectedIndices.length || removed.length || !selection.confirmPhotoOnly)) throw new Error('归属不明，仅允许替换照片、保留食物');
  return removed;
}
