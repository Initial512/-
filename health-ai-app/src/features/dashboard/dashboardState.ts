import type { DashboardData } from '../../domain/dashboard/dashboard.ts';

/** 首页读取状态。原定义在已删除的旧版 HomeDashboard.tsx（0.1.2 首页，0.1.3 起不再渲染）。 */
export type DashboardState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; data: DashboardData };
