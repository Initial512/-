import { PREVIEW_FEATURES } from './src/config/previewFeatures.ts';
import { WeightTrendScreen } from './src/features/weight/WeightTrendScreen.tsx';
import { buildWeightTrendData } from './src/features/preview/mockWeightData.ts';
import { selectPhotoSource } from './src/features/meals/photoSourceFlow.ts';
import { NativeTestScreen } from './src/features/nativeTest/NativeTestScreen.tsx';
import { isNativeTestBuild } from './src/infrastructure/deepseek/transportGate.ts';
/**
 * App 组合根（Round 4 Wave 1）。
 * - 页面用集中管理的返回栈（src/app/navigation/stack.ts），只有这里注册一次系统返回键。
 * - 对话框和 sheet 是 RN Modal，自己处理返回键；页面里展开的面板通过 useBackInterceptor 拦截。
 * - 入口跟着真实功能走（featureFlags.ts）；调试功能只在内部测试版。
 */
import * as ImagePicker from 'expo-image-picker';
import * as Network from 'expo-network';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, BackHandler, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { AppDeps } from './src/application/deps.ts';
import { runPendingJobs, type RunSummary } from './src/application/jobRunner.ts';
import { deleteMeal, startupRecovery } from './src/application/keyAndMaintenance.ts';
import type { KeyStatusKind } from './src/application/keySetup.ts';
import { submitPhoto, type SubmitPhotoInput } from './src/application/submitPhoto.ts';
import { withKeyGate } from './src/application/keyGate.ts';
import { createAppDeps } from './src/bootstrap/composition.ts';
import { isInternalBuild, meRows, runInternalOnly, WAVE1_FEATURES, type MeRow } from './src/app/featureFlags.ts';
import { BackProvider, createBackRegistry } from './src/app/navigation/BackContext.tsx';
import { shouldShowWelcome } from './src/app/startup.ts';
import { createLocalReader, retryLocal } from './src/app/localRecovery.ts';
import { loadLocalSnapshot, type LocalSnapshot } from './src/app/localSnapshot.ts';
import { createQueueTriggers } from './src/app/queueTriggers.ts';
import { currentRoute, initialNav, navReducer, resolveBack, type Route } from './src/app/navigation/stack.ts';
import type { DashboardData, DashboardMeal } from './src/domain/dashboard/dashboard.ts';
import { addDays } from './src/domain/time/display.ts';
import { computeStatisticsDate } from './src/domain/time/statisticsDate.ts';
import { logger } from './src/infrastructure/logging/logger.ts';
import { loadDashboard } from './src/infrastructure/persistence/dashboardRepository.ts';
import { loadPlanningState, type PlanningState } from './src/infrastructure/persistence/healthRepository.ts';
import {
  authorizeJobs, countMealPhotos, countMeals, findMealRecord, listRecordDates, type MealListRow,
} from './src/infrastructure/persistence/mealRepository.ts';

import type { DashboardState } from './src/features/dashboard/dashboardState.ts';
import { MoonlightHome } from './src/features/dashboard/MoonlightHome.tsx';
import { HealthProfileScreen } from './src/features/health/HealthProfileScreen.tsx';
import { InternalDiagnosticsScreen } from './src/features/internal/InternalDiagnosticsScreen.tsx';
import { OreaTabs, type OreaTab } from './src/ui/oura/OreaTabs.tsx';
import { ExerciseScreen } from './src/features/dashboard/ExerciseScreen.tsx';
import { MealResultScreen } from './src/features/meals/MealResultScreen.tsx';
import { PhotoDraftSheet } from './src/features/meals/PhotoDraftSheet.tsx';
import { AiKeyScreen } from './src/features/me/AiKeyScreen.tsx';
import { MeScreen, PrivacyScreen, WelcomeScreen } from './src/features/me/StaticScreens.tsx';
import { RecordsScreen } from './src/features/records/RecordsScreen.tsx';
import { MoonlightProvider } from './src/ui/moonlight/theme.tsx';

type Pending = { input: SubmitPhotoInput; source: 'camera' | 'library'; from: 'home' | 'records' | 'internal' };
type Detail = { mealId: string; meal: DashboardMeal | null; record: MealListRow | null; photoCount: number; consentMatches: boolean };
type KeyState = { kind: KeyStatusKind | 'loading' | 'error'; hasKey: boolean | null; pauseReason: string | null };
let coldStartScheduled = false;

export default function App() {
  if (isNativeTestBuild()) return <SafeAreaProvider><NativeTestScreen /></SafeAreaProvider>;
  return <SafeAreaProvider><MoonlightProvider><AppContent /></MoonlightProvider></SafeAreaProvider>;
}

function AppContent() {
  const { fontScale } = useWindowDimensions();
  const registry = useMemo(() => createBackRegistry(), []);
  const [nav, dispatch] = useReducer(navReducer, initialNav());
  const navRef = useRef(nav);
  useEffect(() => { navRef.current = nav; }, [nav]);
  const route = currentRoute(nav);

  const [deps, setDeps] = useState<AppDeps | null>(null);
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initAttempt, setInitAttempt] = useState(0);
  const [planning, setPlanning] = useState<PlanningState | null>(null);
  const [dashboard, setDashboard] = useState<DashboardState>({ kind: 'loading' });
  const [keyState, setKeyState] = useState<KeyState>({ kind: 'loading', hasKey: null, pauseReason: null });
  const keyStateRef = useRef<KeyState>({ kind: 'loading', hasKey: null, pauseReason: null });
  const [failedCount, setFailedCount] = useState(0);
  const [version, setVersion] = useState(0);
  const alive = useRef(false);
  const lifecycle = useRef(0);
  const localReadInProgress = useRef(false);
  const localReadTicket = useRef(0);
  const readerRef = useRef<ReturnType<typeof createLocalReader<AppDeps, LocalSnapshot>> | null>(null);

  const [records, setRecords] = useState<{ date: string; data: DashboardData | null; loading: boolean; error: boolean; dates: string[] } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);

  // 内部诊断用
  const [meals, setMeals] = useState<MealListRow[]>([]);
  const [mealCount, setMealCount] = useState(0);
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<RunSummary | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [jsonMode, setJsonMode] = useState(false);
  const [timeoutSec, setTimeoutSec] = useState<number>(60);
  const abortRef = useRef<AbortController | null>(null);
  const optsRef = useRef({ jsonMode, timeoutSec });
  useEffect(() => { optsRef.current = { jsonMode, timeoutSec }; }, [jsonMode, timeoutSec]);

  const today = deps ? computeStatisticsDate(deps.now(), deps.tzOffsetMin()) : null;

  const refresh = useCallback((d: AppDeps) => {
    const reader = readerRef.current;
    if (!reader) return Promise.resolve();
    const ticket = ++localReadTicket.current;
    localReadInProgress.current = true;
    return reader.request(d).finally(() => { if (localReadTicket.current === ticket) localReadInProgress.current = false; });
  }, []);

  // 本机数据与 Key 独立读取；短暂失败时只重试本机读取，不调用 AI 队列。
  useEffect(() => {
    alive.current = true;
    lifecycle.current += 1;
    const reader = createLocalReader<AppDeps, LocalSnapshot>({
      load: (d) => loadLocalSnapshot(d, isInternalBuild()),
      publish: (snapshot) => {
        setPlanning(snapshot.plan.status === 'fulfilled' ? snapshot.plan.value : null);
        setDashboard(snapshot.dashboard.status === 'fulfilled' ? { kind: 'ready', data: snapshot.dashboard.value } : { kind: 'error' });
        const nextKey: KeyState = snapshot.key.status === 'fulfilled'
          ? { kind: snapshot.key.value.kind, hasKey: snapshot.key.value.kind !== 'none', pauseReason: snapshot.key.value.pauseReason }
          : { kind: 'error', hasKey: null, pauseReason: null };
        keyStateRef.current = nextKey;
        setKeyState(nextKey);
        if (snapshot.failed.status === 'fulfilled') setFailedCount(snapshot.failed.value);
        if (snapshot.internal.status === 'fulfilled' && snapshot.internal.value) { setMeals(snapshot.internal.value[0]); setMealCount(snapshot.internal.value[1]); }
        if (snapshot.dashboard.status === 'rejected' || snapshot.key.status === 'rejected') logger.error('dashboard.load_failed', {});
        setVersion((v) => v + 1);
      },
      onError: () => { const unavailable: KeyState = { kind: 'error', hasKey: null, pauseReason: null }; keyStateRef.current = unavailable; setDashboard({ kind: 'error' }); setKeyState(unavailable); logger.error('dashboard.load_failed', {}); },
    });
    readerRef.current = reader;
    return () => { alive.current = false; lifecycle.current += 1; reader.dispose(); if (readerRef.current === reader) readerRef.current = null; };
  }, []);

  const runQueue = useCallback(async (d: AppDeps, trigger: string) => {
    if (!alive.current) return;
    const startedIn = lifecycle.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    logger.info('queue.run', { trigger });
    try {
      const result = await runPendingJobs(d, { trigger, signal: controller.signal, jsonMode: optsRef.current.jsonMode, timeoutMs: optsRef.current.timeoutSec * 1000 });
      if (alive.current && lifecycle.current === startedIn) setLastRun(result);
    } catch (e) {
      logger.error('queue.run_crashed', { message: e instanceof Error ? e.message : 'unknown' });
    } finally {
      abortRef.current = null;
      if (alive.current && lifecycle.current === startedIn) { setRunning(false); await refresh(d); }
    }
  }, [refresh]);

  // 启动：打开数据库 → 迁移 → 一致性修复 → 决定首页还是欢迎页；界面恢复只读，不启动收费队列。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await retryLocal(createAppDeps, () => !cancelled);
        if (cancelled) return;
        await startupRecovery(d);
        if (cancelled) return;
        const [planState, count, key] = await retryLocal(() => Promise.all([loadPlanningState(d.db, d.now()).catch(() => null), countMeals(d.db), d.keys.status()]), () => !cancelled);
        if (cancelled) return;
        // W1-13：只有真正的新装才进 W1；覆盖安装的旧用户（有餐食、Key、档案或看过引导）一律回首页
        const firstLaunch = shouldShowWelcome({ planningReadable: !!planState, hasProfile: !!planState?.profile, onboardingSeen: !!planState?.onboardingSeen, mealCount: count, hasKey: key.hasKey });
        dispatch({ type: 'reset', stack: [firstLaunch ? { name: 'welcome' } : { name: 'home' }] });
        setDeps(d);
        await refresh(d);
        if (cancelled) return;
        setReady(true);
      } catch (e) {
        if (!cancelled) setInitError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [refresh, initAttempt]);

  // 唯一的系统返回键处理：拦截器 → 上一页 → 根页时交给系统退出
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const r = resolveBack(navRef.current, registry.dispatch());
      if (r === 'pop') dispatch({ type: 'pop' });
      return r !== 'exit';
    });
    return () => sub.remove();
  }, [registry]);

  // 回到前台 / 网络恢复时补做
  useEffect(() => {
    if (!deps) return;
    let active = true;
    const triggers = createQueueTriggers((trigger) => runQueue(deps, trigger), AppState.currentState ?? 'unknown');
    if (!coldStartScheduled) { coldStartScheduled = true; void triggers.start(); }
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh(deps);
      }
      void triggers.appState(state);
    });
    let wasOnline: boolean | null = null;
    let receivedNetworkEvent = false;
    const netSub = Network.addNetworkStateListener((s) => {
      if (!active) return;
      receivedNetworkEvent = true;
      const nowOnline = s.isConnected === true && s.isInternetReachable !== false;
      setOnline(nowOnline);
      void triggers.network(nowOnline);
      wasOnline = nowOnline;
    });
    Network.getNetworkStateAsync().then((s) => { if (active && !receivedNetworkEvent) { wasOnline = s.isConnected === true && s.isInternetReachable !== false; setOnline(wasOnline); void triggers.network(wasOnline); } }).catch(() => undefined);
    // 前台尽力唤醒到期任务；系统后台不保证运行时间。
    const dueTimer = setInterval(() => { if (AppState.currentState === 'active') void runQueue(deps, 'due_check'); }, 30_000);
    return () => { active = false; clearInterval(dueTimer); appSub.remove(); netSub.remove(); };
  }, [deps, runQueue, refresh]);

  useEffect(() => { if (deps) void refresh(deps); }, [deps, fontScale, refresh]);

  useEffect(() => {
    if (!deps) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(deps); }, running ? 2_000 : 30_000);
    return () => clearInterval(timer);
  }, [deps, refresh, running]);

  // 页面数据：记录页读选中的统计日；详情页按 id 读这一餐所在的统计日
  const recordsDate = route.name === 'records' ? route.date ?? today : route.name === 'aiInsights' ? today : null;
  useEffect(() => {
    if (!deps || !recordsDate || !today) return;
    let active = true;
    void Promise.all([loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), recordsDate), listRecordDates(deps.db, addDays(today, -400), today)])
      .then(([data, dates]) => { if (active) setRecords({ date: recordsDate, data, loading: false, error: false, dates }); })
      .catch(() => { if (active) setRecords((old) => ({ date: recordsDate, data: null, loading: false, error: true, dates: old?.dates ?? [] })); });
    return () => { active = false; };
  }, [deps, recordsDate, today, version]);
  const detailId = route.name === 'meal' ? route.mealId : null;
  useEffect(() => {
    if (!deps || !detailId) return;
    let active = true;
    void (async () => {
      const record = await findMealRecord(deps.db, detailId);
      const data = record ? await loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), record.statistics_date) : null;
      const photoCount = await countMealPhotos(deps.db, detailId);
      const instance = await deps.keys.verifiedInstance();
      if (active) setDetail({ mealId: detailId, record, meal: data?.meals.find((m) => m.id === detailId) ?? null, photoCount, consentMatches: !!instance && record?.consent_key_instance_id === instance });
    })().catch(() => { if (active) setDetail({ mealId: detailId, record: null, meal: null, photoCount: 0, consentMatches: false }); });
    return () => { active = false; };
  }, [deps, detailId, version]);

  if (initError) return <View style={styles.center}>
    <Text style={styles.error}>本地数据库初始化失败，请重试。</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="重试初始化" style={styles.retry} onPress={() => { setInitError(null); setInitAttempt((n) => n + 1); }}><Text>重试初始化</Text></Pressable>
  </View>;
  if (!deps || !ready) return <View style={styles.center}><ActivityIndicator /><Text>正在打开本地数据库…</Text></View>;

  const push = (r: Route) => dispatch({ type: 'push', route: r });
  const pop = () => dispatch({ type: 'pop' });

  const pick = async (source: 'camera' | 'library', from: Pending['from']) => {
    setSubmitMsg(null);
    setPermissionDenied(false);
    try {
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
      const result = await selectPhotoSource(source, {
        requestCameraPermission: async () => (await ImagePicker.requestCameraPermissionsAsync()).granted,
        camera: () => ImagePicker.launchCameraAsync(opts),
        library: () => ImagePicker.launchImageLibraryAsync(opts),
      });
      if (result.kind === 'denied') { setPermissionDenied(true); return; }
      if (result.kind !== 'selected') return;
      const asset = result.asset;
      // 一次拍照 / 选图 = 一个 clientOpId；无论点多少次保存都只生成一条餐食
      setPending({ source, from, input: { clientOpId: deps.newId(), sourceUri: asset.uri, captureSource: source, width: asset.width ?? null, height: asset.height ?? null, capturedAtUtc: null } });
    } catch {
      setSubmitMsg('打开相机或相册失败，请重试。');
      logger.warn('photo.pick_failed', { source });
    }
  };
  const save = async (times = 1, recognize = false) => {
    if (!pending || submitting) return;
    setSubmitting(true);
    try {
      const results = await Promise.all(Array.from({ length: times }, () => submitPhoto(deps, { ...pending.input, recognizeWithConsent: recognize ? true : undefined })));
      const first = results[0];
      if (pending.from === 'internal') {
        setSubmitMsg(`提交 ${times} 次 → 新建 ${results.filter((r) => r.created).length} 条，其余判为重复`);
      } else if (first?.mealId) {
        dispatch({ type: 'openSavedMeal', mealId: first.mealId, from: pending.from === 'records' ? 'records' : 'camera' });
      }
      setPending(null);
      await refresh(deps);
      if (recognize) void runQueue(deps, 'submitted');
    } catch {
      setSubmitMsg('保存失败，照片没有留下，请重试。');
    } finally { setSubmitting(false); }
  };
  const openMe = (row: MeRow) => {
    if (row === 'aiKey') push({ name: 'aiKey' });
    else if (row === 'health') push({ name: 'health', onboarding: false });
    else if (row === 'privacy') push({ name: 'privacy' });
    else if (row === 'internal') runInternalOnly(isInternalBuild(), () => push({ name: 'internal' }), () => logger.warn('internal.blocked'));
  };
  let screen: ReactNode;
  switch (route.name) {
    case 'welcome':
      screen = <WelcomeScreen onStart={() => push({ name: 'health', onboarding: true })} onPrivacy={() => push({ name: 'privacy' })} />; break;
    case 'health':
      screen = <HealthProfileScreen key={`health-${route.onboarding}`} db={deps.db} now={deps.now} newId={deps.newId} onboarding={route.onboarding} initialStep={route.step}
        onExit={async () => { await refresh(deps); if (route.onboarding) dispatch({ type: 'reset', stack: [{ name: 'home' }] }); else pop(); }} />; break;
    case 'weightTrend': screen = PREVIEW_FEATURES.weightTrend ? <WeightTrendScreen data={buildWeightTrendData(planning)} onBack={pop} /> : null; break;
    case 'privacy': screen = <PrivacyScreen onBack={pop} />; break;
    case 'me': screen = <MeScreen rows={meRows(WAVE1_FEATURES, isInternalBuild())} keyStatus={keyState.kind} planning={planning} now={deps.now()} onWeightTrend={PREVIEW_FEATURES.weightTrend ? () => push({name:'weightTrend'}) : undefined} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onBack={pop} onOpen={openMe} />; break;
    case 'aiKey':
      screen = <AiKeyScreen deps={deps} failedCount={failedCount} onBack={pop} onPrivacy={() => push({ name: 'privacy' })}
        onChanged={() => { void refresh(deps); }} onStartQueue={() => { void runQueue(deps, 'key_verified'); }} />; break;
    case 'aiInsights':
    case 'records':
      screen = <RecordsScreen date={recordsDate ?? today ?? ''} today={today ?? ''} data={records?.date === recordsDate ? records.data : null}
        loading={!records || records.date !== recordsDate} error={records?.date === recordsDate && records.error} recordDates={records?.dates ?? []} hasKey={keyState.hasKey} keyPaused={!!keyState.pauseReason}
        toUri={deps.files.toUri} onAiKey={() => push({ name: 'aiKey' })} onBack={pop} onReload={() => { void refresh(deps); }} onOpenMeal={(id) => push({ name: 'meal', mealId: id })}
        onSelectDate={(d) => dispatch({ type: 'replaceTop', route: { name: 'records', date: d } })} onLibrary={() => { void pick('library', 'records'); }} />; break;
    case 'meal': {
      const d = detail?.mealId === route.mealId ? detail : null;
      const path = d?.meal?.photoPath ?? (d?.record?.photo_status === 'local_saved' ? d.record.relative_path : null);
      screen = <MealResultScreen key={route.mealId} meal={d?.meal ?? null} record={d?.record ?? null} refreshingError={dashboard.kind === 'error'}
        hasKey={keyState.hasKey} pauseReason={keyState.pauseReason ?? (keyState.kind !== 'verified' && keyState.hasKey ? 'unverified' : null)} running={running} photoUri={path ? deps.files.toUri(path) : null}
        photoCount={d?.photoCount ?? 1} consentMatches={d?.consentMatches ?? false} features={WAVE1_FEATURES} onBack={pop} onRefresh={() => { void refresh(deps); }}
        onAiKey={() => push({ name: 'aiKey' })} onRetake={() => { void pick('camera', 'home'); }}
        onConfirmDelete={async () => {
          try { await deleteMeal(deps, route.mealId); dispatch({ type: 'closeMeal', mealId: route.mealId }); await refresh(deps); return true; }
          catch { await refresh(deps); return false; }
        }}
        onRetry={async () => {
          const record = d?.record;
          if (!record || running) return;
          const requeued = await withKeyGate(async () => {
            const instance = await deps.keys.verifiedInstance();
            if (!instance) throw new Error('请先重新测试 Key');
            return authorizeJobs(deps.db, [record.job_id], instance, deps.now(), 'manual');
          });
          await refresh(deps);
          if (requeued) void runQueue(deps, 'manual');
        }} />; break;
    }
    case 'internal':
      screen = isInternalBuild() ? <InternalDiagnosticsScreen deps={deps} meals={meals} mealCount={mealCount} online={online} running={running} lastRun={lastRun}
        jsonMode={jsonMode} setJsonMode={setJsonMode} timeoutSec={timeoutSec} setTimeoutSec={setTimeoutSec}
        pendingUri={pending?.from === 'internal' ? pending.input.sourceUri : null} submitting={submitting} submitMsg={submitMsg}
        onRunQueue={() => { void runQueue(deps, 'manual'); }} onCancelRun={() => abortRef.current?.abort()} onRefresh={() => { void refresh(deps); }}
        onBack={pop} onPick={() => { void pick('library', 'internal'); }} onSubmitTimes={(n) => { void save(n); }} />
        : <MeScreen rows={meRows(WAVE1_FEATURES, false)} keyStatus={keyState.kind} planning={planning} now={deps.now()} onWeightTrend={PREVIEW_FEATURES.weightTrend ? () => push({name:'weightTrend'}) : undefined} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onBack={pop} onOpen={openMe} />; break;
    case 'exercise': screen = <ExerciseScreen />; break;
    case 'home':
    default:
      screen = <MoonlightHome state={dashboard} online={online} hasKey={keyState.hasKey} keyReadError={keyState.kind === 'error'} pauseReason={keyState.pauseReason} features={WAVE1_FEATURES}
        toUri={deps.files.toUri} planning={planning} onPickSource={(source) => pick(source, 'home')} onRecords={() => push({ name: 'records', date: null })}
        onMe={() => push({ name: 'me' })} onAi={() => push({ name: 'aiInsights' })} onAiKey={() => push({ name: 'aiKey' })} onHealth={() => push({ name: 'health', onboarding: false })}
        onRefresh={() => { void refresh(deps); }} onOpenMeal={(id) => push({ name: 'meal', mealId: id })} />;
  }
  const showDraft = !!pending && pending.from !== 'internal';
  return <BackProvider registry={registry}>
    <StatusBar style="dark" />
    <View style={{ flex: 1 }}>{screen}</View>
    {(['home', 'records', 'aiInsights', 'exercise', 'me'] as string[]).includes(route.name) ? <OreaTabs active={(route.name === 'aiInsights' ? 'records' : route.name) as OreaTab}
      onSelect={(tab) => { const next: Route = tab === 'records' ? { name: 'records', date: null } : { name: tab }; dispatch({ type: 'reset', stack: tab === 'home' ? [next] : [{ name: 'home' }, next] }); }}
      onPickSource={(source) => pick(source, route.name === 'records' || route.name === 'aiInsights' ? 'records' : 'home')} /> : null}
    {showDraft || permissionDenied ? <PhotoDraftSheet uri={showDraft ? pending!.input.sourceUri : null} source={pending?.source ?? 'camera'} permissionDenied={permissionDenied}
      hasKey={keyState.hasKey} keyPaused={!!keyState.pauseReason || keyState.kind !== 'verified'} message={submitMsg} saving={submitting}
      onSave={() => { void save(1); }} onSaveAndRecognize={() => { void save(1, true); }} onRetake={() => { const p = pending; setPending(null); if (p) void pick(p.source, p.from); }}
      onClose={() => { if (!submitting) { setPending(null); setPermissionDenied(false); setSubmitMsg(null); } }}
      onOpenSettings={() => { setPermissionDenied(false); void Linking.openSettings(); }} /> : null}
  </BackProvider>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  error: { color: '#9F303B' },
  retry: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1, borderRadius: 24 },
});
