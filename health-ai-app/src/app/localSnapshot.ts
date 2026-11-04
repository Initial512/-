import type { AppDeps } from '../application/deps.ts';
import { computeStatisticsDate } from '../domain/time/statisticsDate.ts';
import { readKeyStatus } from '../application/keySetup.ts';
import { loadDashboard } from '../infrastructure/persistence/dashboardRepository.ts';
import { loadDateFloorSources, loadPlanningState } from '../infrastructure/persistence/healthRepository.ts';
import { countFailedRecognition, countMeals, listActiveMeals, listRecordDates } from '../infrastructure/persistence/mealRepository.ts';

/** Dashboard and SecureStore failures are independent; a failed read never becomes “no Key”. */
export async function loadLocalSnapshot(d: AppDeps, internal: boolean, forDate?: string) {
  const [plan, dashboard, key, failed, diagnostics, recordDates, dateFloorSources] = await Promise.allSettled([
    loadPlanningState(d.db, d.now()), loadDashboard(d.db, d.now(), d.tzOffsetMin(), forDate), readKeyStatus(d), countFailedRecognition(d.db),
    internal ? Promise.all([listActiveMeals(d.db), countMeals(d.db)]) : Promise.resolve(null),
    listRecordDates(d.db, '0001-01-01', computeStatisticsDate(d.now(), d.tzOffsetMin())),
    loadDateFloorSources(d.db),
  ]);
  return { value: { plan, dashboard, key, failed, internal: diagnostics, recordDates, dateFloorSources },
    retry: [plan, dashboard, key, failed, diagnostics, recordDates, dateFloorSources].some((result) => result.status === 'rejected') };
}

export type LocalSnapshot = Awaited<ReturnType<typeof loadLocalSnapshot>>['value'];
