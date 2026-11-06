/**
 * 用例：首页快照。
 * 只读组合：档案、当日看板、Key 状态、失败计数，以及按需的日期选择器 / 诊断数据。
 * 保持 includePicker / includeKey 的跳过语义，避免心跳多读。
 */
import type { AppDeps } from './deps.ts';
import { computeStatisticsDate } from '../domain/time/statisticsDate.ts';
import { readKeyStatus } from './keySetup.ts';
import { loadDashboard } from '../infrastructure/persistence/dashboardRepository.ts';
import { loadDateFloorSources, loadPlanningState } from '../infrastructure/persistence/healthRepository.ts';
import { countFailedRecognition, countMeals, listActiveMeals, listRecordDates } from '../infrastructure/persistence/mealRepository.ts';

/**
 * 日期选择器 / 补记下限需要的数据。首页渲染完全不用它们，结果又几乎不变，
 * 因此不参与 30 秒心跳：只在打开日历、进入记录页、以及记录真的发生变化时读。
 */
async function loadPickerSources(d: AppDeps) {
  const [recordDates, dateFloorSources] = await Promise.allSettled([
    listRecordDates(d.db, '0001-01-01', computeStatisticsDate(d.now(), d.tzOffsetMin())),
    loadDateFloorSources(d.db),
  ]);
  return { recordDates, dateFloorSources };
}

/**
 * Dashboard and SecureStore failures are independent; a failed read never becomes “no Key”.
 *
 * @param includePicker 为 false 时跳过 {@link loadPickerSources}（心跳用），
 *   此时 `recordDates` / `dateFloorSources` 为 null，调用方应保留上一次的值。
 * @param includeKey 为 false 时跳过 {@link readKeyStatus}（识别中的 2 秒心跳）。Key 状态在一次
 *   队列运行期间不会变化，而每次读取是 5 次 Keystore 解密；此时 `key` 为 fulfilled(null)，
 *   调用方同样保留上一次的值。
 */
export async function loadLocalSnapshot(d: AppDeps, internal: boolean, forDate?: string, includePicker = true, includeKey = true) {
  const core = Promise.allSettled([
    loadPlanningState(d.db, d.now()), loadDashboard(d.db, d.now(), d.tzOffsetMin(), forDate),
    includeKey ? readKeyStatus(d) : Promise.resolve(null), countFailedRecognition(d.db),
    internal ? Promise.all([listActiveMeals(d.db), countMeals(d.db)]) : Promise.resolve(null),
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
