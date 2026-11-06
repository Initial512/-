import { clearAllData } from './src/application/clearData.ts';
import { resolveMealReplacement } from './src/application/replaceMealPhoto.ts';
import { MealCameraScreen } from './src/features/meals/MealCameraScreen.tsx';
import { NativeTestScreen } from './src/features/nativeTest/NativeTestScreen.tsx';
import { isNativeTestBuild } from './src/infrastructure/deepseek/transportGate.ts';
/**
 * App 组合根（Round 4 Wave 1）。
 * - 页面用集中管理的返回栈（src/app/navigation/stack.ts），只有这里注册一次系统返回键。
 * - 对话框和 sheet 是 RN Modal，自己处理返回键；页面里展开的面板通过 useBackInterceptor 拦截。
 * - 入口跟着真实功能走（featureFlags.ts）；调试功能只在内部测试版。
 */
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, View, useWindowDimensions } from 'react-native';
import { StartupFallback } from './src/app/StartupFallback.tsx';
import { ME_ROUTES, TAB_ROUTES } from './src/app/routes.ts';
import { useAppLifecycle } from './src/app/useAppLifecycle.ts';
import { useJobQueue } from './src/app/useJobQueue.ts';
import { useMealDetail } from './src/app/useMealDetail.ts';
import { useAppBoot } from './src/app/useAppBoot.ts';
import { useLocalSnapshot } from './src/app/useLocalSnapshot.ts';
import { usePhotoCapture } from './src/app/usePhotoCapture.ts';
import { useNavigation } from './src/app/useNavigation.ts';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { deleteMeal } from './src/application/keyAndMaintenance.ts';
import { resolveAppend } from './src/infrastructure/persistence/appendPhotoRepository.ts';
import { PROMPT_VERSION } from './src/infrastructure/deepseek/config.ts';
import { withKeyGate } from './src/application/keyGate.ts';
import { isInternalBuild, meRows, runInternalOnly, type MeRow } from './src/app/featureFlags.ts';
import { BackProvider } from './src/app/navigation/BackContext.tsx';
import { currentRoute, resolveBack, type Route } from './src/app/navigation/stack.ts';
import { computeStatisticsDate } from './src/domain/time/statisticsDate.ts';
import { logger } from './src/infrastructure/logging/logger.ts';
import { loadDashboard } from './src/infrastructure/persistence/dashboardRepository.ts';
import {
  authorizeJobs, getKeyPauseReason, findMealRecord, queueMealCorrection, setPhotoTaskDescription, setMealType, updateMealDate,
} from './src/infrastructure/persistence/mealRepository.ts';

import { resolveHomeDate } from './src/features/dashboard/homeDate.ts';
import { MoonlightHome } from './src/features/dashboard/MoonlightHome.tsx';
import { HealthProfileScreen } from './src/features/health/HealthProfileScreen.tsx';
import { InternalDiagnosticsScreen } from './src/features/internal/InternalDiagnosticsScreen.tsx';
import { OreaTabs, type OreaTab } from './src/ui/oura/OreaTabs.tsx';
import { ExerciseScreen } from './src/features/dashboard/ExerciseScreen.tsx';
import { MealResultScreen } from './src/features/meals/MealResultScreen.tsx';
import { AiKeyScreen } from './src/features/me/AiKeyScreen.tsx';
import { SettingsScreen } from './src/features/me/SettingsScreen.tsx';
import { MeScreen, PrivacyScreen, WelcomeScreen } from './src/features/me/StaticScreens.tsx';
import { selectableMinDate } from './src/features/records/albumBackfill.ts';
import { DatePickerSheet, RecordsScreen } from './src/features/records/RecordsScreen.tsx';
import { useRecordsData } from './src/features/records/useRecordsData.ts';
import { MoonlightProvider } from './src/ui/moonlight/theme.tsx';

export default function App() {
  const [dataEpoch, setDataEpoch] = useState(0);
  if (isNativeTestBuild()) return <SafeAreaProvider><NativeTestScreen /></SafeAreaProvider>;
  return <SafeAreaProvider><MoonlightProvider><AppContent key={dataEpoch} onDataCleared={() => setDataEpoch(value => value + 1)} /></MoonlightProvider></SafeAreaProvider>;
}

function AppContent({ onDataCleared }: { onDataCleared: () => void }) {
  const { fontScale } = useWindowDimensions();
  const { nav, route, navRef, registry, dispatch, push, pop } = useNavigation();

  const { data, home, refresh, lifetime, metadataRefreshFailed } = useLocalSnapshot();
  const { planning, homeRecordDates, dateFloorSources, dashboard, keyState, failedCount, meals, mealCount } = data;
  const { date: homeDate, calendar: homeCalendar, setCalendar: setHomeCalendar, select: selectSnapshotDate } = home;
  const { deps, ready, initError, retryInit } = useAppBoot({ dispatch, refresh });

  const selectHomeDate = (date: string) => {
    if (deps) selectSnapshotDate(deps, date);
  };
  const today = deps ? computeStatisticsDate(deps.now(), deps.tzOffsetMin()) : null;
  const recordsDate = route.name === 'records' ? route.date ?? today : null;
  const recordsData = useRecordsData(deps, {
    enabled: !!deps && !!recordsDate && !!today,
    date: recordsDate,
    today,
  });
  const refreshRecordsAll = recordsData.refreshAll;
  const refreshRecords = recordsData.refreshData;
  const refreshRecordsAfterMealChange = recordsData.mealChanged;
  // 补记与修改日期共用的下限：计划/档案/最早记录与「今天减 7 天」取更早者。
  const minSelectableDate = (day: string) => selectableMinDate({ sourceTimestamps: dateFloorSources,
    recordDates: [...homeRecordDates, ...recordsData.dates], today: day, tzOffsetMin: deps?.tzOffsetMin() ?? 0 });

  const { detail, setDetail, detailError, detailWarning, setDetailAttempt, bumpDetailEpoch,
    consent: { value: photoConsent, ref: photoConsentRef, clear: clearConsent } } =
    useMealDetail(deps, route.name === 'meal' ? route.mealId : null);
  const { runQueue, running, lastRun, jsonMode, setJsonMode, timeoutSec, setTimeoutSec, cancelRun } =
    useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch });

  // 唯一的系统返回键处理：拦截器 → 上一页 → 根页时交给系统退出
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const r = resolveBack(navRef.current, registry.dispatch());
      if (r === 'pop') dispatch({ type: 'pop' });
      return r !== 'exit';
    });
    return () => sub.remove();
  }, [registry, dispatch, navRef]);

  const { online } = useAppLifecycle({ deps, navRef, refresh, refreshRecordsAll, runQueue, running, bumpDetailEpoch });

  useEffect(() => { if (deps && route.name === 'home') void refresh(deps); }, [deps, fontScale, refresh, route.name]);

  const { state: photo, actions: photoActions } = usePhotoCapture({
    deps, nav, navRef, dispatch, push, refresh, refreshRecordsAfterMealChange, bumpDetailEpoch,
    runQueue, keyState, recordsDate, minSelectableDate, photoConsentRef, clearConsent, lifetime,
  });
  const { resultMealId, pending, albumBackfill, retakeTo, cameraFrom, cameraPhoto, cameraSource, cameraStage, submitting, submitMsg } = photo;
  const { pick, save, clearResult } = photoActions;

  if (initError || !deps || !ready) return <StartupFallback initError={initError} onRetry={retryInit} />;

  const openMe = (row: MeRow) => {
    if (row === 'internal') { runInternalOnly(isInternalBuild(), () => push({ name: 'internal' }), () => logger.warn('internal.blocked')); return; }
    const target = ME_ROUTES[row];
    // 未实现的入口在入口表里显式为 null；记一笔日志，不要静默吞掉点击。
    if (!target) { logger.warn('me.row_without_screen', { row }); return; }
    push(target);
  };
  const homeScreen = <MoonlightHome homeDate={resolveHomeDate(homeDate, today ?? '')} today={today ?? ''} recordDates={homeRecordDates}
    onSelectDate={selectHomeDate} onOpenCalendar={() => setHomeCalendar(true)} state={dashboard} hasKey={keyState.hasKey} pauseReason={keyState.pauseReason}
    toUri={deps.files.toUri} planning={planning} onReload={() => { void refresh(deps); }} onOpenHealth={() => push({ name: 'health', onboarding: false })} onRecords={() => push({ name: 'records', date: null })}
    onOpenMeal={(id) => {clearResult(); push({ name: 'meal', mealId: id });}} />;
  let screen: ReactNode;
  switch (route.name) {
    case 'welcome':
      screen = <WelcomeScreen onStart={() => push({ name: 'health', onboarding: true })} onPrivacy={() => push({ name: 'privacy' })} />; break;
    case 'health':
      screen = <HealthProfileScreen key={`health-${route.onboarding}`} db={deps.db} now={deps.now} newId={deps.newId} onboarding={route.onboarding} initialStep={route.step}
        onExit={async () => { await refresh(deps); if (route.onboarding) dispatch({ type: 'reset', stack: [{ name: 'home' }] }); else pop(); }} />; break;
    case 'privacy': screen = <PrivacyScreen onBack={pop} />; break;
    case 'settings': screen = <SettingsScreen rows={meRows(isInternalBuild())} keyStatus={keyState.kind} onBack={pop} onOpen={openMe} onClearData={async () => { await clearAllData(deps); onDataCleared(); }} />; break;
    case 'me': screen = <MeScreen onSettings={() => push({ name: 'settings' })} planning={planning} now={deps.now()} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onOpen={openMe} />; break;
    case 'aiKey':
      screen = <AiKeyScreen deps={deps} failedCount={failedCount} onBack={pop} onPrivacy={() => push({ name: 'privacy' })}
        onChanged={() => { void refresh(deps); }} onStartQueue={() => { void runQueue(deps, 'key_verified'); }} />; break;
    case 'records':
      screen = <RecordsScreen date={recordsDate ?? today ?? ''} today={today ?? ''} data={recordsData.date === recordsDate ? recordsData.data : null}
        loading={!recordsData.date || recordsData.date !== recordsDate || recordsData.loading} error={recordsData.date === recordsDate && recordsData.error} recordDates={recordsData.dates} hasKey={keyState.hasKey} keyPaused={!!keyState.pauseReason}
        toUri={deps.files.toUri} onBack={pop} onReload={() => { void refreshRecordsAll(); }} onOpenMeal={(id) => {clearResult(); push({ name: 'meal', mealId: id });}}
        onSelectDate={(d) => dispatch({ type: 'replaceTop', route: { name: 'records', date: d } })} onLibrary={() => { void pick('library', 'records', true); }}
        onDeleteMeals={async (ids) => {
          // 逐条走单条删除（软删除、取消任务、删照片），但并发发起：每条都要等自己的文件删除，
          // 串行会让总耗时随选中条数线性叠加。某条失败不影响其余，失败项返回给界面保持选中可重试。
          // 不用「一个大事务」合并，是因为那会把「部分成功」变成「全有或全无」，与界面语义冲突。
          const settled = await Promise.allSettled(ids.map((id) => deleteMeal(deps, id)));
          const failed: string[] = [];
          settled.forEach((result, index) => {
            const id = ids[index]!;
            if (result.status === 'rejected') { failed.push(id); return; }
            if (photoConsentRef.current?.mealId === id) clearConsent();
            dispatch({ type: 'closeMeal', mealId: id });
          });
          if (failed.length) logger.warn('meal.batch_delete_partial', { failed: failed.length, total: ids.length });
          await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]).catch(() => undefined);
          return failed;
        }} />; break;
    case 'meal': {
      const d = detail?.mealId === route.mealId ? detail : null;
      const path = d?.meal?.photoPath ?? (d?.record?.photo_status === 'local_saved' ? d.record.relative_path : null);
      screen = <MealResultScreen detailLoading={!d && detailError?.mealId !== route.mealId} detailError={detailError?.mealId === route.mealId ? detailError.message : null} detailWarning={detailWarning} onReloadDetail={() => setDetailAttempt(n => n + 1)} photos={d?.photos.map(p => ({ id: p.id, uri: deps.files.toUri(p.relative_path), available: p.status === 'local_saved' }))}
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
        }} />; break;
    }
    case 'internal':
      screen = isInternalBuild() ? <InternalDiagnosticsScreen deps={deps} meals={meals} mealCount={mealCount} online={online} running={running} lastRun={lastRun}
        jsonMode={jsonMode} setJsonMode={setJsonMode} timeoutSec={timeoutSec} setTimeoutSec={setTimeoutSec}
        pendingUri={pending?.from === 'internal' ? pending.input.sourceUri : null} submitting={submitting} submitMsg={submitMsg}
        onRunQueue={() => { void runQueue(deps, 'manual'); }} onCancelRun={cancelRun} onRefresh={() => { void refresh(deps); }}
        onBack={pop} onPick={() => { void pick('library', 'internal'); }} onSubmitTimes={(n) => { void save(n); }} />
        : <MeScreen onSettings={() => push({ name: 'settings' })} planning={planning} now={deps.now()} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onOpen={openMe} />; break;
    case 'exercise': screen = <ExerciseScreen />; break;
    case 'home':
    default:
      screen = homeScreen;
  }
  return <BackProvider registry={registry}>
    <StatusBar style="dark" />
    <View style={{ flex: 1 }}>{screen}</View>
    {TAB_ROUTES.includes(route.name) ? <OreaTabs active={route.name as OreaTab}
      onSelect={(tab) => { const next: Route = tab === 'records' ? { name: 'records', date: null } : { name: tab }; dispatch({ type: 'reset', stack: tab === 'home' ? [next] : [{ name: 'home' }, next] }); }}
      onPickSource={(source) => pick(source, route.name === 'records' ? 'records' : 'home')} /> : null}
    {homeCalendar && today ? <DatePickerSheet visible selected={resolveHomeDate(homeDate, today)} today={today}
      recordDates={new Set(homeRecordDates)}
      onClose={() => setHomeCalendar(false)} onPick={selectHomeDate} /> : null}
    {albumBackfill && today ? <DatePickerSheet visible selected={today} today={today} recordDates={new Set(recordsData.dates)}
      onClose={photoActions.closeBackfill} onPick={() => undefined}
      backfill={{ minDate: minSelectableDate(today), onConfirm: photoActions.confirmBackfill }} /> : null}
    {cameraFrom ? <MealCameraScreen backfilledAt={pending?.backfilledAt} retakeTo={retakeTo} appendMode={!!pending?.mealId} uri={cameraPhoto} stage={cameraStage} source={cameraSource}
      hasKey={keyState.hasKey} verified={keyState.kind === 'verified' && !keyState.pauseReason} message={submitMsg}
      onCapture={photoActions.capture} onLibrary={photoActions.pickFromCamera}
      onClose={photoActions.closeCamera} onCancelReview={photoActions.cancelReview}
      onRecognize={photoActions.recognize} onSaveLocal={photoActions.saveLocal}
      onAiKey={photoActions.openAiKey} /> : null}
  </BackProvider>;
}
