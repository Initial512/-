import { formatWeightKg } from '../../domain/health/bodyMeasurement.ts';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { bodyMetrics, DAILY_ACTIVITY_LABELS, EXERCISE_LABELS, HEALTH_SCOPE_LABELS } from '../../domain/health/profileDetails.ts';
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
  const rows=[['年龄',age===null?'待补充':`${age} 岁`,1],['身高',saved?.heightCm===null||saved?.heightCm===undefined?'待补充':`${Math.round(saved.heightCm)} cm`,2],
    ['体重',saved?.weightKg===null||saved?.weightKg===undefined?'待补充':`${formatWeightKg(saved.weightKg)} kg`,2],['BMI（中国标准）',metrics?variant === 'qingshi' ? metrics.bmi.toFixed(1) : `${metrics.bmi.toFixed(1)} · ${metrics.category}`:'暂不评估',2],
    ['活动水平',saved?.activity?DAILY_ACTIVITY_LABELS[saved.activity]:'待补充',3],['运动频率',exercise?EXERCISE_LABELS[exercise]:'待补充',3],
    ['已确认目标',targetText,4]] as const;
  if (variant === 'qingshi') {
    // 「我的」里的摘要：已确认目标单独成一条浅底，其余六项两列排开。整格可点，不再每格挂一个 ›。
    const target=rows[6]; const facts=rows.slice(0,6);
    return <Card style={o.card}>
      <View style={o.header}>
        <Text accessibilityRole="header" style={o.title}>{title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={onView ? '查看健康档案与目标' : '编辑档案'} onPress={onView ?? (() => onEdit(0))} hitSlop={6} style={({pressed}) => [o.action, {opacity: pressed ? 0.55 : 1}]}>
          <Text style={o.actionText}>{onView ? '查看' : state?.profile ? '编辑' : '开始建档'}</Text><Icon name="chevron" color={colors.action} size={16}/>
        </Pressable>
      </View>
      {!state ? <Text style={o.unavailable}>资料暂时无法读取，请进入后重试。</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${target[0]}，${target[1]}，编辑相关资料`} onPress={() => onEdit(target[2])} style={({pressed}) => [o.target, {opacity: pressed ? 0.6 : 1}]}>
        <Text style={o.targetLabel}>{target[0]}</Text><Text style={o.targetValue}>{target[1]}</Text>
      </Pressable>
      <View style={o.grid}>
        {facts.map(([label,value,step],i) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${value}，编辑相关资料`} onPress={() => onEdit(step)}
          style={({pressed}) => [o.cell, i < 4 && o.cellDivider, {opacity: pressed ? 0.6 : 1}]}>
          <Text style={o.cellLabel}>{label}</Text><Text numberOfLines={1} style={o.cellValue}>{value}</Text>
        </Pressable>)}
      </View>
      {footer}
    </Card>;
  }
  // 与首页营养卡同一张白卡；卡内标题与 SectionHeader 同级（19/700），每行尾部浅色 › 表示可点。
  return <Card style={{padding:20,paddingBottom:16,gap:0}}>
    <Text accessibilityRole="header" style={[t.title,{fontSize:19,lineHeight:26,marginBottom:6}]}>健康档案</Text>
    {!state?<Text style={t.note}>资料暂时无法读取，请进入后重试。</Text>:null}
    {[...rows.slice(0,6), ['营养目标适用性', saved?.healthScope ? HEALTH_SCOPE_LABELS[saved.healthScope] : '未记录', null] as const, rows[6]].map(([label,value,step],i)=>{
      const rowStyle = { minHeight:52, borderBottomWidth:i===rows.length?0:StyleSheet.hairlineWidth, borderColor:colors.border, flexDirection:'row' as const, gap:8, alignItems:'center' as const };
      const content = <>
        <Text style={[t.note,{flex:1}]}>{label}</Text>
        <Text style={[t.body,{fontSize:15,lineHeight:22,fontWeight:'600',flexShrink:1,textAlign:'right',fontVariant:['tabular-nums']}]}>{value}</Text>
      </>;
      if (step === null) return <View key={label} style={rowStyle}>{content}</View>;
      return <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${value}，编辑相关资料`} onPress={()=>onEdit(step)}
        style={({pressed})=>({...rowStyle,opacity:pressed?0.6:1})}>
        {content}<Icon name="chevron" color={colors.muted} size={16}/>
      </Pressable>;
    })}
    <View style={{marginTop:16}}><PillButton icon={state?.profile?'pencil':undefined} label={state?.profile?'编辑档案':'开始健康建档'} onPress={()=>onEdit(0)}/></View>
  </Card>;
}
const o = StyleSheet.create({
  card: { padding: 20, paddingBottom: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 },
  title: { flex: 1, color: colors.text, fontSize: 19, lineHeight: 26, fontWeight: '700' },
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2 },
  actionText: { color: colors.action, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  unavailable: { color: colors.muted, fontSize: 14, lineHeight: 22, marginBottom: 12 },
  target: { minHeight: 82, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: colors.surfaceRaised, justifyContent: 'center', gap: 4 },
  targetLabel: { color: colors.muted, fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.3 },
  targetValue: { color: colors.text, fontSize: 24, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'], flexShrink: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
  cell: { width: '50%', minHeight: 72, paddingVertical: 13, paddingRight: 8, justifyContent: 'center', gap: 4 },
  cellDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cellLabel: { color: colors.muted, fontSize: 12, lineHeight: 16 },
  cellValue: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
