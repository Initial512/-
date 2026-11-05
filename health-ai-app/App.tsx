import { clearAllData, resumeDataClear } from './src/application/clearData.ts';
import { resolveMealReplacement } from './src/application/replaceMealPhoto.ts';
import { pendingReplace } from './src/infrastructure/persistence/replacePhotoRepository.ts';
import { selectPhotoSource } from './src/features/meals/photoSourceFlow.ts';
import { photoReviewMode } from './src/features/meals/cameraPolicy.ts';
import { MealCameraScreen, type CameraAsset, type CameraStage } from './src/features/meals/MealCameraScreen.tsx';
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
import { ActivityIndicator, Alert, AppState, BackHandler, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { AndroidStartupScreen } from './src/app/AndroidStartupScreen.tsx';
import startup from './assets/brand/startup.json';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppDeps } from './src/application/deps.ts';
import { runPendingJobs, type RunSummary } from './src/application/jobRunner.ts';
import { deferredStartupMaintenance, deleteMeal, recoverOnStartup } from './src/application/keyAndMaintenance.ts';
import type { KeyStatusKind } from './src/application/keySetup.ts';
import { appendMealPhoto } from './src/application/appendMealPhoto.ts';
import { acceptAllPendingAppends, listMealPhotos, pendingAppend, resolveAppend, type MealPhoto } from './src/infrastructure/persistence/appendPhotoRepository.ts';
import { submitPhoto, type SubmitPhotoInput } from './src/application/submitPhoto.ts';
import { PROMPT_VERSION } from './src/infrastructure/deepseek/config.ts';
import { withKeyGate } from './src/application/keyGate.ts';
import { createAppDeps } from './src/bootstrap/composition.ts';
import { isInternalBuild, meRows, runInternalOnly, type MeRow } from './src/app/featureFlags.ts';
import { BackProvider, createBackRegistry } from './src/app/navigation/BackContext.tsx';
import { shouldShowWelcome } from './src/app/startup.ts';
import { createLocalReader, retryLocal } from './src/app/localRecovery.ts';
import { loadLocalSnapshot, type LocalSnapshot } from './src/app/localSnapshot.ts';
import { createQueueTriggers } from './src/app/queueTriggers.ts';
import { currentRoute, initialNav, navReducer, resolveBack, type Route } from './src/app/navigation/stack.ts';
import type { DashboardMeal } from './src/domain/dashboard/dashboard.ts';
import { computeStatisticsDate } from './src/domain/time/statisticsDate.ts';
import { logger } from './src/infrastructure/logging/logger.ts';
import { loadDashboard } from './src/infrastructure/persistence/dashboardRepository.ts';
import { loadPlanningState, type PlanningState } from './src/infrastructure/persistence/healthRepository.ts';
import {
  authorizeJobs, inFlightJobSignature, canDiscardForRetake, getKeyPauseReason, countMealPhotos, countMeals, findMealRecord, hasRunnableJobs, queueMealCorrection, setPhotoTaskDescription, setMealType, updateMealDate, type MealListRow,
} from './src/infrastructure/persistence/mealRepository.ts';

import type { DashboardState } from './src/features/dashboard/dashboardState.ts';
import { resolveHomeDate } from './src/features/dashboard/homeDate.ts';
import { MoonlightHome } from './src/features/dashboard/MoonlightHome.tsx';
import { HealthProfileScreen } from './src/features/health/HealthProfileScreen.tsx';
import { InternalDiagnosticsScreen } from './src/features/internal/InternalDiagnosticsScreen.tsx';
import { OreaTabs, type OreaTab } from './src/ui/oura/OreaTabs.tsx';
import { tabBarHeight } from './src/ui/oura/index.tsx';
import { ToastStack, TOAST_DURATION_MS, useToastQueue } from './src/ui/oura/premium/index.ts';
import { ExerciseScreen } from './src/features/dashboard/ExerciseScreen.tsx';
import { MealResultScreen } from './src/features/meals/MealResultScreen.tsx';
import { AiKeyScreen } from './src/features/me/AiKeyScreen.tsx';
import { SettingsScreen } from './src/features/me/SettingsScreen.tsx';
import { MeScreen, PrivacyScreen, WelcomeScreen } from './src/features/me/StaticScreens.tsx';
import { backfillCapturedAt, clampBackfillDate, retakeLabel, retakePlacement, selectableMinDate } from './src/features/records/albumBackfill.ts';
import { DatePickerSheet, RecordsScreen } from './src/features/records/RecordsScreen.tsx';
import { useRecordsData } from './src/features/records/useRecordsData.ts';
import { MoonlightProvider } from './src/ui/moonlight/theme.tsx';

/** mealId：给已有餐食添加照片；retakeOf：重新拍摄时被替代的未识别记录（新记录保存成功后才处理）。 */
type Pending = { input: SubmitPhotoInput; source: 'camera' | 'library'; from: 'home' | 'records' | 'internal'; mealId?: string; retakeOf?: string; backfilledAt?: string };
/** 一次快照读取的参数：includePicker=false 表示心跳的轻量模式，不读日历/补记下限那两项。 */
type SnapshotRequest = { deps: AppDeps; forDate: string; includePicker: boolean; includeKey: boolean };
type Detail = { replacement: Awaited<ReturnType<typeof pendingReplace>>; photos: MealPhoto[]; pendingAppend: Awaited<ReturnType<typeof pendingAppend>>; mealId: string; meal: DashboardMeal | null; record: MealListRow | null; photoCount: number; consentMatches: boolean };
type KeyState = { kind: KeyStatusKind | 'loading' | 'error'; hasKey: boolean | null; pauseReason: string | null };

/**
 * 设置页入口 → 目标页面。以后新增 MeRow 时这里会编译报错，必须同时给出页面。
 * internal 走 runInternalOnly，单独处理，所以是 null。
 */
const ME_ROUTES: Record<MeRow, Route | null> = {
  aiKey: { name: 'aiKey' },
  health: { name: 'health', onboarding: false },
  privacy: { name: 'privacy' },
  internal: null,
};

/** 带底部标签栏的路由；其余页面（详情、档案、设置等）全屏显示。 */
const TAB_ROUTES: readonly string[] = ['home', 'records', 'exercise', 'me'];

export default function App() {
  const [dataEpoch, setDataEpoch] = useState(0);
  if (isNativeTestBuild()) return <SafeAreaProvider><NativeTestScreen /></SafeAreaProvider>;
  return <SafeAreaProvider><MoonlightProvider><AppContent key={dataEpoch} onDataCleared={() => setDataEpoch(value => value + 1)} /></MoonlightProvider></SafeAreaProvider>;
}

function AppContent({ onDataCleared }: { onDataCleared: () => void }) {
  const { fontScale } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  // 异步结果的轻提示（删除、保存、识别完成）。不带撤销。
  const toast = useToastQueue();
  const showToast = toast.show;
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
  // null follows the current 04:00 statistics day; explicit past dates survive refresh/tab changes.
  const [homeDate, setHomeDate] = useState<string | null>(null);
  const homeDateRef = useRef<string | null>(null);
  const [homeCalendar, setHomeCalendar] = useState(false);
  const [homeRecordDates, setHomeRecordDates] = useState<string[]>([]);
  const [dateFloorSources, setDateFloorSources] = useState<number[]>([]);
  const [dashboard, setDashboard] = useState<DashboardState>({ kind: 'loading' });
  const [keyState, setKeyState] = useState<KeyState>({ kind: 'loading', hasKey: null, pauseReason: null });
  const keyStateRef = useRef<KeyState>({ kind: 'loading', hasKey: null, pauseReason: null });
  const [failedCount, setFailedCount] = useState(0);
  // 详情页的失效计数：只在数据真的可能变化时自增（任务状态变化、保存、编辑、回前台）。
  // 心跳不再推动它，避免详情页每 30s（识别中每 2s）重查 6~7 次数据库。
  const [detailEpoch, setDetailEpoch] = useState(0);
  // 跨过 04:00 统计日边界时自增，用来让 today 重新推导（记录页据此刷新）。
  const [, pulseDay] = useState(0);
  const statsDayRef = useRef<string | null>(null);
  const alive = useRef(false);
  // 每次挂载只跑一次「启动触发」。放在 ref 而不是模块级变量：数据清除后 AppContent
  // 会以新的 key 重新挂载，那时应该像一次新的启动，而不是沿用上一个实例的标记。
  const coldStartScheduled = useRef(false);
  const lifecycle = useRef(0);
  const readerRef = useRef<ReturnType<typeof createLocalReader<SnapshotRequest, LocalSnapshot>> | null>(null);

  const [resultMealId, setResultMealId] = useState<string | null>(null);
  const metadataRefreshFailed = useRef(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [albumBackfill, setAlbumBackfill] = useState<Pending | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // 重新拍摄从相册选图时，预览页提示新记录将沿用的原日期和餐次。
  const [retakeTo, setRetakeTo] = useState<{ mealId: string; label: string } | null>(null);
  const retakeTarget = pending?.retakeOf;
  useEffect(() => {
    if (!retakeTarget || !deps) return;
    let live = true;
    void findMealRecord(deps.db, retakeTarget).then((old) => { if (live && old) setRetakeTo({ mealId: retakeTarget, label: retakeLabel(old, deps.tzOffsetMin()) }); }).catch(() => {});
    return () => { live = false; };
  }, [retakeTarget, deps]);
  const cameraRetakeOf = useRef<string | undefined>(undefined);
  const cameraMealId = useRef<string | undefined>(undefined);
  type PhotoConsent = { jobId: string; mealId: string };
  const [photoConsent, updatePhotoConsent] = useState<PhotoConsent | null>(null);
  const photoConsentRef = useRef<PhotoConsent | null>(null);
  const setPhotoConsent = useCallback((value: PhotoConsent | null) => { photoConsentRef.current = value; updatePhotoConsent(value); }, []);
  const [detailError, setDetailError] = useState<{ mealId: string; message: string } | null>(null);
  const [detailWarning, setDetailWarning] = useState<string | null>(null);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [cameraFrom, setCameraFrom] = useState<Pending['from'] | null>(null);
  const [cameraPhoto, setCameraPhoto] = useState<string | null>(null);
  const [cameraSource, setCameraSource] = useState<'camera' | 'library'>('camera');
  const [cameraStage, setCameraStage] = useState<CameraStage>('capture');
  const submissionLock = useRef(false);
  const pickerLock = useRef(false);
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

  /**
   * @param includePicker 是否顺带读「日历 / 补记下限」那两项查询。30 秒心跳传 false：
   *   它们与首页渲染无关，结果又几乎不变，没必要每次都做全历史 DISTINCT。
   * @param includeKey 是否读 Key 状态（5 次 Keystore 解密）。识别中的 2 秒心跳传 false：
   *   一次运行期间 Key 状态不会变，变化由 runQueue 结束后的完整 refresh 带回来。
   */
  const refresh = useCallback((d: AppDeps, includePicker = true, includeKey = true) => {
    const reader = readerRef.current;
    if (!reader) return Promise.resolve();
    const currentDay = computeStatisticsDate(d.now(), d.tzOffsetMin());
    return reader.request({ deps: d, forDate: resolveHomeDate(homeDateRef.current, currentDay), includePicker, includeKey });
  }, []);

  const selectHomeDate = (date: string) => {
    if (!deps) return;
    const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
    if (date > currentDay) return;
    const selected = date === currentDay ? null : date;
    homeDateRef.current = selected;
    setHomeDate(selected);
    setHomeCalendar(false);
    setDashboard({ kind: 'loading' });
    void refresh(deps);
  };

  // 本机数据与 Key 独立读取；短暂失败时只重试本机读取，不调用 AI 队列。
  useEffect(() => {
    alive.current = true;
    lifecycle.current += 1;
    const reader = createLocalReader<SnapshotRequest, LocalSnapshot>({
      load: ({ deps: d, forDate, includePicker, includeKey }) => loadLocalSnapshot(d, isInternalBuild(), forDate, includePicker, includeKey),
      publish: (snapshot) => {
        // null = 本次没读（心跳的轻量模式），保留上一次的值，不要当成"没有记录"。
        metadataRefreshFailed.current = snapshot.dashboard.status === 'rejected' || snapshot.recordDates?.status === 'rejected';
        if (snapshot.recordDates?.status === 'fulfilled') setHomeRecordDates(snapshot.recordDates.value);
        if (snapshot.dateFloorSources?.status === 'fulfilled') setDateFloorSources(snapshot.dateFloorSources.value);
        setPlanning(snapshot.plan.status === 'fulfilled' ? snapshot.plan.value : null);
        setDashboard(snapshot.dashboard.status === 'fulfilled' ? { kind: 'ready', data: snapshot.dashboard.value } : { kind: 'error' });
        if (snapshot.key.status === 'fulfilled' && snapshot.key.value) {
          const nextKey: KeyState = { kind: snapshot.key.value.kind, hasKey: snapshot.key.value.kind !== 'none', pauseReason: snapshot.key.value.pauseReason };
          keyStateRef.current = nextKey;
          setKeyState(nextKey);
        } else if (snapshot.key.status === 'rejected') {
          const unavailable: KeyState = { kind: 'error', hasKey: null, pauseReason: null };
          keyStateRef.current = unavailable;
          setKeyState(unavailable);
        }
        if (snapshot.failed.status === 'fulfilled') setFailedCount(snapshot.failed.value);
        if (snapshot.internal.status === 'fulfilled' && snapshot.internal.value) { setMeals(snapshot.internal.value[0]); setMealCount(snapshot.internal.value[1]); }
        if (snapshot.dashboard.status === 'rejected' || snapshot.key.status === 'rejected') logger.error('dashboard.load_failed', {});
      },
      onError: () => { metadataRefreshFailed.current = true; const unavailable: KeyState = { kind: 'error', hasKey: null, pauseReason: null }; keyStateRef.current = unavailable; setDashboard({ kind: 'error' }); setKeyState(unavailable); logger.error('dashboard.load_failed', {}); },
    });
    readerRef.current = reader;
    return () => { alive.current = false; lifecycle.current += 1; reader.dispose(); if (readerRef.current === reader) readerRef.current = null; };
  }, []);

  const runQueue = useCallback(async (d: AppDeps, trigger: string) => {
    if (!alive.current) return;
    const startedIn = lifecycle.current;
    // 已有一轮在跑时 runPendingJobs 只会复用它（并记一次补跑），不会消费我们新建的 signal。
    // 所以并发调用必须共用同一个 controller，否则 abortRef 会被换成空 controller，「取消」按钮失效。
    const joined = abortRef.current !== null;
    const controller = abortRef.current ?? new AbortController();
    if (!joined) {
      abortRef.current = controller;
      setRunning(true);
      logger.info('queue.run', { trigger });
    }
    let keyPaused = false;
    try {
      const result = await runPendingJobs(d, { trigger, signal: controller.signal, jsonMode: optsRef.current.jsonMode, timeoutMs: optsRef.current.timeoutSec * 1000, acceptAppendFoods: true,
        // 只有正在看的那一餐才需要重查详情；队列识别别的餐食时不要连带刷新当前页。
        onRecordsChanged: (changedMealId) => {
          const open = currentRoute(navRef.current);
          if (open.name === 'meal' && (!changedMealId || open.mealId === changedMealId)) setDetailEpoch((n) => n + 1);
          void refreshRecords();
        } });
      keyPaused = result.stopReason === 'key_paused';
      if (!joined && alive.current && lifecycle.current === startedIn) {
        setLastRun(result);
        if (result.completed > 0) showToast(result.completed === 1 ? '识别完成' : `${result.completed} 餐识别完成`);
        if (result.failed > 0) showToast(`${result.failed} 餐识别没有成功，可在详情里重试`);
      }
    } catch (e) {
      logger.error('queue.run_crashed', { message: e instanceof Error ? e.message : 'unknown' });
    } finally {
      // 收尾只做一次：由发起这一轮的一方负责。
      if (!joined) {
        abortRef.current = null;
        if (alive.current && lifecycle.current === startedIn) {
          setRunning(false);
          // 首页与 AI Key 页需要整份快照；记录页/详情页已由 onRecordsChanged 增量刷新。Key 被暂停要让所有页立刻看到。
          const routeName = currentRoute(navRef.current).name;
          if (keyPaused || routeName === 'home' || routeName === 'aiKey') await refresh(d);
        }
      }
    }
  }, [refresh, refreshRecords, showToast]);

  // 启动：打开数据库 → 迁移 → 一致性修复 → 决定首页还是欢迎页；界面恢复只读，不启动收费队列。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await retryLocal(createAppDeps, () => !cancelled);
        if (cancelled) return;
        const cleared = await resumeDataClear(d);
        // 首屏前只做队列依赖的任务恢复；目录遍历、残留回收放到首屏之后。
        const recovered = await recoverOnStartup(d);
        // 旧版本留下的「待确认新增食物」也直接并入这一餐，不再让用户勾选。
        await acceptAllPendingAppends(d.db, d.now()).catch(() => logger.warn('append.auto_accept_startup_failed', {}));
        if (cancelled) return;
        const [planState, count, key] = await retryLocal(() => Promise.all([loadPlanningState(d.db, d.now()).catch(() => null), countMeals(d.db), d.keys.status()]), () => !cancelled);
        if (cancelled) return;
        // W1-13：只有真正的新装才进 W1；覆盖安装的旧用户（有餐食、Key、档案或看过引导）一律回首页
        const firstLaunch = cleared || shouldShowWelcome({ planningReadable: !!planState, hasProfile: !!planState?.profile, onboardingSeen: !!planState?.onboardingSeen, mealCount: count, hasKey: key.hasKey });
        dispatch({ type: 'reset', stack: [firstLaunch ? { name: 'welcome' } : { name: 'home' }] });
        setDeps(d);
        // 先出页面骨架（首页卡片显示读取中），再填数据；快照不再挡在首屏前。
        setReady(true);
        void refresh(d);
        void deferredStartupMaintenance(d).then((m) => logger.info('startup.recovery', { recovered, ...m }));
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
    if (!coldStartScheduled.current) { coldStartScheduled.current = true; void triggers.start(); }
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // 只刷新当前可见页要用的数据。记录页由 RecordsDataController 自己读，若这里再 refresh()
        // 会把同一天的 dashboard 算两遍（首页快照 + 记录页数据），listRecordDates 也会重复。
        const name = currentRoute(navRef.current).name;
        if (name === 'records') void refreshRecordsAll();
        else void refresh(deps);
        setDetailEpoch((n) => n + 1);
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
    // 前台尽力唤醒到期任务；没有排队任务时连队列都不启动（避免每 30s 读一遍 Key 与配置）。
    const dueTimer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      // 离线时直接跳过：hasRunnableJobs 不含网络条件，唤醒后 doRun 仍要付 3~5 次 Keystore
      // 解密 + 一次原生网络查询才能得出「离线」。恢复联网时 network 监听会自己触发一次。
      if (wasOnline === false) return;
      void hasRunnableJobs(deps.db, deps.now()).then((has) => (has ? runQueue(deps, 'due_check') : undefined)).catch(() => undefined);
    }, 30_000);
    return () => { active = false; clearInterval(dueTimer); appSub.remove(); netSub.remove(); };
  }, [deps, runQueue, refresh, refreshRecordsAll]);

  useEffect(() => { if (deps && route.name === 'home') void refresh(deps); }, [deps, fontScale, refresh, route.name]);

  // 心跳只服务当前可见页：首页需要整份快照；记录页与详情页分别由 RecordsDataController 和
  // detailEpoch 驱动。空闲停在其它页面时，心跳不读快照、不读 SecureStore。
  useEffect(() => {
    if (!deps) return;
    statsDayRef.current ??= computeStatisticsDate(deps.now(), deps.tzOffsetMin());
    let lastSignature: string | null = null;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
      if (statsDayRef.current !== currentDay) {
        // 跨过 04:00 统计日边界：重算 today，记录页据此自动刷新。
        statsDayRef.current = currentDay;
        pulseDay((n) => n + 1);
      }
      if (currentRoute(navRef.current).name !== 'home') return;
      if (!running) { void refresh(deps, false, false); return; }
      // 识别中每 2 秒只查一条在途任务指纹；没变就不读快照，也不触发首页重渲染。
      void inFlightJobSignature(deps.db).then((sig) => {
        if (sig === lastSignature) return;
        lastSignature = sig;
        return refresh(deps, false, false);
      }).catch(() => undefined);
    }, running ? 2_000 : 30_000);
    return () => clearInterval(timer);
  }, [deps, refresh, running]);

  // 记录页数据由 useRecordsData 管理，与首页快照解耦。
  const detailId = route.name === 'meal' ? route.mealId : null;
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

  if (initError) return <View style={styles.center}>
    {Platform.OS === 'android' ? <StatusBar style="dark" /> : null}
    <Text style={styles.error}>本地数据库初始化失败，请重试。</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="重试初始化" style={styles.retry} onPress={() => { setInitError(null); setInitAttempt((n) => n + 1); }}><Text>重试初始化</Text></Pressable>
  </View>;
  if (!deps || !ready) return Platform.OS === 'android' ? <AndroidStartupScreen /> : <View style={styles.center}><ActivityIndicator /><Text>正在打开本地数据库…</Text></View>;

  const push = (r: Route) => dispatch({ type: 'push', route: r });
  const pop = () => dispatch({ type: 'pop' });

  const reviewPhoto = (next: Pending) => {
    setPending(next);
    if (next.from === 'internal') return;
    setCameraFrom(next.from); setCameraPhoto(next.input.sourceUri); setCameraSource(next.source); setCameraStage('review');
    // 拍完或选完不再弹确认：给已有餐食加照片直接保存（保存后自动识别）；新的一餐 Key 可用就直接识别，否则只存本机。
    // 费用已在「我的 → AI 与 Key」保存 Key 时同意过。
    if (next.mealId) { void save(1, false, next); return; }
    const mode = photoReviewMode(keyState.hasKey, keyState.kind === 'verified' && !keyState.pauseReason);
    if (mode === 'save_first') void save(1, false, next, true);
    else void save(1, mode === 'consent', next);
  };
  const acceptPhoto = (asset: CameraAsset, source: 'camera' | 'library', from: Pending['from'], backfill = false) => {
    const next: Pending = {source, from, mealId: cameraMealId.current, retakeOf: cameraRetakeOf.current, input: {clientOpId: deps.newId(), sourceUri: asset.uri, captureSource: source, width: asset.width ?? null, height: asset.height ?? null, capturedAtUtc: null}};
    if (!next.mealId && backfill && from === 'records' && source === 'library') { setAlbumBackfill(next); return; }
    reviewPhoto(next);
  };
  const pick = async (source: 'camera' | 'library', from: Pending['from'], backfill = false, mealId?: string, retakeOf?: string) => {
    if (submissionLock.current || pickerLock.current) return;
    cameraMealId.current = mealId;
    cameraRetakeOf.current = retakeOf;
    setSubmitMsg(null);
    if (source === 'camera') {
      setPending(null); setCameraPhoto(null); setCameraSource('camera'); setCameraStage('capture'); setCameraFrom(from); return;
    }
    pickerLock.current = true;
    try {
      const result = await selectPhotoSource('library', {
        requestCameraPermission: async () => true,
        camera: async () => ({canceled: true, assets: null}),
        library: () => ImagePicker.launchImageLibraryAsync({mediaTypes: ['images'], quality: 1, exif: false}),
      });
      if (result.kind === 'selected') acceptPhoto(result.asset, source, from, backfill);
      else if (!cameraFrom) { cameraMealId.current = undefined; cameraRetakeOf.current = undefined; }
    } catch { Alert.alert('打开相册失败', '请重试，或从拍照入口记录餐食。'); setSubmitMsg('打开相册失败，请重试。'); logger.warn('photo.pick_failed', {source}); }
    finally { pickerLock.current = false; }
  };
  const save = async (times = 1, recognize = false, selected = pending, noKey = false) => {
    if (!selected || submissionLock.current) return;
    submissionLock.current = true;
    setSubmitting(true);
    setSubmitMsg(null);
    if (selected.from !== 'internal') setCameraStage('saving');
    try {
      if (selected.mealId) {
        const result = await appendMealPhoto(deps, { ...selected.input, mealId: selected.mealId });
        setCameraFrom(null); setCameraPhoto(null); setPending(null); cameraMealId.current = undefined;
        setResultMealId(null);
        // 加照片后直接识别，不再弹「识别添加的照片？」。Key 不可用时只保存照片，详情页仍有「确认费用并识别」。
        let queued = false;
        if (result.created) {
          try {
            queued = await withKeyGate(async () => {
              const instance = await deps.keys.verifiedInstance();
              if (!instance || await getKeyPauseReason(deps.db)) return false;
              return await authorizeJobs(deps.db, [result.jobId], instance, deps.now(), 'manual') > 0;
            });
          } catch { logger.warn('append.auto_authorize_failed', {}); }
        }
        await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
        setDetailEpoch((n) => n + 1);
        showToast(queued ? '照片已添加，正在识别' : '照片已添加');
        if (queued) void runQueue(deps, 'manual');
        return;
      }
      // 重新拍摄：新记录沿用被替代记录的统计日和餐次（含补记到历史日期的记录），与相册补记一样通过 capturedAtUtc 写入。
      const retakeOld = selected.retakeOf ? await findMealRecord(deps.db, selected.retakeOf) : null;
      const placement = retakeOld ? retakePlacement(retakeOld, deps.tzOffsetMin()) : null;
      const input = placement ? { ...selected.input, capturedAtUtc: placement.capturedAtUtc } : selected.input;
      const results = await Promise.all(Array.from({ length: times }, () => submitPhoto(deps, { ...input, recognizeWithConsent: recognize ? true : undefined })));
      if (results.some((result) => result.created)) void refreshRecordsAfterMealChange();
      const first = results[0];
      if (selected.from === 'internal') {
        setSubmitMsg(`提交 ${times} 次 → 新建 ${results.filter((r) => r.created).length} 条，其余判为重复`);
      } else if (first?.mealId) {
        if (selected.retakeOf) {
          // 新照片已按正常流程建成新记录，再用普通删除（软删除）移除被重拍的未识别记录。
          const retaken = selected.retakeOf;
          cameraRetakeOf.current = undefined;
          let placed = true;
          if (first.created && placement?.mealType) {
            try { await setMealType(deps.db, first.mealId, placement.mealType, deps.now()); }
            catch { placed = false; logger.warn('meal.retake_slot_failed', {}); }
          }
          // 餐次没能沿用时保留旧记录，不让这一餐从原餐次消失。
          try { if (placed && first.created && await canDiscardForRetake(deps.db, retaken)) await deleteMeal(deps, retaken); }
          catch { logger.warn('meal.retake_discard_failed', {}); }
          if (photoConsentRef.current?.mealId === retaken) setPhotoConsent(null);
          dispatch({ type: 'closeMeal', mealId: retaken });
        }
        setResultMealId(first.mealId);
        if (selected.from === 'records' && placement) {
          // 重拍的记录留在原日期，饮食页停在那一天。
          dispatch({ type: 'replaceTop', route: { name: 'records', date: computeStatisticsDate(placement.capturedAtUtc, deps.tzOffsetMin()) } });
        } else if (selected.from === 'records' && selected.source === 'camera') {
          const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
          dispatch({ type: 'replaceTop', route: { name: 'records', date: currentDay } });
          if (recordsDate && recordsDate !== currentDay) Alert.alert('已记录到今天', '拍照餐食按当前时间记录，饮食页已切换到今天。');
        }
        dispatch({ type: 'openSavedMeal', mealId: first.mealId, from: selected.from === 'records' ? 'records' : 'camera' });
      }
      setPending(null);
      // 识别路径不在这里刷新：runQueue 收尾会刷新一次，回到首页时 route 监听也会刷新，两次快照是重复的。
      if (recognize) { setCameraStage('recognizing'); await runQueue(deps, 'submitted'); }
      else await refresh(deps);
      if (noKey) setCameraStage('saved_no_key');
      else if (selected.from !== 'internal') { setCameraFrom(null); setCameraPhoto(null); if (!recognize && first?.created) showToast('照片已保存，还没发送识别'); }
    } catch (error) {
      setSubmitMsg(selected.mealId && error instanceof Error ? error.message : '保存失败，照片没有留下，请重试。');
      if (selected.from !== 'internal') setCameraStage('review');
    } finally { submissionLock.current = false; setSubmitting(false); }
  };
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
    onOpenMeal={(id) => {setResultMealId(null); push({ name: 'meal', mealId: id });}} />;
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
        toUri={deps.files.toUri} onBack={pop} onReload={() => { void refreshRecordsAll(); }} onOpenMeal={(id) => {setResultMealId(null); push({ name: 'meal', mealId: id });}}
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
            if (photoConsentRef.current?.mealId === id) setPhotoConsent(null);
            dispatch({ type: 'closeMeal', mealId: id });
          });
          if (failed.length) logger.warn('meal.batch_delete_partial', { failed: failed.length, total: ids.length });
          if (ids.length > failed.length) showToast(`已删除 ${ids.length - failed.length} 条记录`);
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
          finally { await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]); setDetailEpoch((n) => n + 1); }
        }}
        pendingAppend={d?.pendingAppend} onResolveAppend={async (jobId, indices) => {
          await resolveAppend(deps.db, route.mealId, jobId, indices, deps.now());
          await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]);
          setDetailEpoch((n) => n + 1);
        }} onAppend={(source) => { void pick(source, 'home', false, route.mealId); }}
        appendConsentJob={photoConsent?.mealId === route.mealId ? photoConsent.jobId : null} onDismissAppendConsent={() => setPhotoConsent(null)}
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
          setPhotoConsent(null); await refresh(deps); void runQueue(deps, 'manual');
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
        onAiKey={() => push({ name: 'aiKey' })} onRetake={() => {
          // 回到进入识别前的同一个拍摄页：按这页下面是记录页还是首页决定保存后的去向。
          const below = navRef.current.stack.at(-2)?.name;
          void pick('camera', below === 'records' ? 'records' : 'home', false, undefined, route.mealId);
        }}
        onConfirmDelete={async () => {
          try { await deleteMeal(deps, route.mealId); setPhotoConsent(null); dispatch({ type: 'closeMeal', mealId: route.mealId }); showToast('已删除这条记录'); await refresh(deps); return true; }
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
        onRunQueue={() => { void runQueue(deps, 'manual'); }} onCancelRun={() => abortRef.current?.abort()} onRefresh={() => { void refresh(deps); }}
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
      onClose={() => { setAlbumBackfill(null); }} onPick={() => undefined}
      backfill={{ minDate: minSelectableDate(today), onConfirm: (date, slot) => {
        const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
        const selectedDate = clampBackfillDate(date, minSelectableDate(currentDay), currentDay);
        const next = { ...albumBackfill, backfilledAt: `${selectedDate} ${slot}`, input: { ...albumBackfill.input, capturedAtUtc: backfillCapturedAt(selectedDate, slot, deps.tzOffsetMin()) } };
        setAlbumBackfill(null);
        reviewPhoto(next);
      } }} /> : null}
    {cameraFrom ? <MealCameraScreen backfilledAt={pending?.backfilledAt} retakeTo={retakeTarget && retakeTo?.mealId === retakeTarget ? retakeTo.label : undefined} appendMode={!!pending?.mealId} uri={cameraPhoto} stage={cameraStage} source={cameraSource}
      hasKey={keyState.hasKey} verified={keyState.kind === 'verified' && !keyState.pauseReason} message={submitMsg}
      onCapture={(asset) => acceptPhoto(asset, 'camera', cameraFrom)} onLibrary={() => {void pick('library', cameraFrom, false, cameraMealId.current, cameraRetakeOf.current);}}
      onClose={() => {if (!submissionLock.current) {setCameraFrom(null); setCameraPhoto(null); setPending(null); cameraMealId.current = undefined; cameraRetakeOf.current = undefined; setSubmitMsg(null);}}}
      onCancelReview={() => {setPending(null); setCameraPhoto(null); setSubmitMsg(null); setCameraSource('camera'); setCameraStage('capture');}}
      onRecognize={() => {void save(1, true);}} onSaveLocal={() => {void save(1, false);}}
      onAiKey={() => {setCameraFrom(null); setCameraPhoto(null); setPending(null); cameraMealId.current = undefined; cameraRetakeOf.current = undefined; push({name:'aiKey'});}} /> : null}
    {toast.toasts.length ? <ToastStack toasts={toast.toasts} onExpire={toast.expire} duration={TOAST_DURATION_MS}
      bottom={inset.bottom + (TAB_ROUTES.includes(route.name) && !cameraFrom ? tabBarHeight : 0)} /> : null}
  </BackProvider>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8, backgroundColor: Platform.OS === 'android' ? startup.backgroundColor : undefined },
  error: { color: '#9F303B' },
  retry: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1, borderRadius: 24 },
});
