import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { Card, colors, ScoreRing } from '../../ui/oura/index.tsx';
import { NumberText } from '../../ui/oura/Texture.tsx';
import { nutrientBalance, dietInsight } from './dietPresentation.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { TrendChip } from '../../ui/oura/premium/index.ts';
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const macros = [ { key: 'carbs', label: '碳水', color: colors.carbs, factor: 4 }, { key: 'fat', label: '脂肪', color: colors.fat, factor: 9 }, { key: 'protein', label: '蛋白质', color: colors.protein, factor: 4 } ] as const;
/** 纯展示：宏量供能占比与规则小结均来自现有数据。 */
export function DietSummary({ data, hour }: { data: DashboardData; hour: number | null }) {
  const { reduceMotion } = useMoonlight();
  const [reveal] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!reduceMotion) reveal.setValue(0);
    const animation = Animated.timing(reveal, { toValue: 1, duration: reduceMotion ? 0 : 600, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start(); return () => animation.stop();
  }, [reveal, reduceMotion]);
  const energy = macros.map(m => (data.total?.[m.key] ?? 0) * m.factor);
  const sum = energy.reduce((a, b) => a + b, 0);
  const calories = nutrientBalance(data.total?.kcal, data.target?.kcal, 'kcal', !!data.incompleteCount);
  let offset = 0;
  return <Card style={s.card}>
    <View style={s.total}><View style={{ flex: 1 }}><NumberText value={data.total?.kcal} grouped style={s.number}><Text style={s.unit}> kcal</Text></NumberText><Text style={s.note}>热量摄入</Text><Text style={s.target}>{data.target ? `参考目标 ${Math.round(data.target.kcal)} kcal` : '营养目标未设置'}</Text>
      {calories.over && calories.amount !== null && calories.amount >= 1 ? <View style={s.chip}><TrendChip delta={calories.amount} unit="kcal" decimals={0} tone="warn" note="超出目标" accessibilityLabel={`热量${calories.text}`} /></View> : null}</View>
      <View accessible accessibilityLabel={`宏量营养素供能占比，${sum ? macros.map((m,i) => `${m.label} ${Math.round(100 * energy[i]! / sum)}%`).join('，') : '暂无估算'}`}>
        <Svg width={72} height={72} viewBox="0 0 72 72"><Circle cx={36} cy={36} r={27} stroke={colors.blue} strokeOpacity={0.12} strokeWidth={6} strokeLinecap="round" fill="none" />
          {sum > 0 ? macros.map((m,i) => { const length = energy[i]! / sum * 169.65; const start = offset; offset += length; return length > 0 ? <AnimatedCircle key={m.key} cx={36} cy={36} r={27} stroke={m.color} strokeWidth={6} strokeLinecap="round" fill="none" strokeDasharray={reveal.interpolate({ inputRange: [0, 1], outputRange: [`0 169.65`, `${Math.max(0, length - 6)} ${169.65 - Math.max(0, length - 6)}`] })} strokeDashoffset={-start} rotation={-90} origin="36,36" /> : null; }) : null}
        </Svg>
      </View>
    </View>
    <View style={s.macros}>{macros.map(m => {
      const balance = nutrientBalance(data.total?.[m.key], data.target?.[m.key], 'g', !!data.incompleteCount);
      return <View key={m.key} style={s.macro}><View style={s.macroHeading}><ScoreRing size={25} strokeWidth={5} color={balance.over ? colors.error : m.color} value={balance.progress} /><Text style={s.label}>{m.label}</Text></View><Text style={[s.remaining, balance.over && { color: colors.error }]}>{balance.text}</Text></View>;
    })}</View>
    <View style={s.insight}>
      <Text style={s.insightHeading}>{hour === null ? '当日小结' : '今日小结'}</Text>
      <Text style={s.insightCopy}>{dietInsight(data, hour)}</Text>
    </View>
  </Card>;
}
// 与首页营养卡同一字号阶梯：数字 32 Nunito、单位 14 次文字、标签 12–13；小结框只用 token 色。
const s = StyleSheet.create({ card: { padding: 20 }, total: { flexDirection: 'row', alignItems: 'center', gap: 10 }, number: { color: colors.text, fontSize: 32, fontWeight: '800', fontVariant: ['tabular-nums'] }, unit: { fontSize: 14, fontWeight: '600', fontFamily: 'System', color: colors.muted, letterSpacing: 0 }, note: { color: colors.muted, fontSize: 13, marginTop: 4 }, target: { color: colors.muted, fontSize: 12, marginTop: 4 }, macros: { flexDirection: 'row', gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginTop: 18, paddingTop: 18 }, macro: { flex: 1, gap: 8 }, macroHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 }, remaining: { fontSize: 13, color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }, label: { fontSize: 12, color: colors.muted, fontWeight: '500' }, insight: { backgroundColor: colors.surfaceRaised, borderWidth: 0, padding: 14, borderRadius: 14, marginTop: 20 }, insightHeading: { color: colors.text, fontWeight: '600', fontSize: 13 }, insightCopy: { color: colors.text, fontSize: 13, lineHeight: 21, marginTop: 6 }, chip: { marginTop: 8 } });
