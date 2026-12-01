/**
 * 用例：记录页数据读取。
 * Features 只依赖这里的接口；SQLite 绑定、日期范围与查询参数都留在 Application 层。
 */
import type { DashboardData } from '../domain/dashboard/dashboard.ts';
import { loadDashboard } from '../infrastructure/persistence/dashboardRepository.ts';
import { listRecordDates } from '../infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';
import type { AppDeps } from './deps.ts';

export interface RecordsDataSource {
  loadDashboard(date: string): Promise<DashboardData>;
  listRecordDates(today: string): Promise<string[]>;
}

export function createRecordsDataSource(deps: AppDeps): RecordsDataSource {
  return {
    loadDashboard: (date) => loadDashboard(createDatabaseScope(deps.db), deps.now(), deps.tzOffsetMin(), date),
    // 补记最早日取全部已有统计日，不截取近 400 天。
    listRecordDates: (today) => listRecordDates(createDatabaseScope(deps.db), '0001-01-01', today),
  };
}
