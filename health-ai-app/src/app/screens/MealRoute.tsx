import { resolveMealReplacement } from '../../application/replaceMealPhoto.ts';
import { deleteMeal } from '../../application/keyAndMaintenance.ts';
import { resolveAppend } from '../../infrastructure/persistence/appendPhotoRepository.ts';
import { PROMPT_VERSION } from '../../infrastructure/deepseek/config.ts';
import { withKeyGate } from '../../application/keyGate.ts';
import { computeStatisticsDate } from '../../domain/time/statisticsDate.ts';
import { loadDashboard } from '../../infrastructure/persistence/dashboardRepository.ts';
import { MealResultScreen } from '../../features/meals/MealResultScreen.tsx';
import {
  authorizeJobs, getKeyPauseReason, findMealRecord, queueMealCorrection, setPhotoTaskDescription, setMealType, updateMealDate,
} from '../../infrastructure/persistence/mealRepository.ts';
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
  nav: Pick<ReturnType<typeof useNavigation>, 'navRef' | 'dispatch' | 'push' | 'pop'>;
  session: Pick<ReturnType<typeof useLocalSnapshot>, 'data' | 'refresh' | 'metadataRefreshFailed'>;
  detail: Pick<ReturnType<typeof useMealDetail>, 'detail' | 'setDetail' | 'detailError' | 'detailWarning' | 'setDetailAttempt' | 'bumpDetailEpoch' | 'consent'>;
  queue: Pick<ReturnType<typeof useJobQueue>, 'running' | 'runQueue'>;
  photo: ReturnType<typeof usePhotoCapture>;
  refreshRecordsAfterMealChange: () => Promise<void>;
  minSelectableDate: (day: string) => string;
}

export function MealRoute({ deps, route, today, nav, session, detail: mealDetail, queue, photo,
  refreshRecordsAfterMealChange, minSelectableDate }: MealRouteProps) {
  const { navRef, dispatch, push, pop } = nav;
  const { data: { dashboard, keyState, homeRecordDates }, refresh, metadataRefreshFailed } = session;
  const { detail, setDetail, detailError, detailWarning, setDetailAttempt, bumpDetailEpoch,
    consent: { value: photoConsent, ref: photoConsentRef, clear: clearConsent } } = mealDetail;
  const { running, runQueue } = queue;
  const { state: { resultMealId }, actions: photoActions } = photo;
  const { pick } = photoActions;
  const d = detail?.mealId === route.mealId ? detail : null;
  const path = d?.meal?.photoPath ?? (d?.record?.photo_status === 'local_saved' ? d.record.relative_path : null);
  return <MealResultScreen detailLoading={!d && detailError?.mealId !== route.mealId} detailError={detailError?.mealId === route.mealId ? detailError.message : null} detailWarning={detailWarning} onReloadDetail={() => setDetailAttempt(n => n + 1)} photos={d?.photos.map(p => ({ id: p.id, uri: deps.files.toUri(p.relative_path), available: p.status === 'local_saved' }))}
    replacement={d?.replacement ? { ...d.replacement, uri: deps.files.toUri(d.replacement.path) } : null}
    onResolveReplace={async (accept, selection) => {
      if (!d?.replacement) return;
      try { await resolveMealReplacement(deps, route.mealId, d.replacement.jobId, accept, selection); }
      finally { await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]); bumpDetailEpoch(); }
    }}
    pendingAppend={d?.pendingAppend} onResolveAppend={async (jobId, indices) => {
      await resolveAppend(deps.db, route.mealId, jobId, indices, deps.now());
      await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
      bumpDetailEpoch();
    }} onAppend={(source) => { void pick(source, 'home', false, route.mealId); }}
    appendConsentJob={photoConsent?.mealId === route.mealId ? photoConsent.jobId : null} onDismissAppendConsent={() => clearConsent()}
    onAuthorizeAppend={async (jobId, description) => {
      await withKeyGate(async () => {
        const assertCurrentMeal = () => {
          const current = currentRoute(navRef.current);
          if (current.name !== 'meal' || current.mealId !== route.mealId || photoConsentRef.current?.mealId !== current.mealId || photoConsentRef.current.jobId !== jobId) throw new Error('餐食已切换，请回到对应餐食重新确认。');
        };
        assertCurrentMeal();
        const job = await deps.db.getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId]);
        if (job?.meal_id !== route.mealId) throw new Error('任务不属于当前餐食，未授权。');
        const instance = await deps.keys.verifiedInstance();
        if (!instance || await getKeyPauseReason(deps.db)) throw new Error('请先重新测试或恢复 AI Key，照片已保存但未授权');
        await setPhotoTaskDescription(deps.db, jobId, description ?? '', deps.now());
        assertCurrentMeal();
        await authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual');
      });
      clearConsent(); await refresh(deps); void runQueue(deps, 'manual');
    }} presentation={resultMealId === route.mealId ? 'result' : 'detail'} key={route.mealId} meal={d?.meal ?? null} record={d?.record ?? null} refreshingError={dashboard.kind === 'error'}
    hasKey={keyState.hasKey} pauseReason={keyState.pauseReason ?? (keyState.kind !== 'verified' && keyState.hasKey ? 'unverified' : null)} running={running} photoUri={path ? deps.files.toUri(path) : null}
    photoCount={d?.photoCount ?? 1} consentMatches={d?.consentMatches ?? false} onBack={pop}
    edit={today ? {
      today, minDate: minSelectableDate(today), recordDates: homeRecordDates,
      saveDate: (selectedDate) => updateMealDate(deps.db, route.mealId, {
        selectedDate, minDate: minSelectableDate(computeStatisticsDate(deps.now(), deps.tzOffsetMin())),
        today: computeStatisticsDate(deps.now(), deps.tzOffsetMin()), now: deps.now(),
      }),
      saveType: (slot) => setMealType(deps.db, route.mealId, slot, deps.now()),
      refresh: async () => {
        await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
        if (metadataRefreshFailed.current) throw new Error('local refresh failed');
        const record = await findMealRecord(deps.db, route.mealId);
        const data = record ? await loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), record.statistics_date) : null;
        setDetail({ replacement: d?.replacement ?? null, photos: d?.photos ?? [], pendingAppend: d?.pendingAppend ?? null, mealId: route.mealId, record, meal: data?.meals.find(m => m.id === route.mealId) ?? null,
          photoCount: d?.photoCount ?? 1, consentMatches: d?.consentMatches ?? false });
      },
    } : undefined}
    onComplete={async (slot) => {
      await setMealType(deps.db, route.mealId, slot, deps.now());
      pop();
      await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
    }}
    onAiKey={() => push({ name: 'aiKey' })} onRetake={() => photoActions.retake(route.mealId)}
    onConfirmDelete={async () => {
      try { await deleteMeal(deps, route.mealId); clearConsent(); dispatch({ type: 'closeMeal', mealId: route.mealId }); await refresh(deps); return true; }
      catch { await refresh(deps); return false; }
    }}
    onRetry={async () => {
      const record = d?.record;
      const jobId = d?.replacement?.jobId ?? record?.job_id;
      if (!jobId || running) return;
      const requeued = await withKeyGate(async () => {
        const instance = await deps.keys.verifiedInstance();
        if (!instance) throw new Error('请先重新测试 Key');
        return authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual');
      });
      await refresh(deps);
      if (requeued) void runQueue(deps, 'manual');
    }}
    onCorrect={async (description, targetPhotoId) => {
      if (running) throw new Error('正在识别，请稍后再试');
      await withKeyGate(async () => {
        const instance = await deps.keys.verifiedInstance();
        if (!instance) throw new Error('请先在「我的」配置并验证 AI Key');
        await queueMealCorrection(deps.db, { mealId: route.mealId, jobId: deps.newId(), description, targetPhotoId,
          promptVersion: PROMPT_VERSION, now: deps.now(), keyInstanceId: instance });
      });
      await refresh(deps);
      void runQueue(deps, 'manual');
    }} />;
}
