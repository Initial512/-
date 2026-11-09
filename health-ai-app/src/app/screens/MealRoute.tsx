import { AppendRecognitionScreen } from '../../features/meals/AppendRecognitionScreen.tsx';
import { resolveMealReplacement } from '../../application/replaceMealPhoto.ts';
import { deleteMeal } from '../../application/keyAndMaintenance.ts';
import { createMealAppend } from '../../application/mealAppend.ts';
import { createMealEditing } from '../../application/mealEditing.ts';
import { finishRetake, keepRetakeRecords } from '../../application/retakeRecovery.ts';
import { computeStatisticsDate } from '../../domain/time/statisticsDate.ts';
import { useEffect, useMemo, useRef } from 'react';
import { MealResultScreen } from '../../features/meals/MealResultScreen.tsx';
import { currentRoute, type Route } from '../navigation/stack.ts';
import type { AppDeps } from '../../application/deps.ts';
import type { useJobQueue } from '../useJobQueue.ts';
import type { useLocalSnapshot } from '../useLocalSnapshot.ts';
import type { useMealDetail } from '../useMealDetail.ts';
import type { useNavigation } from '../useNavigation.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

interface MealRouteProps {
  deps: AppDeps;
  route: Extract<Route, { name: 'meal' }>;
  today: string | null;
  online?: boolean | null;
  nav: Pick<ReturnType<typeof useNavigation>, 'navRef' | 'dispatch' | 'push' | 'pop'>;
  session: Pick<ReturnType<typeof useLocalSnapshot>, 'data' | 'home' | 'refresh' | 'metadataRefreshFailed'>;
  detail: Pick<ReturnType<typeof useMealDetail>, 'detail' | 'setDetail' | 'detailError' | 'detailWarning' | 'setDetailAttempt' | 'bumpDetailEpoch'>;
  queue: Pick<ReturnType<typeof useJobQueue>, 'running' | 'runQueue'>;
  photo: ReturnType<typeof usePhotoCapture>;
  refreshRecordsAfterMealChange: () => Promise<void>;
  minSelectableDate: (day: string) => string;
}

export function MealRoute({ deps, route, today, online = null, nav, session, detail: mealDetail, queue, photo,
  refreshRecordsAfterMealChange, minSelectableDate }: MealRouteProps) {
  const { navRef, dispatch, push, pop } = nav;
  const { data: { dashboard, keyState, homeRecordDates }, home, refresh, metadataRefreshFailed } = session;
  const { detail, setDetail, detailError, detailWarning, setDetailAttempt, bumpDetailEpoch } = mealDetail;
  const { running, runQueue } = queue;
  const { state: { resultMealId }, actions: photoActions } = photo;
  const { pick } = photoActions;
  const completing = useRef<Promise<void> | null>(null);
  const editing = useMemo(() => createMealEditing({ db: deps.db, now: deps.now, tzOffsetMin: deps.tzOffsetMin }), [deps]);
  const append = useMemo(() => createMealAppend({ db: deps.db, now: deps.now, newId: deps.newId, verifiedKeyInstance: () => deps.keys.verifiedInstance() }), [deps]);
  const d = detail?.mealId === route.mealId ? detail : null;
  const path = d?.meal?.photoPath ?? (d?.record?.photo_status === 'local_saved' ? d.record.relative_path : null);
  const appendRecord = route.appendJobId && d?.record?.job_id === route.appendJobId ? d.record : null;
  const accepted = appendRecord?.job_state === 'completed' && appendRecord.append_review_status === 'accepted';
  useEffect(() => {
    if (accepted && route.appendJobId) {
      dispatch({ type: 'finishAppend', mealId: route.mealId, jobId: route.appendJobId });
      void refresh(deps).catch(() => undefined);
    }
  }, [accepted, route, dispatch, refresh, deps]);
  if (route.appendJobId) {
    const jobId = route.appendJobId;
    const appendedPhoto = d?.photos.find(p => p.id === appendRecord?.job_photo_id);
    const error = detailError?.mealId === route.mealId ? detailError.message : null;
    return <AppendRecognitionScreen key={jobId} record={appendRecord}
      photoUri={appendedPhoto?.status === 'local_saved' ? deps.files.toUri(appendedPhoto.relative_path) : null}
      loading={!error && (!d || (!!d.record && !appendRecord))} error={error} consentMatches={d?.consentMatches ?? false}
      hasKey={keyState.hasKey} paused={!!keyState.pauseReason || keyState.kind !== 'verified'} online={online}
      onBack={pop} onReload={() => setDetailAttempt(n => n + 1)} onAiKey={() => push({ name: 'aiKey' })}
      onAuthorize={async intent => {
        const assertCurrent = () => {
          if (currentRoute(navRef.current) !== route) throw new Error('餐食已切换');
        };
        const requeued = await append.authorizeRetryJob({ intent, jobId, assertCurrent });
        bumpDetailEpoch();
        if (requeued) void runQueue(deps, 'manual');
        await refresh(deps).catch(() => undefined);
      }} />;
  }
  return <MealResultScreen detailLoading={!d && detailError?.mealId !== route.mealId} detailError={detailError?.mealId === route.mealId ? detailError.message : null} detailWarning={detailWarning} onReloadDetail={() => setDetailAttempt(n => n + 1)} photos={d?.photos.map(p => ({ id: p.id, uri: deps.files.toUri(p.relative_path), available: p.status === 'local_saved' }))}
    retakePending={d?.retake}
    onResolveRetake={async keepBoth => {
      if (!d?.retake) return;
      const id = d.retake.operation_id;
      try {
        if (!keepBoth) { await finishRetake(deps, id); return; }
        const result = await keepRetakeRecords(deps, id);
        if (result === 'already_replaced') return '重拍操作已完成，原记录已不在列表中，无法再保留两条。';
        if (result === 'unavailable') return '重拍记录已变化，无法保留两条。请返回饮食页查看。';
      } finally {
        bumpDetailEpoch();
        await Promise.allSettled([refresh(deps), refreshRecordsAfterMealChange()]);
      }
    }}
    replacement={d?.replacement ? { ...d.replacement, uri: deps.files.toUri(d.replacement.path) } : null}
    onResolveReplace={async (accept, selection) => {
      if (!d?.replacement) return;
      try { await resolveMealReplacement(deps, route.mealId, d.replacement.jobId, accept, selection); }
      finally { await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]); bumpDetailEpoch(); }
    }}
    pendingAppend={d?.pendingAppend} onResolveAppend={async (jobId, indices) => {
      await append.resolvePendingAppend({ mealId: route.mealId, jobId, indices });
      await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
      bumpDetailEpoch();
    }} onAppend={(source) => { void pick(source, 'home', false, route.mealId); }}
    presentation={resultMealId === route.mealId ? 'result' : 'detail'} key={route.mealId} meal={d?.meal ?? null} record={d?.record ?? null} historicalExcluded={d?.historicalExcluded} refreshingError={dashboard.kind === 'error'}
    hasKey={keyState.hasKey} pauseReason={keyState.pauseReason ?? (keyState.kind !== 'verified' && keyState.hasKey ? 'unverified' : null)} running={running} photoUri={path ? deps.files.toUri(path) : null}
    photoCount={d?.photoCount ?? 1} consentMatches={d?.consentMatches ?? false} onBack={pop}
    onOpenAppendJob={appendJobId => push({ name: 'meal', mealId: route.mealId, appendJobId })}
    onChangeIntake={async (foodId, ratio) => {
      await editing.updateIntake({ mealId: route.mealId, foodId, ratio });
      const { record, meal } = await editing.readRecordView(route.mealId);
      setDetail(current => current?.mealId === route.mealId ? { ...current, record, meal } : current);
      await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
      bumpDetailEpoch();
    }}
    edit={today ? {
      today, minDate: minSelectableDate(today), recordDates: homeRecordDates,
      saveDate: (selectedDate) => editing.updateDate({ mealId: route.mealId, selectedDate, minDate: minSelectableDate(computeStatisticsDate(deps.now(), deps.tzOffsetMin())),
        today: computeStatisticsDate(deps.now(), deps.tzOffsetMin()) }),
      saveType: (slot) => editing.updateType({ mealId: route.mealId, slot }),
      refresh: async () => {
        await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
        if (metadataRefreshFailed.current) throw new Error('local refresh failed');
        const { record, meal } = await editing.readRecordView(route.mealId);
        setDetail({ replacement: d?.replacement ?? null, retake: d?.retake ?? null, photos: d?.photos ?? [], pendingAppend: d?.pendingAppend ?? null, mealId: route.mealId, record, meal,
          photoCount: d?.photoCount ?? 1, consentMatches: d?.consentMatches ?? false, historicalExcluded: d?.historicalExcluded ?? [] });
      },
    } : undefined}
    onComplete={async (slot) => {
      if (completing.current) return completing.current;
      completing.current = (async () => {
        await editing.updateType({ mealId: route.mealId, slot });
        // The queue has committed the result. Reveal its saved day after the slot write.
        const day = (await editing.readRecord(route.mealId))?.statistics_date;
        const navState = navRef.current;
        const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
        const revealDay = day && currentRoute(navState) === route && navState.stack.at(-2)?.name === 'home'
          && day !== (home.date ?? currentDay) && day <= currentDay;
        await Promise.all([revealDay ? home.select(deps, day) : refresh(deps), refreshRecordsAfterMealChange()]);
        if (currentRoute(navRef.current) === route) {
          if (day && navRef.current.stack.at(-2)?.name === 'records') {
            dispatch({ type: 'completeMealOnRecordsDay', mealId: route.mealId, date: day });
          } else pop();
        }
      })().finally(() => { completing.current = null; });
      return completing.current;
    }}
    onAiKey={() => push({ name: 'aiKey' })} onRetake={() => photoActions.retake(route.mealId)}
    onConfirmDelete={async unapprovedOnly => {
      try {
        await deleteMeal(deps, route.mealId, unapprovedOnly);
        dispatch({ type: 'closeMeal', mealId: route.mealId });
        await Promise.allSettled([refresh(deps), refreshRecordsAfterMealChange()]);
        return true;
      } catch {
        bumpDetailEpoch();
        await refresh(deps);
        return false;
      }
    }}
    onRetry={async intent => {
      const record = d?.record;
      const jobId = d?.replacement?.jobId ?? record?.job_id;
      if (!jobId || running) return;
      const assertCurrent = () => {
        if (currentRoute(navRef.current) !== route) throw new Error('餐食已切换，请回到对应餐食重新确认。');
      };
      assertCurrent();
      const requeued = await append.authorizeRetryJob({ intent, jobId, assertCurrent });
      await refresh(deps);
      if (requeued) void runQueue(deps, 'manual');
    }}
    onCorrect={async (description, targetPhotoId, intent) => {
      if (running) throw new Error('正在识别，请稍后再试');
      if (!await append.queueCorrection({ intent, mealId: route.mealId, description, targetPhotoId })) return;
      await refresh(deps);
      void runQueue(deps, 'manual');
    }} />;
}
