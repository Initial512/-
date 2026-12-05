import { isWebAccountPreview } from '../../config/accountFlags.ts';
import { useAccountEntry } from '../../application/accounts/context.tsx';
import { cacheSize, clearCache } from '../../application/clearCache.ts';
import { createHealthPlanning } from '../../application/healthPlanning.ts';
import { deleteMeals } from '../../application/keyAndMaintenance.ts';
import { ME_ROUTES } from '../routes.ts';
import { isInternalBuild, meRows, runInternalOnly, type MeRow } from '../../config/featureFlags.ts';
import { logger } from '../../infrastructure/logging/logger.ts';
import { resolveHomeDate } from '../../features/dashboard/homeDate.ts';
import { computeStatisticsDate } from '../../domain/time/statisticsDate.ts';
import { MoonlightHome } from '../../features/dashboard/MoonlightHome.tsx';
import { HealthProfileScreen } from '../../features/health/HealthProfileScreen.tsx';
import { InternalDiagnosticsScreen } from '../../features/internal/InternalDiagnosticsScreen.tsx';
import { RecipeStack } from '../../features/recipes/RecipeStack.tsx';
import type { RecipeSession } from '../../features/recipes/useRecipeSession.ts';
import { SettingsScreen } from '../../features/me/SettingsScreen.tsx';
import { AboutScreen, GeneralSettingsScreen } from '../../features/me/SettingsDetails.tsx';
import { SyncSettingsScreen } from '../../features/me/SyncSettingsScreen.tsx';
import { MeScreen, PermissionsScreen, PrivacyScreen, TermsScreen, WelcomeScreen } from '../../features/me/StaticScreens.tsx';
import { RecordsScreen } from '../../features/records/RecordsScreen.tsx';
import type { ReactNode } from 'react';
import { memo, useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { BackScope } from '../../ui/navigation/BackContext.tsx';
import { PageSlides } from '../../ui/navigation/PageSlides.tsx';
import type { AppDeps } from '../../application/deps.ts';
import type { useRecordsData } from '../../features/records/useRecordsData.ts';
import type { useJobQueue } from '../useJobQueue.ts';
import type { useLocalSnapshot } from '../useLocalSnapshot.ts';
import type { useMealDetail } from '../useMealDetail.ts';
import type { useNavigation } from '../useNavigation.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';
import type { Route } from '../navigation/stack.ts';
import { RootTabs } from '../overlays/RootTabs.tsx';
import { MealRoute } from './MealRoute.tsx';

const HomeScreen = memo(MoonlightHome);
const RecordsPage = memo(RecordsScreen);
const settingsPages = new Set<Route['name']>(['settings', 'generalSettings', 'syncSettings', 'privacy', 'terms', 'permissions', 'about']);
const noPages = [] as const;

interface AppRouterProps {
  deps: AppDeps;
  today: string | null;
  nav: ReturnType<typeof useNavigation>;
  session: ReturnType<typeof useLocalSnapshot>;
  records: ReturnType<typeof useRecordsData>;
  detail: ReturnType<typeof useMealDetail>;
  queue: ReturnType<typeof useJobQueue>;
  photo: ReturnType<typeof usePhotoCapture>;
  recipes: RecipeSession;
  online: boolean | null;
  minSelectableDate: (day: string) => string;
  selectHomeDate: (date: string) => void;
  openMeal: (id: string) => void;
}

export function AppRouter({ deps, today, nav, session, records: recordsData,
  detail, queue, photo, recipes, online, minSelectableDate, selectHomeDate, openMeal }: AppRouterProps) {
  const account = useAccountEntry();
  const managed = isWebAccountPreview() || !!deps.recipeCatalog;
  const { nav: { stack }, route, dispatch, push, pop } = nav;
  const keepRecipeAssistant = (route.name === 'recipes' || route.name === 'recipe') && account?.appVisible !== false;
  const { panelOpen, collapsePanel } = recipes;
  useLayoutEffect(() => {
    // 详情由 RecipeStack 暂时隐藏对话，返回列表时恢复原来的展开状态。
    if (!panelOpen || (keepRecipeAssistant && route.name === 'recipes')) return;
    Keyboard.dismiss();
    if (!keepRecipeAssistant) collapsePanel();
  }, [keepRecipeAssistant, route.name, panelOpen, collapsePanel]);

  const openSettings = () => push({ name: 'settings' });
  const { data, home, refresh } = session;
  const { planning, homeRecordDates, dashboard, keyState, meals, mealCount } = data;
  const { date: homeDate, setCalendar: setHomeCalendar } = home;
  const { refreshAll: refreshRecordsAll, mealChanged: refreshRecordsAfterMealChange } = recordsData;
  const { runQueue, running, lastRun, timeoutSec, setTimeoutSec, cancelRun } = queue;
  const { state: { cameraFrom, pending, submitting, submitMsg }, actions: { pick, save } } = photo;

  const openMe = (row: MeRow) => {
    if (row === 'internal') { runInternalOnly(isInternalBuild(), () => push({ name: 'internal' }), () => logger.warn('internal.blocked')); return; }
    const target = ME_ROUTES[row];
    // 未实现的入口在入口表里显式为 null；记一笔日志，不要静默吞掉点击。
    if (!target) { logger.warn('me.row_without_screen', { row }); return; }
    push(target);
  };
  const openCalendar = useCallback(() => setHomeCalendar(true), [setHomeCalendar]);
  const openHealth = useCallback(() => push({ name: 'health', onboarding: false }), [push]);
  const openRecords = useCallback(() => push({ name: 'records', date: homeDate }), [push, homeDate]);
  const reloadHome = useCallback(() => { void refresh(deps); }, [refresh, deps]);
  const reloadRecords = useCallback(() => { void refreshRecordsAll(); }, [refreshRecordsAll]);
  const selectRecordsDate = useCallback((date: string) => dispatch({ type: 'replaceTop', route: { name: 'records', date } }), [dispatch]);
  const openBackfill = useCallback(() => { void pick('library', 'records', true); }, [pick]);
  const openRecipe = useCallback((id: string) => push({ name: 'recipe', recipeId: id }), [push]);
  const openAccount = account?.open;
  const openRecipeAccess = useCallback(() => {
    if (managed) openAccount?.(account?.phase === 'reauth' || !account?.user ? 'login' : undefined);
  }, [account?.phase, account?.user, managed, openAccount]);
  const deleteRecords = useCallback(async (ids: string[]) => {
    // 逐条软删除，失败项仍保持选中可重试。引用照片只扫一次，文件并发删除。
    const { deleted, failed } = await deleteMeals(deps, ids).catch(() => ({ deleted: [] as string[], failed: ids }));
    for (const id of deleted) dispatch({ type: 'closeMeal', mealId: id });
    if (failed.length) logger.warn('meal.batch_delete_partial', { failed: failed.length, total: ids.length });
    await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]).catch(() => undefined);
    return failed;
  }, [deps, dispatch, refresh, refreshRecordsAfterMealChange]);
  const measureCache = useCallback(() => cacheSize(deps), [deps]);
  const healthPlanning = useMemo(() => createHealthPlanning(deps), [deps]);
  const meFlow = useMemo(() => {
    const rootIndex = stack.findLastIndex(page => page.name === 'me');
    if (rootIndex < 0) return null;
    const pages = stack.slice(rootIndex + 1);
    if (!pages.every(page => page.name === 'health' ? !page.onboarding : settingsPages.has(page.name))) return null;
    return { root: stack[rootIndex]!, pages: pages.map((page, depth) => ({ key: `${depth}:${JSON.stringify(page)}`, page })) };
  }, [stack]);
  const mealFlow = useMemo(() => {
    // 拍照、相册和重拍保存后走识别结果路由。
    if (route.name !== 'meal' || route.presentation === 'result') return null;
    const previous = stack.at(-2);
    // 新增照片的识别压在同一餐上，沿用已打开的详情层。
    const root = route.appendJobId && previous?.name === 'meal' && previous.mealId === route.mealId && !previous.presentation
      ? stack.at(-3) : previous;
    if (root?.name !== 'home' && root?.name !== 'records') return null;
    return { root, pages: [{ key: route.mealId, page: route }] as const };
  }, [route, stack]);

  const renderRoute = (route: Route) => {
    const recordsDate = route.name === 'records' ? route.date ?? today : null;
    let screen: ReactNode;
    switch (route.name) {
      case 'welcome':
        screen = <WelcomeScreen visible={account?.appVisible !== false} onStart={() => push({ name: 'health', onboarding: true })} />; break;
      case 'health':
        screen = <HealthProfileScreen key={`health-${route.onboarding}`} planning={healthPlanning} onboarding={route.onboarding} initialStep={route.step}
          onProfileCompleted={account?.markProfileSetupCompleted}
          onReturnHome={() => dispatch({ type: 'reset', stack: [{ name: 'home' }] })}
          onExit={async () => { await refresh(deps); if (route.onboarding) dispatch({ type: 'reset', stack: [{ name: 'home' }] }); else pop(); }} />; break;
      case 'privacy': screen = <PrivacyScreen managed={managed} onBack={pop} />; break;
      case 'terms': screen = <TermsScreen onBack={pop} />; break;
      case 'permissions': screen = <PermissionsScreen onBack={pop} />; break;
      case 'about': screen = <AboutScreen onBack={pop} onTerms={() => openMe('terms')} onPrivacy={managed ? undefined : () => openMe('privacy')} />; break;
      case 'generalSettings': screen = <GeneralSettingsScreen onBack={pop} onClearCache={() => clearCache(deps)} onCacheSize={measureCache}
        onOpenSync={managed ? () => push({ name: 'syncSettings' }) : undefined} sync={deps.sync} accountPhase={account?.phase} online={online}
        active={stack.at(-1)?.name === 'generalSettings'} />; break;
      case 'syncSettings': screen = <SyncSettingsScreen sync={deps.sync} accountPhase={account?.phase}
        online={online} active={stack.at(-1)?.name === 'syncSettings'} onBack={pop} />; break;
      case 'settings': screen = <SettingsScreen managed={managed} accountEmail={account?.user?.email}
        onOpenAccount={account ? () => account.open('account') : undefined}
        rows={meRows(isInternalBuild())} onBack={pop} onOpen={openMe}
        onOpenGeneral={() => push({ name: 'generalSettings' })} onSignOut={account?.user ? account.signOut : undefined} />; break;
      case 'me': screen = <MeScreen managed={managed} onSettings={openSettings} planning={planning} now={deps.now()} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onOpen={openMe} />; break;
      case 'records':
        screen = <RecordsPage date={recordsDate ?? ''} today={today ?? ''} summaryHour={recordsDate && recordsDate === today ? new Date().getHours() : null}
          data={recordsData.date === recordsDate ? recordsData.data : null}
          loading={!recordsData.date || recordsData.date !== recordsDate || recordsData.loading} error={recordsData.date === recordsDate && recordsData.error} recordDates={recordsData.dates} managed={managed} hasKey={keyState.hasKey} keyPaused={!!keyState.pauseReason}
          toUri={deps.files.toUri} onBack={pop} onReload={reloadRecords} onOpenMeal={openMeal}
          onSelectDate={selectRecordsDate} onLibrary={openBackfill} onDeleteMeals={deleteRecords} />; break;
      case 'meal':
        screen = <MealRoute key={route.mealId} deps={deps} route={route} active={route === nav.route} today={today} online={online} nav={nav} session={session} detail={detail}
          queue={queue} photo={photo} refreshRecordsAfterMealChange={refreshRecordsAfterMealChange}
          minSelectableDate={minSelectableDate} />; break;
      case 'internal':
        screen = isInternalBuild() ? <InternalDiagnosticsScreen deps={deps} meals={meals} mealCount={mealCount} online={online} running={running} lastRun={lastRun}
          timeoutSec={timeoutSec} setTimeoutSec={setTimeoutSec}
          pendingUri={pending?.from === 'internal' ? pending.input.sourceUri : null} submitting={submitting} submitMsg={submitMsg}
          onRunQueue={() => { void runQueue(deps, 'manual'); }} onCancelRun={cancelRun} onRefresh={() => { void refresh(deps); }}
          onBack={pop} onPick={() => { void pick('library', 'internal'); }} onSubmitTimes={(n) => { void save(n); }} />
          : <MeScreen managed={managed} onSettings={openSettings} planning={planning} now={deps.now()} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onOpen={openMe} />; break;
      // 列表和详情是同一个组件：进出详情时列表不卸载，菜品图才能在两者之间飞。
      case 'recipes':
      case 'recipe': screen = <RecipeStack session={recipes} managed={managed} catalog={deps.recipeCatalog} online={online} showAssistant={keepRecipeAssistant && !cameraFrom}
        hasKey={managed ? !!account?.user && account.phase !== 'reauth' : keyState.hasKey === true} recipeId={route.name === 'recipe' ? route.recipeId : null}
        onOpenRecipe={openRecipe} onBack={pop} onOpenKey={openRecipeAccess} />; break;
      case 'home':
      default: {
        // 自然日已换、统计日未换时提示凌晨 04:00 规则。
        const beforeDayCutoff = !!today && computeStatisticsDate(deps.now(), deps.tzOffsetMin(), 0) !== today;
        screen = <HomeScreen homeDate={resolveHomeDate(homeDate, today ?? '')} today={today ?? ''} beforeDayCutoff={beforeDayCutoff} recordDates={homeRecordDates}
          onSelectDate={selectHomeDate} onOpenCalendar={openCalendar} state={dashboard} managed={managed} hasKey={keyState.hasKey} pauseReason={keyState.pauseReason}
          toUri={deps.files.toUri} planning={planning} onReload={reloadHome} onOpenHealth={openHealth} onRecords={openRecords}
          onOpenMeal={openMeal} />;
      }
    }
    return screen;
  };

  const base = meFlow?.root ?? mealFlow?.root ?? route;
  const covered = !!meFlow?.pages.length || !!mealFlow;
  const mealId = mealFlow?.pages[0].key;
  const [mealSlides, setMealSlides] = useState({ base, mealId, version: 0 });
  // 同一餐可以中断退场重开，换餐或底页变动时清掉旧滑层。
  if (mealSlides.base !== base || (mealId !== undefined && mealSlides.mealId !== mealId)) {
    setMealSlides({ base, mealId, version: mealSlides.version + 1 });
  }
  return <View style={{ flex: 1 }}>
    <View style={{ flex: 1 }} pointerEvents={covered ? 'none' : 'auto'} accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
      <BackScope active={!covered}>
        {/* 全屏详情盖住底栏，滑动时原页和底栏保持原位。 */}
        <View style={{ flex: 1, zIndex: route.name === 'recipe' ? 1 : 0 }}>{renderRoute(base)}</View>
        <RootTabs homeDate={homeDate} route={base} dispatch={dispatch} pick={pick} />
      </BackScope>
    </View>
    <PageSlides pages={meFlow?.pages ?? noPages} renderPage={({ page }) => renderRoute(page)} />
    <PageSlides key={mealSlides.version} pages={mealFlow?.pages ?? noPages} renderPage={({ page }) => renderRoute(page)} />
  </View>;
}
