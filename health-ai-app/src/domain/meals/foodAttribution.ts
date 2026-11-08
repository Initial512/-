export type FoodOrigin = { sourcePhotoId: string; sourceJobId: string; candidateIndex: number };
export type AttributionFood = { id: string; meal_revision: number; display_name: string; kcal_est: number; intake_ratio?: number; protein_g: number; fat_g: number; carbs_g: number; source_photo_id: string | null; source_job_id: string | null; candidate_index: number | null };
export function jsonObject(json: string | null): Record<string, unknown> { // JSON extensions must survive parsing recognition fields.
  try { const value = JSON.parse(json ?? '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; }
}
/** 读取 JSON 里的嵌套对象字段；不是对象时返回空对象，调用处不必再用 any。 */
export function objectField(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function attributionPolicy(origins: Record<string, FoodOrigin>, target: string) {
  return { defaultRemovedIds: Object.entries(origins).filter(([, o]) => o.sourcePhotoId === target).map(([id]) => id) };
}
export function validateAttributionSelection(selection: { selectedIndices: number[]; removedFoodIds: string[]; confirmPhotoOnly?: boolean }): string[] {
  if (!selection.selectedIndices.length && !selection.confirmPhotoOnly) throw new Error('请明确确认仅换照片、保留食物；食物和营养估算未更新');
  return selection.selectedIndices.length ? selection.removedFoodIds : [];
}
