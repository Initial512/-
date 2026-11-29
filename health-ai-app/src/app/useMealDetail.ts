import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppDeps } from '../application/deps.ts';
import { createMealDetailReader, type MealDetailView } from '../application/mealDetail.ts';
import type { Detail } from './appTypes.ts';

/** 视图里多出的 degraded 只用于映射警告文案，不进入界面状态。 */
function toDetail(view: MealDetailView): Detail {
  return { mealId: view.mealId, record: view.record, meal: view.meal, photoCount: view.photoCount,
    photos: view.photos, pendingAppend: view.pendingAppend, replacement: view.replacement, retake: view.retake, consentMatches: view.consentMatches,
    historicalExcluded: view.historicalExcluded };
}

export function useMealDetail(deps: AppDeps | null, detailId: string | null, appendJobId?: string) {
  // 详情页的失效计数：只在数据真的可能变化时自增（任务状态变化、保存、编辑、回前台）。
  // 心跳不再推动它，避免详情页每 30s（识别中每 2s）重查 6~7 次数据库。
  const [detailEpoch, setDetailEpoch] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState<{ mealId: string; message: string } | null>(null);
  const [detailWarning, setDetailWarning] = useState<{ mealId: string; message: string } | null>(null);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const reader = useMemo(() => deps ? createMealDetailReader({
    db: deps.db, now: deps.now, tzOffsetMin: deps.tzOffsetMin, verifiedKeyInstance: async () => deps.visionGateway?.identity() ?? null,
  }) : null, [deps]);

  const bumpDetailEpoch = useCallback(() => setDetailEpoch((n) => n + 1), []);
  useEffect(() => {
    if (!reader || !detailId) return;
    let active = true;
    void reader.read(detailId, appendJobId).then((view) => {
      if (!active) return;
      setDetailError(null);
      setDetailWarning(view.degraded ? { mealId: detailId, message: '部分详情暂时无法读取，可重新读取；已保存的记录仍保留。' } : null);
      setDetail(toDetail(view));
    }).catch(() => { if (active) setDetailError({ mealId: detailId, message: '餐食详情读取失败，请重试。' }); });
    return () => { active = false; };
  }, [reader, detailId, detailEpoch, detailAttempt, appendJobId]);

  return {
    detail, setDetail, detailError, detailWarning: detailWarning?.mealId === detailId ? detailWarning?.message ?? null : null, detailAttempt, setDetailAttempt, detailEpoch, bumpDetailEpoch, detailId,
  };
}
