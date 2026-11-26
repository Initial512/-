import { formatWeightKg } from '../../domain/health/bodyMeasurement.ts';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { bodyMetrics, DAILY_ACTIVITY_LABELS, EXERCISE_LABELS } from '../../domain/health/profileDetails.ts';
import { PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Card, colors } from '../../ui/qingshi/index.tsx';
import type { ReactNode } from 'react';

export function ProfileSummary({state,now,onEdit,onView,title='健康档案',footer,variant='moonlight'}: {state:PlanningState|null;now:number;onEdit:(step:number)=>void;onView?:()=>void;title?:string;footer?:ReactNode;variant?:'moonlight'|'qingshi'}) {
  const t=useTextStyles();const saved=state?.profile?.input;
  const age=saved?.age??null;
  const metrics=saved?bodyMetrics({...saved,age}):null;
  const exercise=state?.profile?.details?.exerciseFrequency??null;
  const goalPaused = !!state?.profile && state.profile.eligibility !== 'eligible';
  const targetText = state?.current ? (goalPaused ? '当前暂停' : `${state.current.kcal_target} kcal / 天`) : '尚未确认';
  const height = saved?.heightCm == null ? '待补充' : `${Math.round(saved.heightCm)} cm`;
  const weight = saved?.weightKg == null ? '待补充' : `${formatWeightKg(saved.weightKg)} kg`;
  const bmi = metrics ? metrics.bmi.toFixed(1) : '暂不评估';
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
          <Text style={o.actionText}>{actionLabel}</Text><Icon name="chevron" color={colors.action} size={14} />
        </Pressable>
      </View>
      {saved ? <>
        <View style={o.metrics}>
          {[['身高', height], ['体重', weight], ['BMI', bmi]].map(([label, value]) => (
            <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${value}，编辑相关资料`}
              onPress={() => onEdit(2)} style={({pressed}) => [o.cell, pressed && o.pressed]}>
              <Text style={o.label}>{label}</Text>
              <Text style={o.metricValue}>{value}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`每日营养目标，${target}，编辑相关资料`}
          onPress={() => onEdit(4)} style={({pressed}) => [o.target, pressed && o.pressed]}>
          <Text style={o.targetLabel}>每日营养目标</Text>
          <Text style={[o.targetValue, !state?.current && o.label]}>{target}</Text>
        </Pressable>
      </> : <Text style={o.empty}>{unbuilt ? '还未建立健康档案' : '健康档案暂不可用'}</Text>}
      {footer}
    </Card>;
  }
  const rows = [
    ['年龄', age === null ? '待补充' : `${age} 岁`, 1], ['身高', height, 2], ['体重', weight, 2], ['BMI（中国标准）', bmi, 2],
    ['活动水平', saved?.activity ? DAILY_ACTIVITY_LABELS[saved.activity] : '待补充', 3],
    ['运动频率', exercise ? EXERCISE_LABELS[exercise] : '待补充', 3], ['已确认目标', targetText, 4],
  ] as const;
  // 与首页营养卡同一张白卡；卡内标题与 SectionHeader 同级（19/700），每行尾部浅色 › 表示可点。
  return <Card style={{padding:20,paddingBottom:16,gap:0}}>
    <Text accessibilityRole="header" style={[t.title,{fontSize:19,lineHeight:26,marginBottom:6}]}>健康档案</Text>
    {!state?<Text style={t.note}>资料暂时无法读取，请进入后重试。</Text>:null}
    {rows.map(([label,value,step],i)=>{
      const rowStyle = { minHeight:52, borderBottomWidth:i===rows.length-1?0:StyleSheet.hairlineWidth, borderColor:colors.border, flexDirection:'row' as const, gap:8, alignItems:'center' as const };
      const content = <>
        <Text style={[t.note,{flex:1}]}>{label}</Text>
        <Text style={[t.body,{fontSize:15,lineHeight:22,fontWeight:'600',flexShrink:1,textAlign:'right',fontVariant:['tabular-nums']}]}>{value}</Text>
      </>;
      return <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${value}，编辑相关资料`} onPress={()=>onEdit(step)}
        style={({pressed})=>({...rowStyle,opacity:pressed?0.6:1})}>
        {content}<Icon name="chevron" color={colors.muted} size={16}/>
      </Pressable>;
    })}
    <View style={{marginTop:16}}><PillButton icon={state?.profile?'pencil':undefined} label={state?.profile?'编辑档案':'开始健康建档'} onPress={()=>onEdit(0)}/></View>
  </Card>;
}
const o = StyleSheet.create({
  card: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 2, borderRadius: 16, boxShadow: 'none' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  action: { minHeight: 44, minWidth: 48, flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  actionText: { color: colors.action, fontSize: 14, lineHeight: 20, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  metrics: { flexDirection: 'row', alignItems: 'stretch', gap: 8, paddingBottom: 10 },
  cell: { flex: 1, minWidth: 0, minHeight: 52, paddingTop: 4, gap: 3 },
  label: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  metricValue: { color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  target: { minHeight: 44, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  targetLabel: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 19 },
  targetValue: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'right' },
  empty: { color: colors.muted, fontSize: 14, lineHeight: 20, paddingTop: 2, paddingBottom: 14 },
  pressed: { opacity: 0.6 },
});
