import { useAccountEntry } from '../../application/accounts/context.tsx';
import { isMaintenanceActive } from '../../infrastructure/maintenanceLock.ts';
import { clearAllData } from '../../application/clearData.ts';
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
import { AiKeyScreen } from '../../features/me/AiKeyScreen.tsx';
import { SettingsScreen } from '../../features/me/SettingsScreen.tsx';
import { MeScreen, PrivacyScreen, WelcomeScreen } from '../../features/me/StaticScreens.tsx';
import { RecordsScreen } from '../../features/records/RecordsScreen.tsx';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import type { AppDeps } from '../../application/deps.ts';
import type { useRecordsData } from '../../features/records/useRecordsData.ts';
import type { useJobQueue } from '../useJobQueue.ts';
import type { useLocalSnapshot } from '../useLocalSnapshot.ts';
import type { useMealDetail } from '../useMealDetail.ts';
import type { useNavigation } from '../useNavigation.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';
import { MealRoute } from './MealRoute.tsx';

interface AppRouterProps {
  deps: AppDeps;
  today: string | null;
  recordsDate: string | null;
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
  onDataCleared: () => void;
}

export function AppRouter({ deps, today, recordsDate, nav, session, records: recordsData,
  detail, queue, photo, recipes, online, minSelectableDate, selectHomeDate, openMeal, onDataCleared }: AppRouterProps) {
  const account = useAccountEntry();
  const managed = !!deps.recipeCatalog;
  const { route, dispatch, push, pop } = nav;
  const openSettings = () => { if (managed) account?.open('account'); else push({ name: 'settings' }); };
  const { data, home, refresh } = session;
  const { planning, homeRecordDates, dashboard, keyState, failedCount, meals, mealCount } = data;
  const { date: homeDate, setCalendar: setHomeCalendar } = home;
  const { refreshAll: refreshRecordsAll, mealChanged: refreshRecordsAfterMealChange } = recordsData;
  const { runQueue, running, lastRun, jsonMode, setJsonMode, timeoutSec, setTimeoutSec, cancelRun } = queue;
  const { state: { pending, submitting, submitMsg }, actions: { pick, save } } = photo;

  const openMe = (row: MeRow) => {
    if (row === 'internal') { runInternalOnly(isInternalBuild(), () => push({ name: 'internal' }), () => logger.warn('internal.blocked')); return; }
    const target = ME_ROUTES[row];
    // 未实现的入口在入口表里显式为 null；记一笔日志，不要静默吞掉点击。
    if (!target) { logger.warn('me.row_without_screen', { row }); return; }
    push(target);
  };
  // 同一时刻按 0 点算出的自然日与按 04:00 日界算出的统计日不同，说明正处于凌晨 0–4 点。
  const beforeDayCutoff = !!today && computeStatisticsDate(deps.now(), deps.tzOffsetMin(), 0) !== today;
  const homeScreen = <MoonlightHome homeDate={resolveHomeDate(homeDate, today ?? '')} today={today ?? ''} beforeDayCutoff={beforeDayCutoff} recordDates={homeRecordDates}
    onSelectDate={selectHomeDate} onOpenCalendar={() => setHomeCalendar(true)} state={dashboard} managed={managed} hasKey={keyState.hasKey} pauseReason={keyState.pauseReason}
    toUri={deps.files.toUri} planning={planning} onReload={() => { void refresh(deps); }} onOpenHealth={() => push({ name: 'health', onboarding: false })} onRecords={() => push({ name: 'records', date: homeDate })}
    onOpenMeal={openMeal} />;
  const healthPlanning = useMemo(() => createHealthPlanning(deps), [deps]);
  let screen: ReactNode;
  switch (route.name) {
    case 'welcome':
      screen = <WelcomeScreen onStart={() => push({ name: 'health', onboarding: true })} onPrivacy={() => push({ name: 'privacy' })} />; break;
    case 'health':
      if (account && !account.user && !planning?.profile) {
        screen = <WelcomeScreen onStart={account.open} onPrivacy={() => push({ name: 'privacy' })} />; break;
      }
      screen = <HealthProfileScreen key={`health-${route.onboarding}`} planning={healthPlanning} onboarding={route.onboarding} initialStep={route.step}
        onReturnHome={() => dispatch({ type: 'reset', stack: [{ name: 'home' }] })}
        onExit={async () => { await refresh(deps); if (route.onboarding) dispatch({ type: 'reset', stack: [{ name: 'home' }] }); else pop(); }} />; break;
    case 'privacy': screen = <PrivacyScreen managed={managed} onBack={pop} />; break;
    case 'settings': screen = managed ? null : <SettingsScreen isMaintenanceActive={isMaintenanceActive} rows={meRows(isInternalBuild())} keyStatus={keyState.kind} onBack={pop} onOpen={openMe} onClearData={async () => { await clearAllData(deps); onDataCleared(); }} />; break;
    case 'me': screen = <MeScreen managed={managed} onSettings={openSettings} planning={planning} now={deps.now()} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onOpen={openMe} />; break;
    case 'aiKey':
      if (managed) { screen = <WelcomeScreen onStart={() => account?.open()} onPrivacy={() => push({ name: 'privacy' })} />; break; }
      screen = <AiKeyScreen deps={deps} failedCount={failedCount} onBack={pop} onPrivacy={() => push({ name: 'privacy' })}
        onChanged={() => { void refresh(deps); }} />; break;
    case 'records':
      screen = <RecordsScreen date={recordsDate ?? today ?? ''} today={today ?? ''} data={recordsData.date === recordsDate ? recordsData.data : null}
        loading={!recordsData.date || recordsData.date !== recordsDate || recordsData.loading} error={recordsData.date === recordsDate && recordsData.error} recordDates={recordsData.dates} managed={managed} hasKey={keyState.hasKey} keyPaused={!!keyState.pauseReason}
        toUri={deps.files.toUri} onBack={pop} onReload={() => { void refreshRecordsAll(); }} onOpenMeal={openMeal}
        onSelectDate={(d) => dispatch({ type: 'replaceTop', route: { name: 'records', date: d } })} onLibrary={() => { void pick('library', 'records', true); }}
        onDeleteMeals={async (ids) => {
          // 逐条软删除（各自一个事务），某条失败不影响其余，失败项返回给界面保持选中可重试；
          // 引用照片只扫一次，文件并发删除。不用「一个大事务」：那会把「部分成功」变成「全有或全无」。
          const { deleted, failed } = await deleteMeals(deps, ids).catch(() => ({ deleted: [] as string[], failed: ids }));
          for (const id of deleted) dispatch({ type: 'closeMeal', mealId: id });
          if (failed.length) logger.warn('meal.batch_delete_partial', { failed: failed.length, total: ids.length });
          await Promise.all([refresh(deps), refreshRecordsAfterMealChange()]).catch(() => undefined);
          return failed;
        }} />; break;
    case 'meal':
      screen = <MealRoute deps={deps} route={route} today={today} online={online} nav={nav} session={session} detail={detail}
        queue={queue} photo={photo} refreshRecordsAfterMealChange={refreshRecordsAfterMealChange}
        minSelectableDate={minSelectableDate} />; break;
    case 'internal':
      screen = isInternalBuild() ? <InternalDiagnosticsScreen deps={deps} meals={meals} mealCount={mealCount} online={online} running={running} lastRun={lastRun}
        jsonMode={jsonMode} setJsonMode={setJsonMode} timeoutSec={timeoutSec} setTimeoutSec={setTimeoutSec}
        pendingUri={pending?.from === 'internal' ? pending.input.sourceUri : null} submitting={submitting} submitMsg={submitMsg}
        onRunQueue={() => { void runQueue(deps, 'manual'); }} onCancelRun={cancelRun} onRefresh={() => { void refresh(deps); }}
        onBack={pop} onPick={() => { void pick('library', 'internal'); }} onSubmitTimes={(n) => { void save(n); }} />
        : <MeScreen managed={managed} onSettings={openSettings} planning={planning} now={deps.now()} onEditProfile={(step) => push({ name: 'health', onboarding: false, step })} onOpen={openMe} />; break;
    // 列表和详情是同一个组件：进出详情时列表不卸载，菜品图才能在两者之间飞。
    case 'recipes':
    case 'recipe': screen = <RecipeStack session={recipes} catalog={deps.recipeCatalog} online={online}
      hasKey={managed ? !!account?.user && keyState.hasKey === true : keyState.hasKey !== false} recipeId={route.name === 'recipe' ? route.recipeId : null}
      onOpenRecipe={(id) => push({ name: 'recipe', recipeId: id })} onBack={pop} onOpenKey={() => managed ? account?.open() : push({ name: 'aiKey' })} />; break;
    case 'home':
    default:
      screen = homeScreen;
  }
  return screen;
}
