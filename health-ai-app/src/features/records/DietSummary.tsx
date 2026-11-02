import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { progress } from '../../domain/dashboard/dashboard.ts';
import { Card, colors, ScoreRing } from '../../ui/oura/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import { insightTitle } from '../ai/insightPresentation.ts';
import { formatClock } from '../../domain/time/display.ts';
const macros = [ { key: 'carbs', label: '碳水', color: colors.carbs, factor: 4 }, { key: 'fat', label: '脂肪', color: colors.fat, factor: 9 }, { key: 'protein', label: '蛋白质', color: colors.protein, factor: 4 } ] as const;
/** 纯展示：宏量供能占比由现有克数换算，不生成营养建议。 */
export function DietSummary({ data, hasKey, keyPaused, onOpenMeal }: { data: DashboardData; hasKey: boolean | null; keyPaused: boolean; onOpenMeal: (id: string) => void }) {
  const energy = macros.map(m => (data.total?.[m.key] ?? 0) * m.factor);
  const sum = energy.reduce((a, b) => a + b, 0);
  const meal = data.meals[0];
  const status = meal ? describeMealStatus({ status: meal.status, recognition: meal.recognition ?? NO_RECOGNITION, hasNutrition: !!meal.nutrition, partial: meal.incomplete && !!meal.nutrition, photoAvailable: meal.photoAvailable ?? !!meal.photoPath, hasKey, keyPaused }) : null;
  let offset = 0;
  return <Card style={s.card}>
    <View style={s.total}><View style={{ flex: 1 }}><Text style={s.number}>{data.total ? Math.round(data.total.kcal).toLocaleString() : '—'}<Text style={s.unit}> kcal</Text></Text><Text style={s.note}>热量摄入{data.incompleteCount ? ' · 部分估算' : ''}</Text><Text style={s.target}>{data.target ? `参考目标 ${Math.round(data.target.kcal)} kcal` : '营养目标未设置'}</Text></View>
      <View accessible accessibilityLabel={`宏量营养素供能占比，${sum ? macros.map((m,i) => `${m.label} ${Math.round(100 * energy[i]! / sum)}%`).join('，') : '暂无估算'}`}>
        <Svg width={72} height={72} viewBox="0 0 72 72"><Circle cx={36} cy={36} r={27} stroke={colors.background} strokeWidth={11} fill="none" />
          {sum > 0 ? macros.map((m,i) => { const length = energy[i]! / sum * 169.65; const start = offset; offset += length; return length > 0 ? <Circle key={m.key} cx={36} cy={36} r={27} stroke={m.color} strokeWidth={11} fill="none" strokeDasharray={`${Math.max(0, length - 2)} ${169.65 - Math.max(0, length - 2)}`} strokeDashoffset={-start} rotation={-90} origin="36,36" /> : null; }) : null}
        </Svg>
      </View>
    </View>
    <View style={s.macros}>{macros.map(m => <View key={m.key} style={s.macro}><ScoreRing size={23} strokeWidth={4} color={m.color} value={progress(data.total?.[m.key] ?? null, data.target?.[m.key])} /><View style={{ flexShrink: 1 }}><Text style={s.remaining}>{data.target && data.total && !data.incompleteCount ? `${Math.max(0, data.target[m.key] - data.total[m.key]).toFixed(1)} g` : '—'}</Text><Text style={s.label}>剩余{m.label}</Text></View></View>)}</View>
    <Card style={s.insight} onPress={meal ? () => onOpenMeal(meal.id) : undefined} accessibilityLabel={meal ? '查看最近一餐识别详情' : undefined}>
      <View style={s.insightTitle}><Icon name="sparkles" size={20} color={colors.blue} /><Text style={s.insightHeading}>AI 饮食洞察</Text></View>
      <Text style={s.insightCopy}>{meal && status ? `最近一餐 ${formatClock(meal.capturedAt, meal.tzOffset)} · ${insightTitle(status, meal.names, meal.recognition?.quality ?? 'none')}。${status.line}。` : '记录一餐后，识别状态和食物线索会显示在这里。'}AI 根据照片提供食物线索，营养数值为估算而非实测。</Text>
    </Card>
  </Card>;
}
const s = StyleSheet.create({ card: { padding: 18 }, total: { flexDirection: 'row', alignItems: 'center', gap: 10 }, number: { color: colors.text, fontSize: 33, fontWeight: '800', fontVariant: ['tabular-nums'] }, unit: { fontSize: 16, fontWeight: '700' }, note: { color: colors.muted, fontSize: 13, marginTop: 4 }, target: { color: colors.muted, fontSize: 12, marginTop: 5 }, macros: { flexDirection: 'row', gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginTop: 18, paddingTop: 18 }, macro: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 }, remaining: { fontSize: 14, color: colors.text, fontWeight: '700' }, label: { fontSize: 11, color: colors.muted, marginTop: 4 }, insight: { backgroundColor: '#F0F6FD', borderWidth: 0, elevation: 0, shadowOpacity: 0, padding: 14, borderRadius: 14, marginTop: 20 }, insightTitle: { flexDirection: 'row', alignItems: 'center', gap: 7 }, insightHeading: { color: '#2E527F', fontWeight: '600', fontSize: 13 }, insightCopy: { color: '#47617F', fontSize: 13, lineHeight: 21, marginTop: 8 } });
