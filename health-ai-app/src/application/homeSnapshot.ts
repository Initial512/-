/**
 * 用例：首页快照。
 * 只读组合：档案、当日看板、AI 账号状态、失败计数，以及按需的日期选择器 / 诊断数据。
 * 保持 includePicker / includeKey 的跳过语义，避免心跳多读。
 */
import type { AppDeps } from './deps.ts';
import { aggregateDashboard, type DashboardData } from '../domain/dashboard/dashboard.ts';
import { computeStatisticsDate } from '../domain/time/statisticsDate.ts';
import { loadDashboard, loadDashboardMeal, readDashboardJobStates } from '../infrastructure/persistence/dashboardRepository.ts';
import { loadDateFloorSources, loadPlanningState } from '../infrastructure/persistence/healthRepository.ts';
import { countFailedRecognition, countMeals, listActiveMeals, listRecordDates } from '../infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';

async function loadHomeMealStates(d: AppDeps, dashboard: DashboardData) {
  const { statisticsDate, meals, target } = dashboard;
  const rows = await readDashboardJobStates(createDatabaseScope(d.db), statisticsDate);
  const states = new Map(rows.map(row => [row.id, row]));
  const nextMeals = await Promise.all(meals.map(meal => {
    const row = states.get(meal.id);
    if (!row) return null;
    if (row.status === meal.status && row.jobState === meal.jobState) return meal;
    if (row.status === 'completed' && (meal.status !== 'completed' || row.jobState === 'completed')) {
      // Recognition may have changed the foods. Read only that meal before publishing its completion.
      return loadDashboardMeal(createDatabaseScope(d.db), statisticsDate, meal.id);
    }
    return { ...meal, status: row.status, jobState: row.jobState };
  }));
  if (nextMeals.every((meal, index) => meal === meals[index])) return dashboard;
  const remainingMeals = nextMeals.filter(meal => meal !== null);
  const totalsChanged = nextMeals.some((meal, index) => {
    const previous = meals[index]!;
    return !meal || meal.nutrition !== previous.nutrition || meal.incomplete !== previous.incomplete
      || (meal.status !== previous.status && !!meal.nutrition);
  });
  return totalsChanged
    ? aggregateDashboard(statisticsDate, remainingMeals, target)
    : { ...dashboard, meals: remainingMeals };
}

export async function loadHomeJobStatus(d: AppDeps, previous: DashboardData) {
  const [dashboard, failures] = await Promise.allSettled([loadHomeMealStates(d, previous), countFailedRecognition(createDatabaseScope(d.db))]);
  return { dashboard, failures };
}

/**
 * 日期选择器 / 补记下限需要的数据。首页渲染完全不用它们，结果又几乎不变，
 * 因此不参与 30 秒心跳：只在打开日历、进入记录页、以及记录真的发生变化时读。
 */
async function loadPickerSources(d: AppDeps) {
  const [recordDates, dateFloorSources] = await Promise.allSettled([
    listRecordDates(createDatabaseScope(d.db), '0001-01-01', computeStatisticsDate(d.now(), d.tzOffsetMin())),
    loadDateFloorSources(createDatabaseScope(d.db)),
  ]);
  return { recordDates, dateFloorSources };
}

/**
 * Dashboard and AI account status are read independently.
 *
 * @param includePicker 为 false 时跳过 {@link loadPickerSources}（心跳用），
 *   此时 `recordDates` / `dateFloorSources` 为 null，调用方应保留上一次的值。
 * @param includeKey 为 false 时跳过 AI 账号状态（普通首页心跳）；此时
 *   `key` 为 fulfilled(null)，调用方保留上一次的值。
 */
export async function loadLocalSnapshot(d: AppDeps, internal: boolean, forDate?: string, includePicker = true, includeKey = true) {
  const core = Promise.allSettled([
    loadPlanningState(createDatabaseScope(d.db), d.now()), loadDashboard(createDatabaseScope(d.db), d.now(), d.tzOffsetMin(), forDate),
    includeKey ? Promise.resolve().then(() => ({ kind: d.visionGateway?.identity() ? 'verified' as const : 'none' as const, pauseReason: null })) : Promise.resolve(null),
    countFailedRecognition(createDatabaseScope(d.db)),
    internal ? Promise.all([listActiveMeals(createDatabaseScope(d.db)), countMeals(createDatabaseScope(d.db))]) : Promise.resolve(null),
  ]);
  const picker = includePicker ? loadPickerSources(d) : null;
  // 两组并发发起：串行 await 会让轻量模式也要等核心查询跑完才发日历查询。
  const [results, pickerResults] = await Promise.all([core, picker]);
  const [plan, dashboard, key, failed, diagnostics] = results;
  return {
    value: { plan, dashboard, key, failed, internal: diagnostics,
      recordDates: pickerResults?.recordDates ?? null, dateFloorSources: pickerResults?.dateFloorSources ?? null },
    retry: [...results, ...(pickerResults ? [pickerResults.recordDates, pickerResults.dateFloorSources] : [])]
      .some((result) => result.status === 'rejected'),
  };
}

export type LocalSnapshot = Awaited<ReturnType<typeof loadLocalSnapshot>>['value'];
