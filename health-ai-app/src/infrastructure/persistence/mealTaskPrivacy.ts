import type { SqlExecutor } from './sqlDatabase.ts';

// SQLite JSON can contain duplicate keys, so remove every top-level occurrence.
const CLEAN_RESULT = `CASE
  WHEN result_json IS NULL THEN NULL
  WHEN NOT json_valid(result_json) THEN NULL
  WHEN json_type(result_json) != 'object' THEN NULL
  ELSE (WITH RECURSIVE cleaned(value) AS (
    SELECT result_json
    UNION ALL
    SELECT json_remove(value, '$.task_description', '$.raw_response') FROM cleaned
    WHERE json_type(value, '$.task_description') IS NOT NULL OR json_type(value, '$.raw_response') IS NOT NULL
  ) SELECT value FROM cleaned
    WHERE json_type(value, '$.task_description') IS NULL AND json_type(value, '$.raw_response') IS NULL LIMIT 1)
END`;

const NEEDS_CLEANUP = `(raw_content_excerpt IS NOT NULL OR CASE
  WHEN result_json IS NULL THEN 0
  WHEN NOT json_valid(result_json) THEN 1
  WHEN json_type(result_json) != 'object' THEN 1
  ELSE json_type(result_json, '$.task_description') IS NOT NULL OR json_type(result_json, '$.raw_response') IS NOT NULL
END)`;

/** Called within the caller's write transaction for one meal or historical tombstones. */
export async function clearMealTaskText(tx: SqlExecutor, mealId?: string): Promise<void> {
  const meals = mealId === undefined
    ? 'SELECT id FROM meals WHERE deleted_at IS NOT NULL'
    : 'SELECT id FROM meals WHERE id = ? AND deleted_at IS NOT NULL';
  await tx.runAsync(
    `UPDATE ai_jobs SET result_json = ${CLEAN_RESULT}, raw_content_excerpt = NULL
     WHERE meal_id IN (${meals}) AND ${NEEDS_CLEANUP}`,
    mealId === undefined ? [] : [mealId],
  );
}
