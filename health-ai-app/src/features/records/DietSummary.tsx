import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { Card, colors, ScoreRing } from '../../ui/oura/index.tsx';
import { nutrientBalance, dietInsight } from './dietPresentation.ts';
const macros = [ { key: 'carbs', label: '碳水', color: colors.carbs, factor: 4 }, { key: 'fat', label: '脂肪', color: colors.fat, factor: 9 }, { key: 'protein', label: '蛋白质', color: colors.protein, factor: 4 } ] as const;
/** 纯展示：宏量供能占比与规则小结均来自现有数据。 */
export function DietSummary({ data, hour }: { data: DashboardData; hour: number | null }) {
  const energy = macros.map(m => (data.total?.[m.key] ?? 0) * m.factor);
  const sum = energy.reduce((a, b) => a + b, 0);
  let offset = 0;
  return <Card style={s.card}>
    <View style={s.total}><View style={{ flex: 1 }}><Text style={s.number}>{data.total ? Math.round(data.total.kcal).toLocaleString() : '—'}<Text style={s.unit}> kcal</Text></Text><Text style={s.note}>热量摄入{data.incompleteCount ? ' · 部分估算' : ''}</Text><Text style={s.target}>{data.target ? `参考目标 ${Math.round(data.target.kcal)} kcal` : '营养目标未设置'}</Text></View>
      <View accessible accessibilityLabel={`宏量营养素供能占比，${sum ? macros.map((m,i) => `${m.label} ${Math.round(100 * energy[i]! / sum)}%`).join('，') : '暂无估算'}`}>
        <Svg width={72} height={72} viewBox="0 0 72 72"><Circle cx={36} cy={36} r={27} stroke={colors.background} strokeWidth={11} fill="none" />
          {sum > 0 ? macros.map((m,i) => { const length = energy[i]! / sum * 169.65; const start = offset; offset += length; return length > 0 ? <Circle key={m.key} cx={36} cy={36} r={27} stroke={m.color} strokeWidth={11} fill="none" strokeDasharray={`${Math.max(0, length - 2)} ${169.65 - Math.max(0, length - 2)}`} strokeDashoffset={-start} rotation={-90} origin="36,36" /> : null; }) : null}
        </Svg>
      </View>
    </View>
    <View style={s.macros}>{macros.map(m => {
      const balance = nutrientBalance(data.total?.[m.key], data.target?.[m.key], 'g', !!data.incompleteCount);
      return <View key={m.key} style={s.macro}><View style={s.macroHeading}><ScoreRing size={23} strokeWidth={4} color={balance.over ? colors.calorie : m.color} value={balance.progress} /><Text style={s.label}>{m.label}</Text></View><Text style={[s.remaining, balance.over && { color: colors.calorie }]}>{balance.text}</Text></View>;
    })}</View>
    <View style={s.insight}>
      <Text style={s.insightHeading}>今日小结</Text>
      <Text style={s.insightCopy}>{dietInsight(data, hour)}</Text>
    </View>
    <Text style={s.disclaimer}>营养数值为估算，非实测；小结仅供记录参考。</Text>
  </Card>;
}
const s = StyleSheet.create({ card: { padding: 18 }, total: { flexDirection: 'row', alignItems: 'center', gap: 10 }, number: { color: colors.text, fontSize: 33, fontWeight: '800', fontVariant: ['tabular-nums'] }, unit: { fontSize: 16, fontWeight: '700' }, note: { color: colors.muted, fontSize: 13, marginTop: 4 }, target: { color: colors.muted, fontSize: 12, marginTop: 5 }, macros: { flexDirection: 'row', gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginTop: 18, paddingTop: 18 }, macro: { flex: 1, gap: 8 }, macroHeading: { flexDirection: 'row', alignItems: 'center', gap: 5 }, remaining: { fontSize: 13, color: colors.text, fontWeight: '700' }, label: { fontSize: 11, color: colors.muted }, insight: { backgroundColor: '#F0F6FD', borderWidth: 0, elevation: 0, shadowOpacity: 0, padding: 14, borderRadius: 14, marginTop: 20 }, disclaimer: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 8 }, insightHeading: { color: '#2E527F', fontWeight: '600', fontSize: 13 }, insightCopy: { color: '#47617F', fontSize: 13, lineHeight: 21, marginTop: 8 } });
