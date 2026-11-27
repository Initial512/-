import { formatWeightKg } from '../../domain/health/bodyMeasurement.ts';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { bodyMetrics, DAILY_ACTIVITY_LABELS, EXERCISE_LABELS } from '../../domain/health/profileDetails.ts';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { Card, colors, quietCardShadow } from '../../ui/qingshi/index.tsx';
import type { ReactNode } from 'react';

type Metric = { label: string; a11y: string; text: string; num: string | null; unit?: string };

/** 数字用 Nunito 内嵌在同一行文字里：单位跟着基线走，读屏和查找文字时仍是「170 cm」整串。 */
function Figure({ num, unit, text, size, numberFont }: { num: string | null; unit?: string; text: string; size: number; numberFont: boolean }) {
  if (num === null) return <Text style={[o.placeholder, { fontSize: size > 30 ? 20 : 15 }]}>{text}</Text>;
  const figure = [o.num, { fontSize: size, letterSpacing: size > 30 ? -1.2 : -0.4 }, numberFont && { fontFamily: 'Nunito_800ExtraBold' }];
  const lineHeight = Math.round(size * 1.25);
  if (!unit) return <Text style={[figure, { lineHeight }]}>{num}</Text>;
  return <Text style={[o.unit, { lineHeight }]}><Text style={figure}>{num}</Text> {unit}</Text>;
}

/** 身高 / 体重 / BMI 三栏：细竖线分隔，标签在上、数字在下。「我的」和档案详情共用。 */
function MetricRow({ metrics, onEdit, numberFont }: { metrics: Metric[]; onEdit: (step: number) => void; numberFont: boolean }) {
  return <View style={o.metrics}>
    {metrics.map((m, i) => <Pressable key={m.label} accessibilityRole="button" accessibilityLabel={`${m.a11y}，${m.text}，编辑相关资料`}
      onPress={() => onEdit(2)} style={({pressed}) => [o.cell, i > 0 && o.cellDivider, pressed && o.pressed]}>
      <Text style={o.label}>{m.label}</Text>
      <Figure num={m.num} unit={m.unit} text={m.text} size={22} numberFont={numberFont} />
    </Pressable>)}
  </View>;
}

export function ProfileSummary({state,now,onEdit,onView,title='健康档案',footer,variant='moonlight'}: {state:PlanningState|null;now:number;onEdit:(step:number)=>void;onView?:()=>void;title?:string;footer?:ReactNode;variant?:'moonlight'|'qingshi'}) {
  const { numberFontLoaded } = useMoonlight();
  const saved=state?.profile?.input;
  const age=saved?.age??null;
  const metrics=saved?bodyMetrics({...saved,age}):null;
  const exercise=state?.profile?.details?.exerciseFrequency??null;
  const goalPaused = !!state?.profile && state.profile.eligibility !== 'eligible';
  const targetText = state?.current ? (goalPaused ? '当前暂停' : `${state.current.kcal_target} kcal / 天`) : '尚未确认';
  const kcal = state?.current && !goalPaused ? String(state.current.kcal_target) : null;
  const height = saved?.heightCm == null ? '待补充' : `${Math.round(saved.heightCm)} cm`;
  const weight = saved?.weightKg == null ? '待补充' : `${formatWeightKg(saved.weightKg)} kg`;
  const bmi = metrics ? metrics.bmi.toFixed(1) : '暂不评估';
  const body = (bmiA11y: string): Metric[] => [
    { label: '身高', a11y: '身高', text: height, num: saved?.heightCm == null ? null : String(Math.round(saved.heightCm)), unit: 'cm' },
    { label: '体重', a11y: '体重', text: weight, num: saved?.weightKg == null ? null : formatWeightKg(saved.weightKg), unit: 'kg' },
    { label: 'BMI', a11y: bmiA11y, text: bmi, num: metrics ? bmi : null },
  ];
  if (variant === 'qingshi') {
    const unbuilt = !!state && !state.profile;
    const actionLabel = unbuilt ? '开始建档' : onView ? '查看' : '编辑';
    const target = state?.current || state?.draft ? targetText : '未设置';
    return <Card style={o.card}>
      <View style={o.header}>
        <Text accessibilityRole="header" aria-level={2} style={o.title}>{title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={unbuilt ? actionLabel : `${actionLabel}健康档案`}
          onPress={unbuilt ? () => onEdit(0) : onView ?? (() => onEdit(0))}
          style={({pressed}) => [o.action, pressed && o.pressed]}>
          <View style={o.actionPill}>
            <Text style={o.actionText}>{actionLabel}</Text><Icon name="chevron" color={colors.muted} size={12} />
          </View>
        </Pressable>
      </View>
      {saved ? <>
        <MetricRow metrics={body('BMI')} onEdit={onEdit} numberFont={numberFontLoaded} />
        <Pressable accessibilityRole="button" accessibilityLabel={`每日营养目标，${target}，编辑相关资料`}
          onPress={() => onEdit(4)} style={({pressed}) => [o.target, pressed && o.pressed]}>
          <View style={o.targetIcon}><Icon name="flame" color={colors.calorie} size={16} /></View>
          <Text style={o.targetLabel}>每日营养目标</Text>
          {kcal ? <Text style={o.targetUnit}>
            <Text style={[o.targetNum, numberFontLoaded && { fontFamily: 'Nunito_800ExtraBold' }]}>{kcal}</Text> kcal / 天
          </Text> : <Text style={[o.targetValue, !state?.current && o.muted]}>{target}</Text>}
        </Pressable>
      </> : <Text style={o.empty}>{unbuilt ? '还未建立健康档案' : '健康档案暂不可用'}</Text>}
      {footer}
    </Card>;
  }
  const rows = [
    ['年龄', age === null ? '待补充' : `${age} 岁`, 1],
    ['活动水平', saved?.activity ? DAILY_ACTIVITY_LABELS[saved.activity] : '待补充', 3],
    ['运动频率', exercise ? EXERCISE_LABELS[exercise] : '待补充', 3],
  ] as const;
  // 档案详情：上方一张主卡放「每日目标」大数字 + 身体数据三栏，下方一张列表卡放年龄和生活习惯。
  return <View style={o.stack}>
    {!state?<Text style={o.empty}>资料暂时无法读取，请进入后重试。</Text>:null}
    <Card style={o.heroCard}>
      <Pressable accessibilityRole="button" accessibilityLabel={`已确认目标，${targetText}，编辑相关资料`} onPress={()=>onEdit(4)}
        style={({pressed}) => [o.hero, pressed && o.pressed]}>
        <View style={o.flex}>
          <Text style={o.eyebrow}>每日目标</Text>
          <Figure num={kcal} unit="kcal / 天" text={targetText} size={44} numberFont={numberFontLoaded} />
        </View>
        <Icon name="chevron" color={colors.disabled} size={16} />
      </Pressable>
      <View style={o.rule} />
      <MetricRow metrics={body('BMI（中国标准）')} onEdit={onEdit} numberFont={numberFontLoaded} />
    </Card>
    <Card style={o.listCard}>
      {rows.map(([label,value,step],i)=>
        <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${value}，编辑相关资料`} onPress={()=>onEdit(step)}
          style={({pressed})=>[o.row, i>0 && o.rowDivider, pressed && o.rowPressed]}>
          <Text style={o.rowLabel}>{label}</Text>
          <Text style={[o.rowValue, value === '待补充' && o.muted]}>{value}</Text>
          <Icon name="chevron" color={colors.disabled} size={14}/>
        </Pressable>)}
    </Card>
    <PillButton icon={state?.profile?'pencil':undefined} label={state?.profile?'编辑档案':'开始健康建档'} onPress={()=>onEdit(0)}/>
  </View>;
}
const o = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  stack: { gap: 14 },
  pressed: { opacity: 0.6 },
  muted: { color: colors.muted },
  // 「我的」档案卡
  card: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16, gap: 6, boxShadow: quietCardShadow },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  action: { minHeight: 44, minWidth: 48, flexShrink: 1, alignItems: 'flex-end', justifyContent: 'center' },
  actionPill: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 28, paddingLeft: 12, paddingRight: 8, borderRadius: 14, backgroundColor: colors.surfaceRaised },
  actionText: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '600', flexShrink: 1 },
  metrics: { flexDirection: 'row', alignItems: 'stretch', paddingVertical: 6 },
  cell: { flex: 1, minWidth: 0, minHeight: 56, justifyContent: 'center', gap: 4 },
  cellDivider: { paddingLeft: 16, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.control },
  label: { color: colors.muted, fontSize: 12, lineHeight: 16, letterSpacing: 0.4 },
  num: { color: colors.text, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  placeholder: { color: colors.muted, lineHeight: 26, fontWeight: '600' },
  target: { marginTop: 8, minHeight: 52, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.surfaceRaised,
    flexDirection: 'row', alignItems: 'center', gap: 10 },
  targetIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  targetLabel: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  targetNum: { color: colors.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  targetUnit: { color: colors.muted, fontSize: 12, lineHeight: 24, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  targetValue: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  empty: { color: colors.muted, fontSize: 14, lineHeight: 20, paddingTop: 2, paddingBottom: 4 },
  // 档案详情
  heroCard: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  hero: { minHeight: 96, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  eyebrow: { color: colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.4, marginBottom: 4 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.control, marginBottom: 6 },
  listCard: { paddingVertical: 4, paddingHorizontal: 0, overflow: 'hidden' },
  row: { minHeight: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  rowPressed: { backgroundColor: colors.surfaceRaised },
  rowLabel: { flex: 1, color: colors.muted, fontSize: 15, lineHeight: 22 },
  rowValue: { color: colors.text, fontSize: 15, lineHeight: 22, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
});
