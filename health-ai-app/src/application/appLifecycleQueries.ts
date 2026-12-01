/**
 * 用例：生命周期触发时的队列活动查询。
 * 只封装查询与参数组合；AppState / 网络监听、定时器与触发时机仍留在 app 层。
 */
import { hasInterruptedJobs, inFlightJobSignature } from '../infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope, type SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';

export interface AppLifecycleQueriesDeps {
  db: SqlDatabaseSource;
  now: () => number;
}

export interface AppLifecycleQueries {
  hasInterruptedJobs(): Promise<boolean>;
  inFlightJobSignature(): Promise<string>;
}

export function createAppLifecycleQueries(deps: AppLifecycleQueriesDeps): AppLifecycleQueries {
  return {
    hasInterruptedJobs: () => hasInterruptedJobs(createDatabaseScope(deps.db), deps.now()),
    inFlightJobSignature: () => inFlightJobSignature(createDatabaseScope(deps.db)),
  };
}
