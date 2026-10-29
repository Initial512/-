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
import { ActivityIndicator, AppState, BackHandler, Linking, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { AppDeps } from './src/application/deps.ts';
import { runPendingJobs, type RunSummary } from './src/application/jobRunner.ts';
import { deleteMeal, startupRecovery } from './src/application/keyAndMaintenance.ts';
import { readKeyStatus, type KeyStatusKind } from './src/application/keySetup.ts';
import { submitPhoto, type SubmitPhotoInput } from './src/application/submitPhoto.ts';
import { createAppDeps } from './src/bootstrap/composition.ts';
import { isInternalBuild, meRows, runInternalOnly, WAVE1_FEATURES, type MeRow } from './src/app/featureFlags.ts';
import { BackProvider, createBackRegistry } from './src/app/navigation/BackContext.tsx';
import { shouldShowWelcome } from './src/app/startup.ts';
import { currentRoute, initialNav, navReducer, resolveBack, type Route } from './src/app/navigation/stack.ts';
import type { DashboardData, DashboardMeal } from './src/domain/dashboard/dashboard.ts';
import { addDays } from './src/domain/time/display.ts';
import { computeStatisticsDate } from './src/domain/time/statisticsDate.ts';
import { logger } from './src/infrastructure/logging/logger.ts';
import { loadDashboard } from './src/infrastructure/persistence/dashboardRepository.ts';
import { loadPlanningState, type PlanningState } from './src/infrastructure/persistence/healthRepository.ts';
import {
  countFailedRecognition, countMealPhotos, countMeals, findMealRecord, listActiveMeals, listRecordDates, requeueFailedJob, type MealListRow,
} from './src/infrastructure/persistence/mealRepository.ts';

import type { DashboardState } from './src/features/dashboard/dashboardState.ts';
import { MoonlightHome } from './src/features/dashboard/MoonlightHome.tsx';
import { HealthProfileScreen } from './src/features/health/HealthProfileScreen.tsx';
import { InternalDiagnosticsScreen } from './src/features/internal/InternalDiagnosticsScreen.tsx';
import { MealResultScreen } from './src/features/meals/MealResultScreen.tsx';
import { PhotoDraftSheet } from './src/features/meals/PhotoDraftSheet.tsx';
import { AiKeyScreen } from './src/features/me/AiKeyScreen.tsx';
import { MeScreen, PrivacyScreen, WelcomeScreen } from './src/features/me/StaticScreens.tsx';
import { RecordsScreen } from './src/features/records/RecordsScreen.tsx';
import { MoonlightProvider } from './src/ui/moonlight/theme.tsx';

type Pending = { input: SubmitPhotoInput; source: 'camera' | 'library'; from: 'home' | 'records' | 'internal' };
type Detail = { mealId: string; meal: DashboardMeal | null; record: MealListRow | null; photoCount: number };
type KeyState = { kind: KeyStatusKind; hasKey: boolean; pauseReason: string | null };

export default function App() {
  return <SafeAreaProvider><MoonlightProvider><AppContent /></MoonlightProvider></SafeAreaProvider>;
}

function AppContent() {
  const dark = useColorScheme() === 'dark';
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
  const [keyState, setKeyState] = useState<KeyState>({ kind: 'none', hasKey: false, pauseReason: null });
  const [failedCount, setFailedCount] = useState(0);
  const [version, setVersion] = useState(0);
  const refreshSeq = useRef(0);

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

  const refresh = useCallback(async (d: AppDeps) => {
    const seq = ++refreshSeq.current;
    try {
      const [planState, data, k, failed] = await Promise.all([
        loadPlanningState(d.db, d.now()).catch(() => null), loadDashboard(d.db, d.now(), d.tzOffsetMin()), readKeyStatus(d), countFailedRecognition(d.db)]);
      const internal = isInternalBuild() ? await Promise.all([listActiveMeals(d.db), countMeals(d.db)]) : null;
      if (seq !== refreshSeq.current) return;
      setPlanning(planState);
      setDashboard({ kind: 'ready', data });
      setKeyState({ kind: k.kind, hasKey: k.kind !== 'none', pauseReason: k.pauseReason });
      setFailedCount(failed);
      if (internal) { setMeals(internal[0]); setMealCount(internal[1]); }
    } catch {
      if (seq === refreshSeq.current) { setDashboard({ kind: 'error' }); setPlanning(null); }
      logger.error('dashboard.load_failed', {});
    }
    setVersion((v) => v + 1);
  }, []);

  const runQueue = useCallback(async (d: AppDeps, trigger: string) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    logger.info('queue.run', { trigger });
    try {
      setLastRun(await runPendingJobs(d, { signal: controller.signal, jsonMode: optsRef.current.jsonMode, timeoutMs: optsRef.current.timeoutSec * 1000 }));
    } catch (e) {
      logger.error('queue.run_crashed', { message: e instanceof Error ? e.message : 'unknown' });
    } finally {
      abortRef.current = null;
      setRunning(false);
      await refresh(d);
    }
  }, [refresh]);

  // 启动：打开数据库 → 迁移 → 一致性修复 → 决定首页还是欢迎页 → 补做队列（队列只在有 Key 且没暂停时发请求）
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await createAppDeps();
        if (cancelled) return;
        await startupRecovery(d);
        const [planState, count, key] = await Promise.all([loadPlanningState(d.db, d.now()).catch(() => null), countMeals(d.db), d.keys.status()]);
        // W1-13：只有真正的新装才进 W1；覆盖安装的旧用户（有餐食、Key、档案或看过引导）一律回首页
        const firstLaunch = shouldShowWelcome({ planningReadable: !!planState, hasProfile: !!planState?.profile, onboardingSeen: !!planState?.onboardingSeen, mealCount: count, hasKey: key.hasKey });
        dispatch({ type: 'reset', stack: [firstLaunch ? { name: 'welcome' } : { name: 'home' }] });
        setDeps(d);
        await refresh(d);
        setReady(true);
        void runQueue(d, 'app_start');
      } catch (e) {
        setInitError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [refresh, runQueue, initAttempt]);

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
    const appSub = AppState.addEventListener('change', (state) => { if (state === 'active') void runQueue(deps, 'app_resume'); });
    let wasOnline: boolean | null = null;
    const netSub = Network.addNetworkStateListener((s) => {
      const nowOnline = s.isConnected === true && s.isInternetReachable !== false;
      setOnline(nowOnline);
      if (nowOnline && wasOnline === false) void runQueue(deps, 'network_restored');
      wasOnline = nowOnline;
    });
    Network.getNetworkStateAsync().then((s) => { wasOnline = s.isConnected === true && s.isInternetReachable !== false; setOnline(wasOnline); }).catch(() => undefined);
    return () => { appSub.remove(); netSub.remove(); };
  }, [deps, runQueue]);

  useEffect(() => {
    if (!deps) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(deps); }, running ? 2_000 : 30_000);
    return () => clearInterval(timer);
  }, [deps, refresh, running]);

  // 页面数据：记录页读选中的统计日；详情页按 id 读这一餐所在的统计日
  const recordsDate = route.name === 'records' ? route.date ?? today : null;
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
      if (active) setDetail({ mealId: detailId, record, meal: data?.meals.find((m) => m.id === detailId) ?? null, photoCount });
    })().catch(() => { if (active) setDetail({ mealId: detailId, record: null, meal: null, photoCount: 0 }); });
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
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { setPermissionDenied(true); return; }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
      const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = res.canceled ? undefined : res.assets[0];
      if (!asset) return;
      // 一次拍照 / 选图 = 一个 clientOpId；无论点多少次保存都只生成一条餐食
      setPending({ source, from, input: { clientOpId: deps.newId(), sourceUri: asset.uri, captureSource: source, width: asset.width ?? null, height: asset.height ?? null, capturedAtUtc: null } });
    } catch {
      setSubmitMsg('打开相机或相册失败，请重试。');
      logger.warn('photo.pick_failed', { source });
    }
  };
  const save = async (times = 1) => {
    if (!pending || submitting) return;
    setSubmitting(true);
    try {
      const results = await Promise.all(Array.from({ length: times }, () => submitPhoto(deps, pending.input)));
      const first = results[0];
      if (pending.from === 'internal') {
        setSubmitMsg(`提交 ${times} 次 → 新建 ${results.filter((r) => r.created).length} 条，其余判为重复`);
      } else if (first?.mealId) {
        dispatch({ type: 'openSavedMeal', mealId: first.mealId, from: pending.from === 'records' ? 'records' : 'camera' });
      }
      setPending(null);
      await refresh(deps);
      void runQueue(deps, 'submitted');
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
      screen = <HealthProfileScreen key={`health-${route.onboarding}`} db={deps.db} now={deps.now} newId={deps.newId} onboarding={route.onboarding}
        onExit={async () => { await refresh(deps); if (route.onboarding) dispatch({ type: 'reset', stack: [{ name: 'home' }] }); else pop(); }} />; break;
    case 'privacy': screen = <PrivacyScreen onBack={pop} />; break;
    case 'me': screen = <MeScreen rows={meRows(WAVE1_FEATURES, isInternalBuild())} keyStatus={keyState.kind} onBack={pop} onOpen={openMe} />; break;
    case 'aiKey':
      screen = <AiKeyScreen deps={deps} failedCount={failedCount} onBack={pop} onPrivacy={() => push({ name: 'privacy' })}
        onChanged={() => { void refresh(deps); }} onStartQueue={() => { void runQueue(deps, 'key_verified'); }} />; break;
    case 'records':
      screen = <RecordsScreen date={recordsDate ?? today ?? ''} today={today ?? ''} data={records?.date === recordsDate ? records.data : null}
        loading={!records || records.date !== recordsDate} error={records?.date === recordsDate && records.error} recordDates={records?.dates ?? []} hasKey={keyState.hasKey} keyPaused={!!keyState.pauseReason}
        toUri={deps.files.toUri} onBack={pop} onReload={() => { void refresh(deps); }} onOpenMeal={(id) => push({ name: 'meal', mealId: id })}
        onSelectDate={(d) => dispatch({ type: 'replaceTop', route: { name: 'records', date: d } })} onLibrary={() => { void pick('library', 'records'); }} />; break;
    case 'meal': {
      const d = detail?.mealId === route.mealId ? detail : null;
      const path = d?.meal?.photoPath ?? (d?.record?.photo_status === 'local_saved' ? d.record.relative_path : null);
      screen = <MealResultScreen key={route.mealId} meal={d?.meal ?? null} record={d?.record ?? null} refreshingError={dashboard.kind === 'error'}
        hasKey={keyState.hasKey} pauseReason={keyState.pauseReason} running={running} photoUri={path ? deps.files.toUri(path) : null}
        photoCount={d?.photoCount ?? 1} features={WAVE1_FEATURES} onBack={pop} onRefresh={() => { void refresh(deps); }}
        onAiKey={() => push({ name: 'aiKey' })} onRetake={() => { void pick('camera', 'home'); }}
        onConfirmDelete={async () => {
          try { await deleteMeal(deps, route.mealId); dispatch({ type: 'closeMeal', mealId: route.mealId }); await refresh(deps); return true; }
          catch { await refresh(deps); return false; }
        }}
        onRetry={async () => {
          const record = d?.record;
          if (!record || running) return;
          const requeued = await requeueFailedJob(deps.db, record.job_id, deps.now());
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
        : <MeScreen rows={meRows(WAVE1_FEATURES, false)} keyStatus={keyState.kind} onBack={pop} onOpen={openMe} />; break;
    case 'home':
    default:
      screen = <MoonlightHome state={dashboard} online={online} hasKey={keyState.hasKey} pauseReason={keyState.pauseReason} features={WAVE1_FEATURES}
        toUri={deps.files.toUri} planning={planning} onCamera={() => { void pick('camera', 'home'); }} onRecords={() => push({ name: 'records', date: null })}
        onMe={() => push({ name: 'me' })} onAiKey={() => push({ name: 'aiKey' })} onHealth={() => push({ name: 'health', onboarding: false })}
        onRefresh={() => { void refresh(deps); }} onOpenMeal={(id) => push({ name: 'meal', mealId: id })} />;
  }
  const showDraft = !!pending && pending.from !== 'internal';
  return <BackProvider registry={registry}>
    <StatusBar style={dark ? 'light' : 'dark'} />
    {screen}
    {showDraft || permissionDenied ? <PhotoDraftSheet uri={showDraft ? pending!.input.sourceUri : null} source={pending?.source ?? 'camera'} permissionDenied={permissionDenied}
      hasKey={keyState.hasKey} keyPaused={!!keyState.pauseReason} message={submitMsg} saving={submitting}
      onSave={() => { void save(1); }} onRetake={() => { const p = pending; setPending(null); if (p) void pick(p.source, p.from); }}
      onClose={() => { if (!submitting) { setPending(null); setPermissionDenied(false); setSubmitMsg(null); } }}
      onOpenSettings={() => { setPermissionDenied(false); void Linking.openSettings(); }} /> : null}
  </BackProvider>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  error: { color: '#9F303B' },
  retry: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1, borderRadius: 24 },
});
