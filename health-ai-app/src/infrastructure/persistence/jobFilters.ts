import { REPLACE_PREFIX } from '../../domain/meals/replaceOperation.ts';

/**
 * 任务可见性片段：纯字符串构造，只依赖 domain 常量，供仓储与状态同步共用。
 * 放在独立模块是为了避免 replacePhotoRepository ↔ mealRepository 的循环依赖。
 *
 * 这里是这两个片段的**唯一来源**：dashboardRepository / appendPhotoRepository /
 * appendMealPhoto / replacePhotoRepository 都直接从这里引用，不要再经由其它仓储中转导出。
 */

/**
 * 键前缀 replace_photo:v1: 现在只由「局部纠正」(replace_review.mode='correction') 写入。
 * 已移除的「换这张」功能在旧数据里留下了非 correction 的替换任务：未采纳的这类任务不再领取、授权、发送、
 * 计入队列，也不参与餐食状态和最新任务判断；它们的候选照片仍不算正式照片。数据原样保留（不改表、不迁移），
 * 删除这一餐时随餐一起清理。已采纳的旧替换任务是正式历史，不受影响。
 */
export function retiredReplaceJob(alias: string): string {
  return `(${alias}.idempotency_key LIKE '${REPLACE_PREFIX}%'
    AND COALESCE(json_extract(CASE WHEN json_valid(${alias}.result_json) THEN ${alias}.result_json ELSE '{}' END,'$.replace_review.mode'),'replace')!='correction'
    AND COALESCE(json_extract(CASE WHEN json_valid(${alias}.result_json) THEN ${alias}.result_json ELSE '{}' END,'$.replace_review.status'),'pending')!='accepted')`;
}

/** 旧替换任务的候选照片保持 local_saved（文件不被孤儿清理删除），但永远不进入正式照片查询。 */
export function officialPhoto(alias: string): string {
  return `(${alias}.official=1 OR (${alias}.official IS NULL AND NOT EXISTS (
    SELECT 1 FROM ai_jobs replacement WHERE replacement.photo_id=${alias}.id AND ${retiredReplaceJob('replacement')})))`;
}

/** Jobs for a photo removed together with its nutrition are historical. */
export function deletedPhotoNutrition(jobAlias: string): string {
  return `EXISTS (SELECT 1 FROM meal_photos p
    WHERE p.id=${jobAlias}.photo_id AND p.meal_id=${jobAlias}.meal_id AND p.nutrition_deleted=1)`;
}
