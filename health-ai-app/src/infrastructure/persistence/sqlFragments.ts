import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { REPLACE_PREFIX } from '../../domain/meals/replaceOperation.ts';
import { deletedPhotoNutrition } from './jobFilters.ts';
/**
 * 列表 / 详情 / 首页共用的取数片段。抽成函数只为消除三份手抄 SQL 的分叉；
 * 保持共用的结果选择规则；查询计划调整见下方说明。
 */

/**
 * 取「这一餐当前有效的结果快照」的 result_json。
 *
 * 修正（SQLite ≥3.51 起严格执行）：子查询的 ORDER BY 里不能出现最外层别名
 * （`m.id` / `m.revision`），否则报 `no such column: m.id`；WHERE 里则可以。
 * 因此判断「当前 revision 是否有有效食物」时改用 old.meal_id + 标量子查询取 revision，
 * 语义等价（WHERE 已限定 old.meal_id = 外层餐食 id），且在任意 SQLite 版本都能解析。
 *
 * 状态使用等价的 CASE 过滤，使它作为按餐食查找后的剩余条件：没有统计信息时，
 * 直接 state='completed' 可能优先走全库状态索引，而非已有的 meal_id 索引。
 * 不绑定索引名称；CASE 的真假与原 WHERE 条件一致，包括 NULL。
 */
export function activeResultJson(mealAlias: string): string {
  return `(SELECT CASE WHEN json_type(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.central_meal.dishes')='array'
                AND json_type(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.central_meal.ingredients') IS NULL
              THEN CASE WHEN EXISTS (SELECT 1 FROM food_items f JOIN meal_photos p ON p.id=f.source_photo_id AND p.meal_id=f.meal_id
                WHERE f.meal_id=old.meal_id AND f.meal_revision=${mealAlias}.revision AND f.status='active' AND f.candidate_index=0
                  AND f.source_job_id=old.id AND f.source_photo_id=old.photo_id AND p.status<>'deleted'
                  AND (p.remote_photo_json IS NULL OR old.model='cloud_sync'))
                THEN json_remove(old.result_json,'$.raw_response','$.central_meal.analysis')
                ELSE json_remove(old.result_json,'$.raw_response','$.central_meal') END
              WHEN json_type(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.raw_response')='text'
                THEN json_remove(old.result_json,'$.raw_response')
              ELSE old.result_json END
              FROM ai_jobs old WHERE old.meal_id=${mealAlias}.id AND CASE WHEN old.state='completed' THEN 1 ELSE 0 END AND old.result_json IS NOT NULL
              AND NOT ${deletedPhotoNutrition('old')}
              AND (old.idempotency_key NOT LIKE '${REPLACE_PREFIX}%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.replace_review.status')='accepted')
              AND (old.idempotency_key NOT LIKE '${APPEND_PREFIX}%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.append_review.status')='accepted')
              ORDER BY CASE WHEN EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=old.meal_id AND f.meal_revision=(SELECT rm.revision FROM meals rm WHERE rm.id=old.meal_id) AND f.status='active')
                AND CASE WHEN json_valid(old.result_json) THEN (json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.unreliable_image')=1 OR json_array_length(old.result_json,'$.food_items')=0) ELSE 1 END THEN 1 ELSE 0 END,old.updated_at DESC,old.id DESC LIMIT 1)`;
}

/** 当前 revision 的有效食物名称 + 热量，供记录行显示用。 */
export function snapshotFoodsJson(mealAlias: string): string {
  return `(SELECT json_group_array(json_object('id',f.id,'intake_ratio',f.intake_ratio,'display_name',f.display_name,'kcal',f.kcal_est * f.intake_ratio,
                'whole_dish', CASE WHEN f.candidate_index >= 0 AND json_valid(j.result_json)
                  THEN json_extract(j.result_json, '$.food_items[' || f.candidate_index || '].portion.scope') IS 'whole_dish' ELSE 0 END,
                'visible_count', CASE WHEN f.candidate_index >= 0 AND json_valid(j.result_json)
                  THEN json_extract(j.result_json, '$.food_items[' || f.candidate_index || '].portion.count') END,
                'estimated_portion_g', CASE WHEN f.candidate_index >= 0 AND json_valid(j.result_json)
                  THEN json_extract(j.result_json, '$.food_items[' || f.candidate_index || '].estimated_portion_g') * f.intake_ratio END))
              FROM food_items f LEFT JOIN ai_jobs j ON j.id=f.source_job_id
              WHERE f.meal_id=${mealAlias}.id AND f.meal_revision=${mealAlias}.revision AND f.status='active')`;
}

export function foodCorrectionsJson(mealAlias: string): string {
  return `(SELECT json_group_array(json_object('display_name',c.display_name,'portion_note',c.portion_note,'id',c.id,
      'estimate',json(c.estimate_json),'intake_ratio',c.intake_ratio))
    FROM meal_food_corrections c
    WHERE c.meal_id=${mealAlias}.id AND (c.food_id IS NULL OR c.linked_revision=${mealAlias}.revision))`;
}
