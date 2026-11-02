import { formatWeightKg } from '../../domain/health/bodyMeasurement.ts';
import { Pressable, Text, View } from 'react-native';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { ageOn, bodyMetrics, localDateKey, DAILY_ACTIVITY_LABELS } from '../../domain/health/profileDetails.ts';
import { GlassSurface } from '../../ui/moonlight/Glass.tsx';
import { PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Card, colors } from '../../ui/oura/index.tsx';

export function ProfileSummary({state,now,onEdit,onWeightTrend,variant='moonlight'}: {state:PlanningState|null;now:number;onEdit:(step:number)=>void;onWeightTrend?:()=>void;variant?:'moonlight'|'oura'}) {
  const t=useTextStyles();const saved=state?.profile?.input;
  const age=state?.profile?.details?.birthDate?ageOn(state.profile.details.birthDate,localDateKey(now)):saved?.age??null;
  const metrics=saved?bodyMetrics({...saved,age}):null;
  const rows=[['年龄',age===null?'待补充':`${age} 岁`,1],['身高',saved?.heightCm===null||saved?.heightCm===undefined?'待补充':`${Math.round(saved.heightCm)} cm`,2],
    ['体重',saved?.weightKg===null||saved?.weightKg===undefined?'待补充':`${formatWeightKg(saved.weightKg)} kg`,2],['BMI（中国标准）',metrics?`${metrics.bmi.toFixed(1)} · ${metrics.category}`:'暂不评估',2],
    ['活动水平',saved?.activity?DAILY_ACTIVITY_LABELS[saved.activity]:'待补充',3],['已确认目标',state?.current?`${state.current.kcal_target} kcal / 天`:'尚未确认',4]] as const;
  if (variant === 'oura') return <Card style={{padding: 20}}>
    <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 18}}>
      <View style={{flex: 1, gap: 4}}><Text accessibilityRole="header" style={{color: colors.text, fontSize: 19, fontWeight: '700'}}>健康档案</Text><Text style={{color: colors.muted, fontSize: 13}}>你的身体数据与目标</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel={state?.profile ? '编辑档案' : '开始健康建档'} onPress={() => onEdit(0)} style={({pressed}) => ({paddingVertical: 10, paddingHorizontal: 12, opacity: pressed ? 0.6 : 1})}>
        <Text style={{color: colors.text, fontSize: 15, fontWeight: '700'}}>{state?.profile ? '编辑' : '开始建档'}</Text>
      </Pressable>
    </View>
    {!state ? <Text style={{color: colors.muted, fontSize: 14, marginBottom: 12}}>资料暂时无法读取，请进入后重试。</Text> : null}
    <View style={{flexDirection: 'row', flexWrap: 'wrap'}}>
      {rows.map(([label,value,step]) => label === '体重' ? <View key={label} style={{width:'50%',borderTopWidth:1,borderColor:colors.border}}><Card onPress={onWeightTrend??(()=>onEdit(2))} accessibilityLabel={`体重，${value}，${onWeightTrend?'查看体重趋势':'编辑相关资料'}`} style={{padding:0,paddingTop:13,paddingBottom:12,paddingRight:8,minHeight:71,borderWidth:0,borderRadius:0,boxShadow:'none',backgroundColor:'transparent'}}><Text style={{color:colors.muted,fontSize:12,marginBottom:6}}>{label}</Text><View style={{flexDirection:'row',alignItems:'center',gap:6}}><Text style={{color:colors.text,fontSize:16,lineHeight:23,fontWeight:'600'}}>{value}</Text><Icon name="chevron" color="#B6BECB" size={16}/></View></Card></View> : <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${value}，编辑相关资料`} onPress={() => onEdit(step)}
        style={({pressed}) => ({width: '50%', minHeight: 72, paddingTop: 13, paddingBottom: 12, paddingRight: 8, borderTopWidth: 1, borderColor: colors.border, opacity: pressed ? 0.6 : 1})}>
        <Text style={{color: colors.muted, fontSize: 12, marginBottom: 6}}>{label}</Text><View style={{flexDirection:'row',alignItems:'center',gap:6}}><Text style={{color: colors.text, fontSize: 16, lineHeight: 23, fontWeight: '600',flexShrink:1}}>{value}</Text><Icon name="chevron" color="#B6BECB" size={16}/></View>
      </Pressable>)}
    </View>
    {saved?.age !== null && saved?.age !== undefined && !state?.profile?.details?.birthDate ? <Text style={{color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 8}}>年龄为保存时填写值，尚未提供生日。</Text> : null}
  </Card>;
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
