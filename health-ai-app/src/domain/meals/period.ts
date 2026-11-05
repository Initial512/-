/**
 * 餐次划分（纯函数）。features 与 persistence 都依赖它，所以放在 domain 层：
 * 仓储层不再反向依赖 features/records 的展示模块。
 */

/** 只按显示的本地记录时间分组；不写回 mealType，也不改变统计日。 */
export function mealPeriod(time: string): '早餐' | '午餐' | '晚餐' | '加餐' {
  const hour = Number(time.split(':')[0]);
  return hour >= 4 && hour < 11 ? '早餐' : hour >= 11 && hour < 14 ? '午餐' : hour >= 17 && hour < 21 ? '晚餐' : '加餐';
}

/** 优先使用用户选择的餐次；旧记录或未知值按本地时间分组。 */
export function periodOf(mealType: string | null | undefined, time: string): ReturnType<typeof mealPeriod> {
  return mealType === '早餐' || mealType === '午餐' || mealType === '晚餐' || mealType === '加餐'
    ? mealType : mealPeriod(time);
}
