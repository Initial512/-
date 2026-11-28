/**
 * W1-02：集中管理的最小返回栈（纯函数，无原生依赖）。
 * 返回键顺序（IA §2、DESIGN_FREEZE §3）：对话框 / sheet（RN Modal 自己处理）→ 页面里的面板（拦截器）→ 上一页 → 在根页时退出 App。
 */
export type Route =
  | { name: 'welcome' }
  | { name: 'home' }
  | { name: 'recipes' }
  | { name: 'recipe'; recipeId: string }
  | { name: 'records'; date: string | null }
  | { name: 'meal'; mealId: string; jobId?: string; photoId?: string; appendJobId?: string; presentation?: 'result' }
  | { name: 'me' }
  | { name: 'settings' }
  | { name: 'generalSettings' }
  | { name: 'syncSettings' }
  | { name: 'aiKey' }
  | { name: 'health'; onboarding: boolean; step?: number }
  | { name: 'privacy' }
  | { name: 'terms' }
  | { name: 'permissions' }
  | { name: 'about' }
  | { name: 'internal' };

export interface NavState { stack: readonly Route[] }

export type NavAction =
  | { type: 'push'; route: Route }
  | { type: 'pop' }
  | { type: 'finishAppend'; mealId: string; jobId: string }
  | { type: 'reset'; stack: Route[] }
  | { type: 'replaceTop'; route: Route }
  /** 保存照片后打开详情：拍照 → 栈是「首页 › 详情」；从记录页补记 → 详情压在记录页上面 */
  | { type: 'openSavedMeal'; mealId: string; jobId?: string; photoId?: string; from: 'camera' | 'records' }
  | { type: 'completeMealOnRecordsDay'; mealId: string; date: string }
  /** 删除一餐后回到打开详情的那一页：去掉这餐的所有详情页 */
  | { type: 'closeMeal'; mealId: string };

const HOME: Route = { name: 'home' };
const same = (a: Route | undefined, b: Route) => !!a && JSON.stringify(a) === JSON.stringify(b);

export const initialNav = (root: Route = HOME): NavState => ({ stack: [root] });

export function navReducer(state: NavState, action: NavAction): NavState {
  const stack = state.stack;
  switch (action.type) {
    case 'push':
      // 连点同一个入口只进一次
      return same(stack[stack.length - 1], action.route) ? state : { stack: [...stack, action.route] };
    case 'pop':
      return stack.length > 1 ? { stack: stack.slice(0, -1) } : state;
    case 'finishAppend': {
      const top = stack[stack.length - 1];
      return stack.length > 1 && top?.name === 'meal' && top.mealId === action.mealId && top.appendJobId === action.jobId
        ? { stack: stack.slice(0, -1) } : state;
    }
    case 'reset':
      return { stack: action.stack.length ? [...action.stack] : [HOME] };
    case 'replaceTop':
      return { stack: [...stack.slice(0, -1), action.route] };
    case 'openSavedMeal': {
      const meal: Route = { name: 'meal', mealId: action.mealId, presentation: 'result',
        ...(action.jobId && { jobId: action.jobId, photoId: action.photoId }) };
      if (action.from === 'camera') return { stack: [HOME, meal] };
      return same(stack[stack.length - 1], meal) ? state : { stack: [...stack, meal] };
    }
    case 'completeMealOnRecordsDay': {
      const meal = stack.at(-1);
      if (meal?.name !== 'meal' || meal.mealId !== action.mealId || stack.at(-2)?.name !== 'records') return state;
      return { stack: [...stack.slice(0, -2), { name: 'records', date: action.date }] };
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

export { createBackRegistry, type BackRegistry } from '../../ui/navigation/backRegistry.ts';
