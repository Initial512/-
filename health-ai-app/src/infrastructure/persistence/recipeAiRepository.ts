/**
 * 食谱 AI 推荐的授权与请求记录（schema v11）。
 * 一行 = 用户点一次「发送」给出的一次授权，最多对应一次真实请求；这里没有重试用的状态。
 */
import type { ErrorClass } from '../../domain/jobs/jobPolicy.ts';
import { createDatabaseScope, type SqlDatabaseSource } from './sqlDatabase.ts';

export type RecipeRequestOutcome = 'not_sent' | 'failed' | 'succeeded' | 'delivery_uncertain';

export interface RecipeAuthorization {
  id: string;
  now: number;
  noticeVersion: string;
  promptVersion: string;
  keyInstanceId: string;
  turn: number;
  inputChars: number;
}

/** 发送前调用：授权必须先落库。停在 'authorized' 的行表示进程在得到结果前中断，是否送达未知。 */
export async function recordRecipeAuthorization(db: SqlDatabaseSource, a: RecipeAuthorization): Promise<void> {
  await createDatabaseScope(db).runAsync(
    `INSERT INTO recipe_ai_requests (id,authorized_at,source,notice_version,prompt_version,key_instance_id,turn,input_chars,outcome)
     VALUES (?,?,'send_button',?,?,?,?,?,'authorized')`,
    [a.id, a.now, a.noticeVersion, a.promptVersion, a.keyInstanceId, a.turn, a.inputChars],
  );
}

export async function finishRecipeRequest(db: SqlDatabaseSource, id: string, now: number, outcome: RecipeRequestOutcome,
  detail: { errorClass?: ErrorClass | null; httpStatus?: number | null; totalTokens?: number | null } = {},
  previous: 'authorized' | 'delivery_uncertain' | 'recovery' = 'authorized'): Promise<void> {
  const scoped = createDatabaseScope(db);
  const recovering = previous === 'recovery';
  const updated = await scoped.runAsync(
    `UPDATE recipe_ai_requests SET outcome=?, finished_at=?, error_class=?, http_status=?, total_tokens=?
     WHERE id=? AND ${recovering ? "outcome IN ('authorized','delivery_uncertain')" : 'outcome=?'}`,
    [outcome, now, detail.errorClass ?? null, detail.httpStatus ?? null, detail.totalTokens ?? null, id,
      ...(recovering ? [] : [previous])],
  );
  if (updated.changes === 1) return;
  const current = await scoped.getFirstAsync<{ outcome: RecipeRequestOutcome; finished_at: number | null }>(
    'SELECT outcome,finished_at FROM recipe_ai_requests WHERE id=?', [id],
  );
  if (current?.outcome === outcome && current.finished_at !== null) return;
  throw new Error('recipe request result was not finalized');
}
