import type { AppDeps } from '../application/deps.ts';
import { readKeyStatus } from '../application/keySetup.ts';
import { loadDashboard } from '../infrastructure/persistence/dashboardRepository.ts';
import { loadPlanningState } from '../infrastructure/persistence/healthRepository.ts';
import { countFailedRecognition, countMeals, listActiveMeals } from '../infrastructure/persistence/mealRepository.ts';

/** Dashboard and SecureStore failures are independent; a failed read never becomes “no Key”. */
export async function loadLocalSnapshot(d: AppDeps, internal: boolean) {
  const [plan, dashboard, key, failed, diagnostics] = await Promise.allSettled([
    loadPlanningState(d.db, d.now()), loadDashboard(d.db, d.now(), d.tzOffsetMin()), readKeyStatus(d), countFailedRecognition(d.db),
    internal ? Promise.all([listActiveMeals(d.db), countMeals(d.db)]) : Promise.resolve(null),
  ]);
  return { value: { plan, dashboard, key, failed, internal: diagnostics },
    retry: [plan, dashboard, key, failed, diagnostics].some((result) => result.status === 'rejected') };
}

export type LocalSnapshot = Awaited<ReturnType<typeof loadLocalSnapshot>>['value'];
