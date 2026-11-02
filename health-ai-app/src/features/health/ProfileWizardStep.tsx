import { Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { OnboardingPressable, ui } from './OnboardingUI.tsx';
import { BodyRuler } from './BodyRuler.tsx';
import { colors as orea } from '../../ui/oura/index.tsx';
import { useTextStyles } from '../../ui/moonlight/Page.tsx';
import { EXERCISE_LABELS, DAILY_ACTIVITY_LABELS, type ProfileNumbers, type ProfileDetails } from '../../domain/health/profileDetails.ts';
import { GOAL_LABELS, type HealthInput } from '../../domain/health/nutritionPlan.ts';

export const PROFILE_STEPS = ['先来认识你','你的年龄是？','了解你的身体','你平时运动多吗？','你的健康目标'] as const;
function PersonCard({ female, selected, onPress, disabled }: { female: boolean; selected: boolean; onPress: () => void; disabled: boolean }) {
  const t=useTextStyles();
  return <OnboardingPressable style={{flex:1}} accessibilityRole="radio" accessibilityState={{selected,disabled}} disabled={disabled}
    accessibilityLabel={female?'女性公式参数':'男性公式参数'} onPress={onPress}>
    <View style={[ui.card,{minHeight:204,alignItems:'center',justifyContent:'center',borderWidth:selected?2:1,borderColor:selected?orea.text:'rgba(23,36,59,0.05)',backgroundColor:'#FFFFFF'}]}>
      <View style={{alignSelf:'flex-end'}}><ChoiceMark selected={selected}/></View>
      <Svg width={60} height={76} viewBox="0 0 60 76" fill="none" stroke={selected?orea.text:'#9AA4B2'} strokeWidth={2} strokeLinecap="round" accessible={false}>
        <Circle cx={30} cy={20} r={11}/>
        <Path d={female?'M17 20C15 3 45 3 43 20M15 58l5-18q10-10 20 0l5 18ZM25 59v12M35 59v12':'M14 68V44q0-12 16-12t16 12v24M22 47v24M38 47v24'}/>
      </Svg>
      <Text style={[t.body,{fontWeight:'700'}]}>{female?'女性参数':'男性参数'}</Text>
    </View>
  </OnboardingPressable>;
}
function ChoiceMark({selected}:{selected:boolean}) {
  return <View style={{width:22,height:22,borderRadius:11,borderWidth:selected?0:1.5,borderColor:'#A6B5C7',backgroundColor:selected?orea.text:'transparent',alignItems:'center',justifyContent:'center'}}>
    {selected?<Svg width={14} height={14} viewBox="0 0 14 14" accessible={false}><Path d="M3 7l2.5 2.5L11 4" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/></Svg>:null}
  </View>;
}
export function ProfileChoice({label,selected,onPress,disabled=false}: {label:string;selected:boolean;onPress:()=>void;disabled?:boolean}) {
  const t=useTextStyles();
  return <OnboardingPressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress}
    style={[ui.card,{minHeight:62,padding:18,borderWidth:selected?2:1,borderColor:selected?orea.text:'rgba(23,36,59,0.05)',backgroundColor:'#FFFFFF',flexDirection:'row',gap:14,alignItems:'center'}]}>
    <Text style={[t.body,{flex:1,fontWeight:selected?'700':'500'}]}>{label}</Text><ChoiceMark selected={selected}/>
  </OnboardingPressable>;
}
export function ProfileWizardStep({step,input,setInput,numbers,setNumbers,details,setDetails,disabled=false}: {
  step:number;input:HealthInput;setInput:(i:HealthInput)=>void;numbers:ProfileNumbers;setNumbers:(n:ProfileNumbers)=>void;
  details:ProfileDetails;setDetails:(v:ProfileDetails)=>void;disabled?:boolean;
}) {
  const t=useTextStyles();const {width,fontScale}=useWindowDimensions();
  return <View style={{gap:20}}>
    {step===0?<>
      <Text style={t.note}>选择公式使用的研究参数。</Text>
      <View style={{flexDirection:fontScale>1.3||width<360?'column':'row',gap:16}}>
        <PersonCard disabled={disabled} female={false} selected={input.sex==='male'} onPress={()=>setInput({...input,sex:'male'})}/>
        <PersonCard disabled={disabled} female selected={input.sex==='female'} onPress={()=>setInput({...input,sex:'female'})}/>
      </View>
      <ProfileChoice disabled={disabled} label="不适用 / 暂不提供" selected={input.sex==='not_applicable'} onPress={()=>setInput({...input,sex:'not_applicable'})}/>
      <Text style={t.note}>仅供适用的能量公式使用，不代表性别认同。暂不提供也可以保存档案。</Text>
    </>:null}
    {step===1?<BodyRuler label="年龄" unit="岁" step={1} min={1} max={120} defaultValue={30} integerOnly value={numbers.age} onChange={value=>setNumbers({...numbers,age:value})} disabled={disabled}/>:null}
    {step===2?<>
      <BodyRuler label="身高" unit="cm" step={1} min={100} max={250} value={numbers.heightCm} onChange={value=>setNumbers({...numbers,heightCm:value})} disabled={disabled}/>
      <BodyRuler label="体重" unit="kg" min={25} max={350} value={numbers.weightKg} onChange={value=>setNumbers({...numbers,weightKg:value})} disabled={disabled}/>
    </>:null}
    {step===3?<>
      <Text style={t.body}>每周运动次数</Text>
      {Object.entries(EXERCISE_LABELS).map(([value,label])=><ProfileChoice disabled={disabled} key={value} label={label} selected={details.exerciseFrequency===value} onPress={()=>setDetails({...details,exerciseFrequency:value as keyof typeof EXERCISE_LABELS})}/>)}
      <Text style={[t.body,{marginTop:12}]}>一天里的整体活动</Text>
      {(Object.entries(DAILY_ACTIVITY_LABELS) as [keyof typeof DAILY_ACTIVITY_LABELS,string][]).map(([value,label])=><ProfileChoice disabled={disabled} key={value} label={label} selected={input.activity===value} onPress={()=>setInput({...input,activity:value})}/>)}
      <Text style={t.note}>参考目标沿用所选的全天活动系数，不按每周运动次数自动推断消耗，也不重复叠加运动热量。</Text>
    </>:null}
    {step===4?<>
      {Object.entries(GOAL_LABELS).map(([value,label])=><ProfileChoice disabled={disabled} key={value} label={label} selected={input.goal===value} onPress={()=>setInput({...input,goal:value as keyof typeof GOAL_LABELS})}/>)}
      <Text style={t.note}>保存档案不会更改已确认目标。资料适用时，可预览参考目标，再由你确认启用。</Text>
    </>:null}
  </View>;
}
