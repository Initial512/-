/** 只读当日快照的确定性展示规则，不写入、不请求 AI。 */
import type { DashboardData, DashboardMeal } from '../../domain/dashboard/dashboard.ts';
import { progress } from '../../domain/dashboard/dashboard.ts';
import { formatClock } from '../../domain/time/display.ts';
import { mealPeriod } from './recordsModel.ts';

export function nutrientBalance(value: number | null | undefined, target: number | null | undefined, unit: 'g' | 'kcal', incomplete = false) {
  if (incomplete || value == null || !Number.isFinite(value) || value < 0 || target == null || !Number.isFinite(target) || target <= 0) {
    return { over: false, progress: null, text: '—', amount: null };
  }
  const delta = target - value;
  const amount = Math.abs(delta);
  // 小于显示精度的正差额仍明确为超出，避免显示「超出 0」。
  const shown = unit === 'g' ? (amount > 0 && amount < 0.1 ? '<0.1' : amount.toFixed(1)) : (amount > 0 && amount < 1 ? '<1' : String(Math.round(amount)));
  return { over: delta < 0, progress: progress(value, target), amount, text: `${delta < 0 ? '超出' : '剩余'} ${shown}${unit === 'g' ? 'g' : ' kcal'}` };
}

export function mealCalories(meals: DashboardMeal[]) {
  return (['早餐', '午餐', '晚餐', '加餐'] as const).map(label => {
    const rows = meals.filter(m => mealPeriod(formatClock(m.capturedAt, m.tzOffset)) === label);
    const known = rows.filter(m => m.nutrition !== null);
    return { label, kcal: rows.length && !known.length ? null : known.reduce((sum, m) => sum + m.nutrition!.kcal, 0), partial: rows.some(m => m.incomplete) };
  });
}

/** hour 为调用者提供的本地当前小时；历史日期传 null，避免对过去的晚餐提建议。 */
export function dietInsight(data: DashboardData, hour: number | null): string {
  if (!data.meals.length) return '今天还没有餐食记录，记录后可回顾各餐摄入。';
  if (!data.target) return `已记录 ${data.meals.length} 餐，设置并确认目标后可查看摄入与目标的差额。`;
  if (!data.total || data.incompleteCount) return `已记录 ${data.meals.length} 餐，部分营养待完善，暂不比较目标。`;
  const { total, target } = data;
  const kcal = nutrientBalance(total.kcal, target.kcal, 'kcal');
  if (kcal.over) return `热量已${kcal.text}，先回顾各餐份量与记录是否完整。`;
  const names = { protein: '蛋白质', fat: '脂肪', carbs: '碳水' } as const;
  const keys = ['protein', 'fat', 'carbs'] as const;
  const over = keys.find(key => total[key] > target[key]);
  const remaining = keys.filter(key => total[key] < target[key]);
  const next = hour !== null && hour >= 14 && hour < 18 ? '晚餐' : '下一餐';
  if (over) {
    const other = remaining[0];
    return `${names[over]}已${nutrientBalance(total[over], target[over], 'g').text}${other ? `，${names[other]}还${nutrientBalance(total[other], target[other], 'g').text.replace('剩余', '剩')}` : '，三大营养素均已达到参考目标'}，${next}留意份量搭配。`;
  }
  const reached = keys.find(key => total[key] === target[key]);
  if (reached && remaining.length) {
    const other = remaining[0]!;
    return `${names[reached]}已达标，${names[other]}还${nutrientBalance(total[other], target[other], 'g').text.replace('剩余', '剩')}，${next}留意搭配。`;
  }
  return `已记录 ${data.meals.length} 餐，热量还${kcal.text.replace('剩余', '剩')}，${remaining.length ? `${next}可搭配蛋白质食物与蔬菜` : '三大营养素均已达到参考目标'}。`;
}
