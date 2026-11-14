/** Frozen pre-4B oracle. Keep independent of production changes to snapshot selection. */
import { activeResultJson } from '../../src/infrastructure/persistence/sqlFragments.ts';
import type { SqlDatabase, SqlExecutor } from '../../src/infrastructure/persistence/sqlDatabase.ts';

export function originalActiveResultJson(mealAlias: string): string {
  return `(SELECT old.result_json FROM ai_jobs old WHERE old.meal_id=${mealAlias}.id AND old.state='completed' AND old.result_json IS NOT NULL
              AND (old.idempotency_key NOT LIKE 'replace_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.replace_review.status')='accepted')
              AND (old.idempotency_key NOT LIKE 'append_photo:v1:%' OR json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.append_review.status')='accepted')
              ORDER BY CASE WHEN EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=old.meal_id AND f.meal_revision=(SELECT rm.revision FROM meals rm WHERE rm.id=old.meal_id) AND f.status='active')
                AND CASE WHEN json_valid(old.result_json) THEN (json_extract(CASE WHEN json_valid(old.result_json) THEN old.result_json ELSE '{}' END,'$.unreliable_image')=1 OR json_array_length(old.result_json,'$.food_items')=0) ELSE 1 END THEN 1 ELSE 0 END,old.updated_at DESC,old.id DESC LIMIT 1)`;
}

export const SNAPSHOT_VARIANTS = ['original', 'indexed', 'meal_scope', 'state_case'] as const;
export type SnapshotVariant = typeof SNAPSHOT_VARIANTS[number];

export function candidateActiveResultJson(variant: SnapshotVariant, alias = 'm'): string {
  const original = originalActiveResultJson(alias);
  switch (variant) {
    case 'original': return original;
    case 'indexed': return original.replace('FROM ai_jobs old', 'FROM ai_jobs old INDEXED BY idx_ai_jobs_meal_created');
    case 'meal_scope': return original.replace('FROM ai_jobs old',
      `FROM (SELECT id,meal_id,state,result_json,idempotency_key,updated_at FROM ai_jobs WHERE meal_id=${alias}.id LIMIT -1) old`);
    case 'state_case': return original.replace("old.state='completed'", "CASE WHEN old.state='completed' THEN 1 ELSE 0 END");
  }
}

/** Run actual repositories, changing only their shared fragment (including inside real transactions). */
export function withSnapshotVariant(db: SqlDatabase, variant: SnapshotVariant, observe?: (sql: string) => void): SqlDatabase {
  const rewrite = (sql: string) => {
    const next = sql.replaceAll(activeResultJson('m'), candidateActiveResultJson(variant));
    observe?.(next);
    return next;
  };
  const executor = (tx: SqlExecutor): SqlExecutor => ({
    execAsync: sql => tx.execAsync(rewrite(sql)),
    runAsync: (sql, params) => tx.runAsync(rewrite(sql), params),
    getFirstAsync: (sql, params) => tx.getFirstAsync(rewrite(sql), params),
    getAllAsync: (sql, params) => tx.getAllAsync(rewrite(sql), params),
  });
  return {
    ...executor(db),
    transaction: work => db.transaction(tx => work(executor(tx))),
    readTransaction: work => db.readTransaction(tx => work(executor(tx))),
  };
}
