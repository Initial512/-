import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppDeps } from '../application/deps.ts';
import { listMealPhotos, pendingAppend } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { loadDashboard } from '../infrastructure/persistence/dashboardRepository.ts';
import { countMealPhotos, findMealRecord } from '../infrastructure/persistence/mealRepository.ts';
import { pendingReplace } from '../infrastructure/persistence/replacePhotoRepository.ts';
import type { Detail } from './appTypes.ts';

type PhotoConsent = { jobId: string; mealId: string };

export function useMealDetail(deps: AppDeps | null, detailId: string | null) {
  // 详情页的失效计数：只在数据真的可能变化时自增（任务状态变化、保存、编辑、回前台）。
  // 心跳不再推动它，避免详情页每 30s（识别中每 2s）重查 6~7 次数据库。
  const [detailEpoch, setDetailEpoch] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [photoConsent, updatePhotoConsent] = useState<PhotoConsent | null>(null);
  const photoConsentRef = useRef<PhotoConsent | null>(null);
  const setPhotoConsent = useCallback((value: PhotoConsent | null) => { photoConsentRef.current = value; updatePhotoConsent(value); }, []);
  const [detailError, setDetailError] = useState<{ mealId: string; message: string } | null>(null);
  const [detailWarning, setDetailWarning] = useState<string | null>(null);
  const [detailAttempt, setDetailAttempt] = useState(0);

  const bumpDetailEpoch = useCallback(() => setDetailEpoch((n) => n + 1), []);
  const clearConsent = useCallback(() => setPhotoConsent(null), [setPhotoConsent]);

  useEffect(() => {
    // A consent belongs to the detail route's lifecycle, including hardware back.
    if (photoConsentRef.current?.mealId !== detailId) setPhotoConsent(null);
  }, [detailId, setPhotoConsent]);
  useEffect(() => {
    if (!deps || !detailId) return;
    let active = true;
    void (async () => {
      const record = await findMealRecord(deps.db, detailId);
      if (active) setDetailError(null);
      const results = await Promise.allSettled([
        record ? loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), record.statistics_date) : Promise.resolve(null),
        countMealPhotos(deps.db, detailId), listMealPhotos(deps.db, detailId), pendingAppend(deps.db, detailId),
        pendingReplace(deps.db, detailId), deps.keys.verifiedInstance(),
      ] as const);
      const [dashboardResult, countResult, photosResult, appendResult, replaceResult, keyResult] = results;
      if (active) {
        setDetailWarning(results.some(r => r.status === 'rejected') ? '部分详情暂时无法读取，可重新读取；已保存的记录仍保留。' : null);
        setDetail({ mealId: detailId, record,
          meal: dashboardResult.status === 'fulfilled' ? dashboardResult.value?.meals.find(m => m.id === detailId) ?? null : null,
          photoCount: countResult.status === 'fulfilled' ? countResult.value : 1,
          photos: photosResult.status === 'fulfilled' ? photosResult.value : [],
          pendingAppend: appendResult.status === 'fulfilled' ? appendResult.value : null,
          replacement: replaceResult.status === 'fulfilled' ? replaceResult.value : null,
          consentMatches: keyResult.status === 'fulfilled' && !!keyResult.value && record?.consent_key_instance_id === keyResult.value,
        });
      }
    })().catch(() => { if (active) setDetailError({ mealId: detailId, message: '餐食详情读取失败，请重试。' }); });
    return () => { active = false; };
  }, [deps, detailId, detailEpoch, detailAttempt]);

  return {
    detail, setDetail, detailError, detailWarning, detailAttempt, setDetailAttempt, detailEpoch, bumpDetailEpoch, detailId,
    consent: { value: photoConsent, set: setPhotoConsent, ref: photoConsentRef, clear: clearConsent },
  };
}
