import { PREVIEW_FEATURES, canOpenWeightTrend } from '../../config/previewFeatures.ts';
/**
 * W1-02：集中管理的最小返回栈（纯函数，无原生依赖）。
 * 返回键顺序（IA §2、DESIGN_FREEZE §3）：对话框 / sheet（RN Modal 自己处理）→ 页面里的面板（拦截器）→ 上一页 → 在根页时退出 App。
 */
export type Route =
  | { name: 'welcome' }
  | { name: 'home' }
  | { name: 'exercise' }
  | { name: 'records'; date: string | null }
  | { name: 'meal'; mealId: string }
  | { name: 'me' }
  | { name: 'settings' }
  | { name: 'weightTrend' }
  | { name: 'aiKey' }
  | { name: 'aiInsights' }
  | { name: 'health'; onboarding: boolean; step?: number }
  | { name: 'privacy' }
  | { name: 'internal' };

export interface NavState { stack: readonly Route[] }

export type NavAction =
  | { type: 'push'; route: Route }
  | { type: 'pop' }
  | { type: 'reset'; stack: Route[] }
  | { type: 'replaceTop'; route: Route }
  /** 保存照片后打开详情：拍照 → 栈是「首页 › 详情」；从记录页补记 → 详情压在记录页上面 */
  | { type: 'openSavedMeal'; mealId: string; from: 'camera' | 'records' }
  /** 删除一餐后回到打开详情的那一页：去掉这餐的所有详情页 */
  | { type: 'closeMeal'; mealId: string };

const HOME: Route = { name: 'home' };
const same = (a: Route | undefined, b: Route) => !!a && JSON.stringify(a) === JSON.stringify(b);

export const initialNav = (root: Route = HOME): NavState => ({ stack: [root.name === 'weightTrend' && !PREVIEW_FEATURES.weightTrend ? HOME : root] });

export function navReducer(state: NavState, action: NavAction): NavState {
  return navReducerWithPreview(state, action, PREVIEW_FEATURES.weightTrend);
}

export function navReducerWithPreview(state: NavState, action: NavAction, weightPreviewEnabled: boolean): NavState {
  const stack = state.stack;
  if (!canOpenWeightTrend(weightPreviewEnabled)) {
    if ((action.type === 'push' || action.type === 'replaceTop') && action.route.name === 'weightTrend') return state;
    if (action.type === 'reset') return { stack: action.stack.filter(r => r.name !== 'weightTrend').length ? action.stack.filter(r => r.name !== 'weightTrend') : [HOME] };
  }
  switch (action.type) {
    case 'push':
      // 连点同一个入口只进一次
      return same(stack[stack.length - 1], action.route) ? state : { stack: [...stack, action.route] };
    case 'pop':
      return stack.length > 1 ? { stack: stack.slice(0, -1) } : state;
    case 'reset':
      return { stack: action.stack.length ? [...action.stack] : [HOME] };
    case 'replaceTop':
      return { stack: [...stack.slice(0, -1), action.route] };
    case 'openSavedMeal': {
      const meal: Route = { name: 'meal', mealId: action.mealId };
      if (action.from === 'camera') return { stack: [HOME, meal] };
      return same(stack[stack.length - 1], meal) ? state : { stack: [...stack, meal] };
    }
    case 'closeMeal': {
      const rest = stack.filter((r) => !(r.name === 'meal' && r.mealId === action.mealId));
      return { stack: rest.length ? rest : [HOME] };
    }
  }
}

export const currentRoute = (state: NavState): Route => state.stack[state.stack.length - 1] ?? HOME;

/** 返回键：先给页面里的拦截器（展开的面板、表单步骤），再退一页，在根页时交给系统（退出 App）。 */
export function resolveBack(state: NavState, interceptorHandled: boolean): 'handled' | 'pop' | 'exit' {
  if (interceptorHandled) return 'handled';
  return state.stack.length > 1 ? 'pop' : 'exit';
}

/** 后进先出的返回拦截器登记表。处理器返回 true 表示已处理。 */
export interface BackRegistry {
  register(handler: () => boolean): () => void;
  dispatch(): boolean;
  size(): number;
}

export function createBackRegistry(): BackRegistry {
  const handlers: (() => boolean)[] = [];
  return {
    register(handler) {
      handlers.push(handler);
      return () => { const i = handlers.lastIndexOf(handler); if (i >= 0) handlers.splice(i, 1); };
    },
    dispatch() {
      for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i]!()) return true;
      return false;
    },
    size: () => handlers.length,
  };
}
