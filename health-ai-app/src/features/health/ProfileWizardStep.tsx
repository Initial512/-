import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { OnboardingPressable, ui } from './OnboardingUI.tsx';
import { BodyRuler } from './BodyRuler.tsx';
import { colors as qingshi, shadow } from '../../ui/qingshi/index.tsx';
import { useTextStyles } from '../../ui/moonlight/Page.tsx';
import { EXERCISE_LABELS, DAILY_ACTIVITY_LABELS, type ProfileNumbers, type ProfileDetails } from '../../domain/health/profileDetails.ts';
import { GOAL_LABELS, type HealthInput } from '../../domain/health/nutritionPlan.ts';
import { EnergyBar } from '../../ui/qingshi/Texture.tsx';
import { bmiPosition, calculateBmi, classifyBmi } from '../../domain/health/bmi.ts';

export const PROFILE_STEPS = ['先来认识你','你的年龄是？','了解你的身体','你平时运动多吗？','你的健康目标'] as const;
function PersonCard({ female, selected, onPress, disabled }: { female: boolean; selected: boolean; onPress: () => void; disabled: boolean }) {
  const t=useTextStyles();
  const accent=female?'#E56792':'#3986E9';
  const tint=female?'#FDEBF2':'#EAF3FF';
  return <OnboardingPressable style={{flex:1}} accessibilityRole="radio" accessibilityState={{selected,disabled}} disabled={disabled}
    accessibilityLabel={female?'女':'男'} onPress={onPress}>
    <View style={[ui.card,{minHeight:184,alignItems:'center',justifyContent:'center',gap:12,borderWidth:selected?2:1,borderColor:selected?accent:'rgba(23,36,59,0.05)',backgroundColor:'#FFFFFF'}]}>
      <View style={{alignSelf:'flex-end'}}><ChoiceMark selected={selected} color={accent}/></View>
      <View style={{width:88,height:88,borderRadius:44,alignItems:'center',justifyContent:'center',backgroundColor:tint}}>
        <Svg width={50} height={50} viewBox="0 0 56 56" fill="none" stroke={accent} strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
          {female?<><Circle cx={25} cy={22} r={15}/><Path d="M25 37v16M17 45h16"/></>:<><Circle cx={22} cy={34} r={15}/><Path d="M33 23 51 5M39 5h12v12"/></>}
        </Svg>
      </View>
      <Text style={[t.body,{fontWeight:'700'}]}>{female?'女':'男'}</Text>
    </View>
  </OnboardingPressable>;
}
function ChoiceMark({selected,color=qingshi.text}:{selected:boolean;color?:string}) {
  return <View style={{width:22,height:22,borderRadius:11,borderWidth:selected?0:1.5,borderColor:'#A6B5C7',backgroundColor:selected?color:'transparent',alignItems:'center',justifyContent:'center'}}>
    {selected?<Svg width={14} height={14} viewBox="0 0 14 14" accessible={false}><Path d="M3 7l2.5 2.5L11 4" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/></Svg>:null}
  </View>;
}
export function ProfileChoice({label,selected,onPress,disabled=false}: {label:string;selected:boolean;onPress:()=>void;disabled?:boolean}) {
  const t=useTextStyles();
  return <OnboardingPressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress}
    style={[ui.card,{minHeight:62,padding:18,borderWidth:selected?2:1,borderColor:selected?qingshi.text:'rgba(23,36,59,0.05)',backgroundColor:'#FFFFFF',flexDirection:'row',gap:14,alignItems:'center'}]}>
    <Text style={[t.body,{flex:1,fontWeight:selected?'700':'500'}]}>{label}</Text><ChoiceMark selected={selected}/>
  </OnboardingPressable>;
}
/**
 * 一组单选：同一张白卡里分行，不再一个选项一张带阴影的卡。选中行浅底 + 粗体 + 实心勾。
 * 每行仍是独立的 radio，读屏与测试按选项名找得到。
 */
function ChoiceList<K extends string>({options,value,onSelect,disabled}: {options:readonly (readonly [K,string])[];value:K|null|undefined;onSelect:(k:K)=>void;disabled:boolean}) {
  return <View accessibilityRole="radiogroup" style={list.card}>
    {options.map(([key,label],i)=>{const selected=value===key;return <OnboardingPressable key={key} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{selected,disabled}} disabled={disabled}
      onPress={()=>onSelect(key)} style={[list.row,i>0&&list.divider,selected&&list.rowOn]}>
      <Text style={[list.text,selected&&list.textOn]}>{label}</Text><ChoiceMark selected={selected}/>
    </OnboardingPressable>;})}
  </View>;
}
const list=StyleSheet.create({
  card:{backgroundColor:'#FFFFFF',borderRadius:18,borderWidth:1,borderColor:'rgba(23,36,59,0.05)',boxShadow:shadow,overflow:'hidden'},
  row:{minHeight:56,paddingHorizontal:18,paddingVertical:14,flexDirection:'row',alignItems:'center',gap:14},
  divider:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:qingshi.border},
  rowOn:{backgroundColor:qingshi.surfaceRaised},
  text:{flex:1,color:qingshi.text,fontSize:16,lineHeight:24},textOn:{fontWeight:'700'},
  label:{color:qingshi.muted,fontSize:13,lineHeight:18,fontWeight:'600',marginBottom:-8},
});
function BmiPreview({heightCm,weightKg}:{heightCm:string;weightKg:string}) {
  const height=heightCm.trim()?Number(heightCm):null;
  const weight=weightKg.trim()?Number(weightKg):null;
  const bmi=calculateBmi(weight,height);
  const band=classifyBmi(bmi);
  const position=bmi===null?null:bmiPosition(bmi);
  return <View testID="onboarding-bmi" accessible accessibilityLabel={`BMI ${bmi===null?'未知':bmi.toFixed(1)}，${band?.label??'—'}，中国标准`} style={[ui.card,{padding:16,gap:10}]}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',columnGap:12}}>
      <Text style={{color:qingshi.text,fontSize:16,fontWeight:'700'}}>BMI · 中国标准</Text>
      <View style={{flexDirection:'row',alignItems:'baseline',gap:10}}>
        <Text style={{color:qingshi.text,fontSize:28,lineHeight:34,fontWeight:'800',fontVariant:['tabular-nums']}}>{bmi===null?'—':bmi.toFixed(1)}</Text>
        <Text style={{color:band?.textColor??qingshi.muted,fontSize:14,fontWeight:'700'}}>{band?.label??'—'}</Text>
      </View>
    </View>
    <EnergyBar value={position} variant="scale" />
  </View>;
}
export function ProfileWizardStep({step,input,setInput,numbers,setNumbers,details,setDetails,disabled=false}: {
  step:number;input:HealthInput;setInput:(i:HealthInput)=>void;numbers:ProfileNumbers;setNumbers:(n:ProfileNumbers)=>void;
  details:ProfileDetails;setDetails:(v:ProfileDetails)=>void;disabled?:boolean;
}) {
  const {width,fontScale}=useWindowDimensions();
  return <View style={{gap:20}}>
    {step===0?<>
      <View style={{flexDirection:fontScale>1.3||width<360?'column':'row',gap:16}}>
        <PersonCard disabled={disabled} female={false} selected={input.sex==='male'} onPress={()=>setInput({...input,sex:'male'})}/>
        <PersonCard disabled={disabled} female selected={input.sex==='female'} onPress={()=>setInput({...input,sex:'female'})}/>
      </View>
      <ProfileChoice disabled={disabled} label="不适用 / 暂不提供" selected={input.sex==='not_applicable'} onPress={()=>setInput({...input,sex:'not_applicable'})}/>
    </>:null}
    {step===1?<BodyRuler label="年龄" unit="岁" step={1} min={1} max={120} defaultValue={30} integerOnly value={numbers.age} onChange={value=>setNumbers({...numbers,age:value})} disabled={disabled}/>:null}
    {step===2?<>
      <BodyRuler label="身高" unit="cm" step={1} min={100} max={250} value={numbers.heightCm} onChange={value=>setNumbers({...numbers,heightCm:value})} disabled={disabled}/>
      <BodyRuler label="体重" unit="kg" min={25} max={350} value={numbers.weightKg} onChange={value=>setNumbers({...numbers,weightKg:value})} disabled={disabled}/>
      <BmiPreview heightCm={numbers.heightCm} weightKg={numbers.weightKg}/>
    </>:null}
    {step===3?<>
      <Text style={list.label}>每周运动次数</Text>
      <ChoiceList disabled={disabled} options={Object.entries(EXERCISE_LABELS) as [keyof typeof EXERCISE_LABELS,string][]} value={details.exerciseFrequency} onSelect={value=>setDetails({...details,exerciseFrequency:value})}/>
      <Text style={[list.label,{marginTop:8}]}>一天里的整体活动</Text>
      <ChoiceList disabled={disabled} options={Object.entries(DAILY_ACTIVITY_LABELS) as [keyof typeof DAILY_ACTIVITY_LABELS,string][]} value={input.activity} onSelect={value=>setInput({...input,activity:value})}/>
    </>:null}
    {step===4?<>
      <ChoiceList disabled={disabled} options={Object.entries(GOAL_LABELS) as [keyof typeof GOAL_LABELS,string][]} value={input.goal} onSelect={value=>setInput({...input,goal:value})}/>
      <Text style={list.label}>营养目标适用性</Text>
      <Text style={list.text}>普通成人参考目标仅适用于 19–64 岁。孕哺期、疾病营养治疗、进食障碍或特殊生理情况，请选择“有特殊情况”；不确定时请选择“不确定”。</Text>
      <ChoiceList disabled={disabled} options={[
        ['general','适用普通成人参考目标'], ['special','有特殊情况，暂不生成目标'], ['unsure','不确定，暂不生成目标'],
      ] as const} value={input.healthScope} onSelect={value=>setInput({...input,healthScope:value})}/>
    </>:null}
  </View>;
}
