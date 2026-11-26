import { useAccountEntry } from './src/application/accounts/context.tsx';
import { isAccountDevelopmentEnabled, isManagedGatewayBuild, isWebAccountPreview } from './src/config/accountFlags.ts';
import { nativeApplicationId } from './modules/native-config/index.ts';
/**
 * App 组合根（Round 4 Wave 1）。
 * - 页面用集中管理的返回栈（src/app/navigation/stack.ts），只有这里注册一次系统返回键。
 * - 对话框和 sheet 是 RN Modal，自己处理返回键；页面里展开的面板通过 useBackInterceptor 拦截。
 * - 入口跟着真实功能走（featureFlags.ts）；调试功能只在内部测试版。
 */
import { NativeTestScreen } from './src/features/nativeTest/NativeTestScreen.tsx';
import { PhotoTempPrototypeScreen } from './src/features/photoTemp/PhotoTempPrototypeScreen.tsx';
import { isPhotoTempPrototypeEnabled } from './src/features/photoTemp/photoTempGate.ts';
import { isNativeTestBuild } from './src/infrastructure/deepseek/transportGate.ts';
import { StatusBar } from 'expo-status-bar';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { StartupFallback } from './src/app/StartupFallback.tsx';
import { useAppLifecycle } from './src/app/useAppLifecycle.ts';
import { useJobQueue } from './src/app/useJobQueue.ts';
import { useMealDetail } from './src/app/useMealDetail.ts';
import { useAppBoot } from './src/app/useAppBoot.ts';
import { useLocalSnapshot } from './src/app/useLocalSnapshot.ts';
import { usePhotoCapture } from './src/app/usePhotoCapture.ts';
import { useNavigation } from './src/app/useNavigation.ts';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BackProvider } from './src/ui/navigation/BackContext.tsx';
import { resolveBack } from './src/app/navigation/stack.ts';
import { computeStatisticsDate } from './src/domain/time/statisticsDate.ts';
import { selectableMinDate } from './src/features/records/albumBackfill.ts';
import { useRecordsData } from './src/features/records/useRecordsData.ts';
import { createRecordsDataSource } from './src/application/recordsData.ts';
import { askRecipeAssistant } from './src/application/recipeAssistant.ts';
import { useRecipeSession, type RecipeAsk } from './src/features/recipes/useRecipeSession.ts';
import { MoonlightProvider } from './src/ui/moonlight/theme.tsx';
import { AppRouter } from './src/app/screens/AppRouter.tsx';
import { RootTabs } from './src/app/overlays/RootTabs.tsx';
import { HomeCalendar } from './src/app/overlays/HomeCalendar.tsx';
import { AlbumBackfill } from './src/app/overlays/AlbumBackfill.tsx';
import { CameraOverlay } from './src/app/overlays/CameraOverlay.tsx';
import { ConfirmDialog } from './src/ui/moonlight/Page.tsx';
import type { CloudSyncStatus } from './src/application/cloudSync.ts';

const AccountBoundary = lazy(() => import('./src/app/accounts/AccountBoundary.tsx').then(module => ({ default: module.AccountBoundary })));

export default function App() {
  const accountBack = useRef<(() => boolean) | null>(null);
  const appBack = useRef<(() => boolean) | null>(null);
  const registerAccountBack = useCallback((handler: (() => boolean) | null) => { accountBack.current = handler; }, []);
  const registerAppBack = useCallback((handler: (() => boolean) | null) => { appBack.current = handler; }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => accountBack.current?.() || appBack.current?.() || false);
    return () => sub.remove();
  }, []);
  if (isNativeTestBuild()) return <SafeAreaProvider><NativeTestScreen /></SafeAreaProvider>;
  // 仅开发构建显式开启的原型页；非该构建由 metro.config.js 别名替换为空桩。
  if (isPhotoTempPrototypeEnabled()) return <SafeAreaProvider><PhotoTempPrototypeScreen /></SafeAreaProvider>;
  const managed = isWebAccountPreview() || isManagedGatewayBuild(nativeApplicationId);
  const content = <AppContent registerBack={registerAppBack} />;
  return <SafeAreaProvider><MoonlightProvider>{isAccountDevelopmentEnabled() || managed ? <Suspense fallback={<StartupFallback initError={null} onRetry={() => undefined} />}><AccountBoundary managed={managed} registerBack={registerAccountBack}>{content}</AccountBoundary></Suspense> : content}</MoonlightProvider></SafeAreaProvider>;
}

function AppContent({ registerBack }: { registerBack: (handler: (() => boolean) | null) => void }) {
  const accountNavigation = useAccountEntry();
  const navigation = useNavigation();
  const { nav, route, navRef, registry, dispatch, push } = navigation;

  const session = useLocalSnapshot();
  const { data, home, refresh, refreshJobStatus, recoverHomeSnapshot, lifetime } = session;
  const { homeRecordDates, dateFloorSources, keyState } = data;
  const { select: selectSnapshotDate } = home;
  const { deps, ready, initError, retryInit, startupReady } = useAppBoot({ dispatch, refresh, accountScoped: !!accountNavigation,
    screenSettled: route.name !== 'home' || data.dashboard.kind !== 'loading' });
  const [syncPhase, setSyncPhase] = useState<CloudSyncStatus['phase'] | null>(null);
  const [syncConsentDismissed, setSyncConsentDismissed] = useState(false);
  const [syncConsentBusy, setSyncConsentBusy] = useState(false);
  useEffect(() => {
    let active = true;
    if (deps?.sync) void deps.sync.getStatus().then(status => { if (active) setSyncPhase(status.phase); }).catch(() => undefined);
    return () => { active = false; };
  }, [deps]);

  const selectHomeDate = useCallback((date: string) => {
    if (deps) selectSnapshotDate(deps, date);
  }, [deps, selectSnapshotDate]);
  const today = deps ? computeStatisticsDate(deps.now(), deps.tzOffsetMin()) : null;
  const recordsDate = route.name === 'records' ? route.date ?? today : null;
  const recordsSource = useMemo(() => (deps ? createRecordsDataSource(deps) : null), [deps]);
  const recordsData = useRecordsData(recordsSource, {
    enabled: !!deps && !!recordsDate && !!today,
    date: recordsDate,
    today,
  });
  const refreshRecordsAll = recordsData.refreshAll;
  const refreshRecords = recordsData.refreshData;
  const refreshRecordsAfterMealChange = recordsData.mealChanged;
  // 补记与修改日期共用的下限：计划/档案/最早记录与「今天减 7 天」取更早者。
  const minSelectableDate = useCallback((day: string) => selectableMinDate({ sourceTimestamps: dateFloorSources,
    recordDates: [...homeRecordDates, ...recordsData.dates], today: day, tzOffsetMin: deps?.tzOffsetMin() ?? 0 }), [dateFloorSources, homeRecordDates, recordsData.dates, deps]);

  // 食谱页的浏览条件和 AI 对话放在根部：进入详情再返回时仍在。
  const recipeAsk = useMemo<RecipeAsk | null>(() => (deps ? (history, question, signal) => askRecipeAssistant(deps, history, question, signal) : null), [deps]);
  const recipes = useRecipeSession(recipeAsk, useCallback(() => { if (deps) void refresh(deps); }, [deps, refresh]));

  const detail = useMealDetail(deps, route.name === 'meal' ? route.mealId : null, route.name === 'meal' ? route.appendJobId : undefined);
  const { bumpDetailEpoch } = detail;
  const queue = useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch });
  const { runQueue, running, setRecordNotificationsActive } = queue;

  // 拦截器 → 上一页 → 根页时交给系统退出
  useEffect(() => {
    registerBack(() => {
      const r = resolveBack(navRef.current, registry.dispatch());
      if (r === 'pop') dispatch({ type: 'pop' });
      return r !== 'exit';
    });
    return () => registerBack(null);
  }, [registry, dispatch, navRef, registerBack]);

  const { online } = useAppLifecycle({ deps, startupReady, navRef, refresh, refreshJobStatus, recoverHomeSnapshot, refreshRecordsAll, runQueue, running,
    bumpDetailEpoch, setRecordNotificationsActive });

  const previousRoute = useRef(route.name);
  useEffect(() => {
    if (deps && route.name === 'home' && previousRoute.current !== 'home') void refresh(deps);
    previousRoute.current = route.name;
  }, [deps, refresh, route.name]);
  const accountPhase = accountNavigation?.phase;
  const previousAccountPhase = useRef(accountPhase);
  useEffect(() => {
    if (deps?.visionGateway && previousAccountPhase.current === 'offline' && accountPhase === 'ready') {
      void refresh(deps, false, true);
    }
    previousAccountPhase.current = accountPhase;
  }, [accountPhase, deps, refresh]);
  useEffect(() => {
    if (!deps || !ready || route.name !== 'home' || !accountNavigation?.profileSetupRequired) return;
    accountNavigation.markProfileSetupHandled?.();
    push({ name: 'health', onboarding: true });
  }, [accountNavigation, deps, push, ready, route.name]);

  const photo = usePhotoCapture({
    deps, nav, navRef, dispatch, push, refresh, refreshRecordsAfterMealChange, bumpDetailEpoch,
    runQueue, keyState, recordsDate, minSelectableDate, lifetime,
  });
  const { clearResult } = photo.actions;
  const openMeal = useCallback((id: string) => { clearResult(); push({ name: 'meal', mealId: id }); }, [clearResult, push]);
  const acceptSyncConsent = async () => {
    if (!deps?.sync || syncConsentBusy) return;
    setSyncConsentBusy(true);
    try {
      await deps.sync.grantConsent();
      await deps.sync.runNow();
      setSyncPhase((await deps.sync.getStatus()).phase);
    } catch { /* 本机记录不受影响；下次可从设置重新发起。 */ }
    finally { setSyncConsentBusy(false); }
  };
  if (initError || !deps || !ready) return <StartupFallback initError={initError} onRetry={retryInit} />;
  const screen = <AppRouter deps={deps} today={today} recordsDate={recordsDate}
    nav={navigation} session={session} records={recordsData} detail={detail} queue={queue} photo={photo} recipes={recipes}
    online={online} minSelectableDate={minSelectableDate} selectHomeDate={selectHomeDate}
    openMeal={openMeal} />;
  return <BackProvider registry={registry}>
    <StatusBar style="dark" />
    {/* 食谱详情打开时这一层占满整屏并画在底栏上面（底栏此时不占布局，见 RootTabs）。 */}
    <View style={{ flex: 1, zIndex: route.name === 'recipe' ? 1 : 0 }}>{screen}</View>
    <RootTabs homeDate={home.date} route={route} dispatch={dispatch} pick={photo.actions.pick} />
    <HomeCalendar home={home} today={today} homeRecordDates={homeRecordDates} selectHomeDate={selectHomeDate} />
    <AlbumBackfill photo={photo} today={today} recordDates={recordsData.dates} minSelectableDate={minSelectableDate} />
    <CameraOverlay photo={photo} keyState={keyState} managed={isWebAccountPreview() || !!deps.visionGateway} />
    <ConfirmDialog visible={syncPhase === 'consent_required' && !syncConsentDismissed} title="允许健康记录云同步？" busy={syncConsentBusy}
      cancelLabel="暂不同步" confirmLabel="同意并同步" onCancel={() => { if (!syncConsentBusy) setSyncConsentDismissed(true); }} onConfirm={() => { void acceptSyncConsent(); }}
      paragraphs={['授权后，健康档案、餐食与营养历史、营养目标/计划和体重历史会在你的账号设备间同步。健康记录同步只传输恢复记录所需的照片元数据。照片原图备份在设置中单独授权。', '删除餐食记录后，删除会同步到同一账号的其他设备。离线删除会在恢复联网后同步。']} />
  </BackProvider>;
}
