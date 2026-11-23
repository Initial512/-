import type { MeRow } from '../config/featureFlags.ts';
import type { Route } from './navigation/stack.ts';

/**
 * 设置页入口 → 目标页面。以后新增 MeRow 时这里会编译报错，必须同时给出页面。
 * internal 走 runInternalOnly，单独处理，所以是 null。
 */
export const ME_ROUTES: Record<MeRow, Route | null> = {
  aiKey: { name: 'aiKey' },
  health: { name: 'health', onboarding: false },
  privacy: { name: 'privacy' },
  terms: { name: 'terms' },
  permissions: { name: 'permissions' },
  about: { name: 'about' },
  internal: null,
};

/** 带底部标签栏的路由；其余页面（详情、档案、设置等）全屏显示。 */
export const TAB_ROUTES: readonly string[] = ['home', 'records', 'recipes', 'me'];
