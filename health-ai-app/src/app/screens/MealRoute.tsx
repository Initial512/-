import { isWebAccountPreview } from '../../config/accountFlags.ts';
import { RecognitionProgressScreen } from '../../features/meals/RecognitionProgressScreen.tsx';
import { useAccountEntry } from '../../application/accounts/context.tsx';
import { thumbRelativePath } from '../../domain/photos/photoPaths.ts';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { hasGatewayOperation, queueMealCorrection, retrySubmittedMealJob } from '../../infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope } from '../../infrastructure/persistence/sqlDatabase.ts';
import { PROMPT_VERSION } from '../../infrastructure/deepseek/config.ts';
import { resolveMealReplacement } from '../../application/replaceMealPhoto.ts';
import { removeMealPhoto } from '../../application/mealPhotoCloud.ts';
import { deleteMeal } from '../../application/keyAndMaintenance.ts';
import { createMealAppend } from '../../application/mealAppend.ts';
import { createMealEditing } from '../../application/mealEditing.ts';
import { finishRetake, keepRetakeRecords } from '../../application/retakeRecovery.ts';
import { computeStatisticsDate } from '../../domain/time/statisticsDate.ts';
import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { endRecognitionTiming, markRecognitionProgressFrame, reportRecognitionTiming, startRecognitionTiming } from '../../application/recognitionTiming.ts';
import { showRecognitionScreen } from '../../application/recognitionPolling.ts';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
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
  nav: Pick<ReturnType<typeof useNavigation>, 'navRef' | 'routeBackRef' | 'dispatch' | 'push' | 'pop'>;
  session: Pick<ReturnType<typeof useLocalSnapshot>, 'data' | 'home' | 'refresh' | 'metadataRefreshFailed'>;
  detail: Pick<ReturnType<typeof useMealDetail>, 'detail' | 'setDetail' | 'detailError' | 'detailWarning' | 'setDetailAttempt' | 'bumpDetailEpoch'>;
  queue: Pick<ReturnType<typeof useJobQueue>, 'running' | 'runQueue' | 'operations'>;
  photo: ReturnType<typeof usePhotoCapture>;
  refreshRecordsAfterMealChange: () => Promise<void>;
  minSelectableDate: (day: string) => string;
}

export function MealRoute({ deps, route, today, online = null, nav, session, detail: mealDetail, queue, photo,
  refreshRecordsAfterMealChange, minSelectableDate }: MealRouteProps) {
  const { navRef, routeBackRef, dispatch, push, pop } = nav;
  const account = useAccountEntry();
  const managed = isWebAccountPreview() || !!deps.recipeCatalog;
  const openAiAccess = () => { account?.open(); };
  const { data: { dashboard, keyState, homeRecordDates }, home, refresh, metadataRefreshFailed } = session;
  const { detail, setDetail, detailError, detailWarning, setDetailAttempt, bumpDetailEpoch } = mealDetail;
  const { running, runQueue, operations } = queue;
  const starting = useRef(false);
  const [startError, setStartError] = useState<string | null>(null);
  const { actions: photoActions } = photo;
  const { pick } = photoActions;
  const completing = useRef<Promise<void> | null>(null);
  const editing = useMemo(() => createMealEditing({ db: deps.db, now: deps.now, tzOffsetMin: deps.tzOffsetMin }), [deps]);
  const append = useMemo(() => createMealAppend({ db: deps.db, now: deps.now, newId: deps.newId, verifiedKeyInstance: async () => deps.visionGateway?.identity() ?? null }), [deps]);
  const d = detail?.mealId === route.mealId ? detail : null;
  const path = d?.meal?.photoPath ?? (d?.record?.photo_status === 'local_saved' ? d.record.relative_path : null);
  const record = d?.record;
  const photoCloud = deps.photoCloud;
  const historyPhotos = d?.photos;
  useEffect(() => {
    if (!photoCloud || !historyPhotos?.length) return;
    let active = true;
    void (async () => {
      let changed = false;
      for (const photo of historyPhotos) {
        if (!active) break;
        if (await photoCloud.restore(photo.id)) changed = true;
      }
      if (changed && active) bumpDetailEpoch();
    })();
    return () => { active = false; };
  }, [photoCloud, online, historyPhotos, bumpDetailEpoch]);
  const jobId = route.appendJobId ?? route.jobId ?? record?.job_id;
  const operation = jobId ? operations?.[jobId] : undefined;
  const state = record?.job_id === jobId ? record?.job_state : undefined;
  const refreshFood = async () => {
    try {
      const { record, meal } = await editing.readRecordView(route.mealId);
      setDetail(current => current?.mealId === route.mealId ? { ...current, record, meal } : current);
      await Promise.allSettled([refresh(deps), refreshRecordsAfterMealChange()]);
    } finally {
      bumpDetailEpoch();
    }
  };
  const browsingAppend = !route.appendJobId && !route.jobId && record?.idempotency_key?.startsWith(APPEND_PREFIX);
  const progress = !browsingAppend && (!!route.appendJobId || !!route.jobId || operation === 'running'
    || state === 'processing' || (route.presentation === 'result' && state !== 'completed'));
  const finished = state === 'completed' && record?.job_id === jobId && operation !== 'running';
  const showProgress = progress && !finished && !d?.retake;
  const busy = operation === 'running' || (state === 'processing' && (!deps.visionGateway || !record?.last_error_message)) || (!d && !detailError);
  const progressJobId = showProgress && busy ? jobId : undefined;
  const resultJobId = !showProgress && d?.meal && state === 'completed' ? jobId : undefined;
  const stopRecognitionWait = useRef<(() => void) | null>(null);
  const resumedRoute = useRef<typeof route | null>(null);
  const canResume = state === 'processing' || (state === 'queued' && !!record?.last_error_message)
    || (state === 'failed_final' && record?.last_error_class === 'result_save');
  useEffect(() => {
    if (!deps.visionGateway?.lookupLong || route.jobId || route.appendJobId || !canResume || !jobId
      || operation === 'running' || resumedRoute.current === route) return;
    let mounted = true;
    void hasGatewayOperation(createDatabaseScope(deps.db), jobId).then(submitted => {
      if (!submitted || !mounted || currentRoute(navRef.current) !== route) return;
      resumedRoute.current = route;
      void runQueue(deps, 'meal_reopen', jobId, undefined, { lookupOnly: true });
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [deps, navRef, route, canResume, jobId, operation, runQueue]);
  const leaveProgress = useCallback((reason: 'back' | 'return_home') => {
    const current = navRef.current;
    if (currentRoute(current) !== route || (reason === 'back' && current.stack.length <= 1)) return false;
    if (jobId) endRecognitionTiming(deps.db, jobId, 'left_page', reason);
    stopRecognitionWait.current?.();
    if (reason === 'back') pop();
    else dispatch({ type: 'reset', stack: [{ name: 'home' }] });
    return true;
  }, [navRef, route, jobId, deps.db, pop, dispatch]);
  useLayoutEffect(() => {
    if (!showProgress) return;
    const back = () => leaveProgress('back');
    routeBackRef.current = back;
    return () => {
      if (routeBackRef.current === back) routeBackRef.current = null;
    };
  }, [showProgress, routeBackRef, leaveProgress]);
  useEffect(() => {
    if (!progressJobId || !deps.visionGateway?.lookupLong || account?.appVisible === false) return;
    let hide: (() => void) | undefined;
    const stop = () => { hide?.(); hide = undefined; };
    const update = (state = AppState.currentState) => {
      if (state === 'active' && currentRoute(navRef.current) === route) {
        hide ??= showRecognitionScreen(deps.db, progressJobId);
      } else stop();
    };
    stopRecognitionWait.current = stop;
    update();
    const subscription = AppState.addEventListener('change', update);
    return () => {
      subscription.remove();
      stop();
      stopRecognitionWait.current = null;
    };
  }, [deps.db, deps.visionGateway, progressJobId, route, navRef, account?.appVisible]);
  useLayoutEffect(() => {
    if (!progressJobId && !resultJobId) return;
    let frame: number | undefined;
    const foreground = () => AppState.currentState === 'active';
    const schedule = () => {
      if (frame !== undefined || !foreground()) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (currentRoute(navRef.current) !== route || !foreground()) return;
        if (progressJobId) markRecognitionProgressFrame(deps.db, progressJobId);
        else if (resultJobId) reportRecognitionTiming(deps.db, resultJobId);
      });
    };
    schedule();
    const subscription = AppState.addEventListener('change', schedule);
    return () => {
      subscription.remove();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [deps.db, progressJobId, resultJobId, route, navRef]);
  useEffect(() => {
    if ((!finished && state !== 'cancelled') || currentRoute(navRef.current) !== route) return;
    if (route.appendJobId) {
      const below = navRef.current.stack.at(-2);
      if (below?.name === 'meal' && below.mealId === route.mealId) dispatch({ type: 'finishAppend', mealId: route.mealId, jobId: route.appendJobId });
      else dispatch({ type: 'replaceTop', route: { name: 'meal', mealId: route.mealId, presentation: route.presentation } });
    } else if (route.jobId) {
      // The first result no longer needs the progress pin. Follow subsequent photo operations for this meal.
      dispatch({ type: 'replaceTop', route: { name: 'meal', mealId: route.mealId, presentation: route.presentation } });
    }
  }, [finished, state, route, dispatch, navRef]);

  const start = async (description?: string, targetPhotoId?: string, fromProgress = false) => {
    if (starting.current || operation === 'running' || (state === 'processing' && !deps.visionGateway) || currentRoute(navRef.current) !== route) return;
    if (fromProgress && (!jobId || !state || state === 'completed')) { bumpDetailEpoch(); return; }
    const confirmedAt = performance.now();
    starting.current = true;
    setStartError(null);
    try {
      const db = createDatabaseScope(deps.db);
      let target = jobId;
      const retrySubmitted = description === undefined && !!target && state === 'failed_final'
        && record?.last_error_class !== 'result_save'
        && !!deps.visionGateway && await hasGatewayOperation(db, target);
      if (retrySubmitted && target) {
        const sourceJobId = target;
        target = deps.newId();
        await retrySubmittedMealJob(db, { sourceJobId, jobId: target, now: deps.now() });
      } else if (!target || state === 'completed' || description !== undefined) {
        target = deps.newId();
        await queueMealCorrection(db, { mealId: route.mealId, jobId: target,
          description: description ?? '', targetPhotoId: targetPhotoId ?? record?.photo_id,
          rerecognize: true, promptVersion: PROMPT_VERSION, now: deps.now(), keyInstanceId: '' });
      }
      if (deps.visionGateway) startRecognitionTiming(deps.db, target, confirmedAt, 'retry');
      if (currentRoute(navRef.current) === route) dispatch({ type: 'replaceTop', route: route.jobId && !route.appendJobId
        ? { ...route, jobId: target, photoId: targetPhotoId ?? route.photoId }
        : { ...route, appendJobId: target, photoId: targetPhotoId ?? record?.job_photo_id } });
      bumpDetailEpoch();
      void runQueue(deps, 'manual', target);
    } finally { starting.current = false; }
  };

  if (showProgress) {
    const progressPhotoId = route.photoId ?? record?.job_photo_id;
    const progressPhoto = d?.photos.find(p => p.id === progressPhotoId);
    const progressPath = progressPhoto
      ? progressPhoto.status === 'local_saved' ? progressPhoto.relative_path : null
      : !progressPhotoId || (record?.photo_id === progressPhotoId && record?.photo_status === 'local_saved') ? path : null;
    const needsSettings = !keyState.hasKey || !!keyState.pauseReason || keyState.kind !== 'verified';
    const reason = startError || (detailError?.mealId === route.mealId ? detailError.message : null) || (!keyState.hasKey ? managed ? '登录后可使用 AI 识别' : '当前构建未连接 AI 服务'
      : keyState.pauseReason || keyState.kind !== 'verified' ? managed ? '请重新登录后使用 AI 识别' : 'AI 服务暂不可用'
      : online === false || operation === 'offline' ? '当前没有网络'
      : record?.last_error_message || (operation === 'configuration_unknown' ? '当前应用状态无法启动识别，请重试' : '照片已保存，等待你启动识别'));
    return <RecognitionProgressScreen title={busy ? '正在识别' : '识别照片'} photoLabel="餐食照片"
      photoUri={progressPath ? deps.files.toUri(progressPath) : null}
      status={busy ? 'AI 正在识别这张照片' : reason}
      detail={busy ? '照片已保存，识别结果会更新到这餐。' : '离开页面也会保留已保存的照片和餐食。'}
      busy={busy} onBack={() => leaveProgress('back')} returnLabel="返回首页" onReturn={() => leaveProgress('return_home')}>
      {!busy && (!needsSettings || managed) ? <PillButton label={needsSettings ? '登录轻食记' : '重试识别'} onPress={() => {
        if (needsSettings) openAiAccess();
        else void start(undefined, undefined, true).catch((error: unknown) => setStartError(error instanceof Error ? error.message : '无法启动识别，请重试'));
      }} /> : null}
    </RecognitionProgressScreen>;
  }
  return <MealResultScreen detailLoading={!d && detailError?.mealId !== route.mealId} detailError={detailError?.mealId === route.mealId ? detailError.message : null} detailWarning={detailWarning} onReloadDetail={() => setDetailAttempt(n => n + 1)} photos={d?.photos.map(p => ({ id: p.id, uri: deps.files.toUri(p.relative_path), thumbnailUri: deps.files.toUri(thumbRelativePath(p.relative_path)), available: p.status === 'local_saved' }))}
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
      finally { bumpDetailEpoch(); await Promise.allSettled([refresh(deps), refreshRecordsAfterMealChange()]); }
    }}
    pendingAppend={d?.pendingAppend} onResolveAppend={async (jobId, indices) => {
      await append.resolvePendingAppend({ mealId: route.mealId, jobId, indices });
      await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
      bumpDetailEpoch();
    }} onAppend={(source) => { void pick(source, 'home', false, route.mealId); }}
    presentation={route.presentation ?? 'detail'} key={route.mealId} meal={d?.meal ?? null} record={d?.record ?? null} historicalExcluded={d?.historicalExcluded} refreshingError={dashboard.kind === 'error'}
    hasKey={keyState.hasKey} pauseReason={keyState.pauseReason ?? (keyState.kind !== 'verified' && keyState.hasKey ? 'unverified' : null)} running={running} photoUri={path ? deps.files.toUri(path) : null}
    photoCount={d?.photoCount ?? 1} consentMatches={d?.consentMatches ?? false} onBack={pop}
    onOpenAppendJob={appendJobId => push({ name: 'meal', mealId: route.mealId, appendJobId })}
    onChangePhotoIntake={async (photoId, ratio) => {
      await editing.updatePhotoIntake({ mealId: route.mealId, photoId, ratio });
      await refreshFood();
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
        setDetail(current => current?.mealId === route.mealId ? { ...current, record, meal } : current);
        bumpDetailEpoch();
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
    managed={managed} onAiKey={openAiAccess} onRetake={() => photoActions.retake(route.mealId)}
    onConfirmDeletePhoto={d?.photos.length ? async photoId => {
      await removeMealPhoto(deps, route.mealId, photoId);
      bumpDetailEpoch();
      await Promise.allSettled([refresh(deps), refreshRecordsAfterMealChange()]);
    } : undefined}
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
    onRetry={async (intent, targetPhotoId) => { if (intent.consume()) await start(undefined, targetPhotoId); }}
    onCorrect={async (description, targetPhotoId, intent) => { if (intent.consume()) await start(description, targetPhotoId); }} />;
}
