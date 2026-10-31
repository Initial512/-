import { Pressable, Text, View } from 'react-native';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { ageOn, bodyMetrics, localDateKey, DAILY_ACTIVITY_LABELS } from '../../domain/health/profileDetails.ts';
import { GlassSurface } from '../../ui/moonlight/Glass.tsx';
import { PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';

export function ProfileSummary({state,now,onEdit}: {state:PlanningState|null;now:number;onEdit:(step:number)=>void}) {
  const t=useTextStyles();const saved=state?.profile?.input;
  const age=state?.profile?.details?.birthDate?ageOn(state.profile.details.birthDate,localDateKey(now)):saved?.age??null;
  const metrics=saved?bodyMetrics({...saved,age}):null;
  const rows=[['年龄',age===null?'待补充':`${age} 岁`,1],['身高',saved?.heightCm===null||saved?.heightCm===undefined?'待补充':`${saved.heightCm} cm`,2],
    ['体重',saved?.weightKg===null||saved?.weightKg===undefined?'待补充':`${saved.weightKg} kg`,2],['BMI',metrics?`${metrics.bmi.toFixed(1)} · 成人参考`:'暂不评估',2],
    ['活动水平',saved?.activity?DAILY_ACTIVITY_LABELS[saved.activity]:'待补充',3],['已确认目标',state?.current?`${state.current.kcal_target} kcal / 天`:'尚未确认',4]] as const;
  return <GlassSurface live={false} radius={28} style={{padding:20,gap:16}}>
    <Text accessibilityRole="header" style={t.title}>健康档案</Text>
    {!state?<Text style={t.note}>资料暂时无法读取，请进入后重试。</Text>:null}
    {rows.map(([label,value,step])=><Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${value}，编辑相关资料`} onPress={()=>onEdit(step)}
      style={{minHeight:48,flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8,alignItems:'center'}}>
      <Text style={t.note}>{label}</Text><Text style={[t.body,{flexShrink:1}]}>{value}</Text>
    </Pressable>)}
    {saved?.age !== null && saved?.age !== undefined && !state?.profile?.details?.birthDate ? <Text style={t.note}>年龄为保存时填写值，尚未提供生日。</Text> : null}
    <View><PillButton label={state?.profile?'编辑档案':'开始健康建档'} onPress={()=>onEdit(0)}/></View>
  </GlassSurface>;
}
