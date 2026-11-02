import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { calculateBmi } from '../weight/bmi.ts';
export type WeightPeriod = 'day' | 'week' | 'month';
export interface WeightPoint { label: string; kg: number }
export interface WeightSeries { title: string; comparison: string; points: readonly WeightPoint[] }
export interface WeightTrendData {
  currentKg: number; heightCm: number; initialKg: number; targetKg: number; bmi: number | null;
  sample: { current: boolean; height: boolean; initial: boolean; target: boolean; history: boolean };
  series: Record<WeightPeriod, WeightSeries>;
}
export const MOCK_WEIGHT = {
  currentKg: 74.5, heightCm: 178, initialKg: 82, targetKg: 65,
  series: {
    day: { title: '11月2日', comparison: '较今日首次', points: [{label:'07:00',kg:74.8},{label:'10:00',kg:74.6},{label:'13:00',kg:74.7},{label:'16:00',kg:74.5},{label:'19:00',kg:74.5}] },
    week: { title: '10月27日 — 11月2日', comparison: '较本周首次', points: [{label:'周二',kg:75.1},{label:'周三',kg:75.2},{label:'周四',kg:75},{label:'周五',kg:74.8},{label:'周六',kg:74.9},{label:'周日',kg:74.6},{label:'周一',kg:74.5}] },
    month: { title: '2026年11月', comparison: '较本月首次', points: [{label:'2日',kg:76.2},{label:'7日',kg:75.9},{label:'12日',kg:75.5},{label:'17日',kg:75.7},{label:'22日',kg:75.1},{label:'27日',kg:74.8},{label:'30日',kg:74.5}] },
  },
} satisfies Omit<WeightTrendData, 'bmi' | 'sample'>;
const valid = (n: number | null | undefined): n is number => n != null && Number.isFinite(n) && n > 0;
/** Profile fields win independently. History is illustrative, never joined to a real measurement. */
export function buildWeightTrendData(planning: PlanningState | null): WeightTrendData {
  const input = planning?.profile?.input;
  const currentKg = valid(input?.weightKg) ? input.weightKg : MOCK_WEIGHT.currentKg;
  const heightCm = valid(input?.heightCm) ? input.heightCm : MOCK_WEIGHT.heightCm;
  return { ...MOCK_WEIGHT, currentKg, heightCm, bmi: calculateBmi(currentKg, heightCm),
    sample: { current: !valid(input?.weightKg), height: !valid(input?.heightCm), initial: true, target: true, history: true } };
}
