import { useState } from 'react';
import { Keyboard, Platform, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import Svg, { Circle, Path } from 'react-native-svg';
import { OnboardingButton, OnboardingPressable, ui } from './OnboardingUI.tsx';
import { BodyRuler } from './BodyRuler.tsx';
import { colors as orea } from '../../ui/oura/index.tsx';
import { PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { ageOn, bodyMetrics, EXERCISE_LABELS, DAILY_ACTIVITY_LABELS, localDateKey, validBirthDate, effectiveProfile, type ProfileNumbers, type ProfileDetails } from '../../domain/health/profileDetails.ts';
import { GOAL_LABELS, type HealthInput } from '../../domain/health/nutritionPlan.ts';

export const PROFILE_STEPS = ['先来认识你','你的出生日期是？','了解你的身体','你平时运动多吗？','你的健康目标'] as const;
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
export function ProfileWizardStep({step,input,setInput,numbers,setNumbers,birth,setBirth,ageOnly,setAgeOnly,details,setDetails,now,disabled=false}: {
  step:number;input:HealthInput;setInput:(i:HealthInput)=>void;numbers:ProfileNumbers;setNumbers:(n:ProfileNumbers)=>void;
  birth:string;setBirth:(s:string)=>void;ageOnly:boolean;setAgeOnly:(v:boolean)=>void;details:ProfileDetails;setDetails:(v:ProfileDetails)=>void;now:number;disabled?:boolean;
}) {
  const t=useTextStyles();const {colors,numberFontLoaded}=useMoonlight();const {width,fontScale}=useWindowDimensions();
  const [help,setHelp]=useState(false);const [iosPicker,setIosPicker]=useState(false);const [pickerError,setPickerError]=useState(false);
  const today=localDateKey(now);const effective=effectiveProfile(input,numbers,birth,ageOnly,now);const metrics=bodyMetrics(effective);
  const field=(key:keyof ProfileNumbers,label:string)=> <View style={{gap:8}}><Text style={t.body}>{label}</Text><TextInput editable={!disabled} value={numbers[key]} onChangeText={(value)=>setNumbers({...numbers,[key]:value})}
    keyboardType={key==='age'?'number-pad':'decimal-pad'} accessibilityLabel={label} placeholder="可稍后补充" placeholderTextColor={colors.muted}
    maxLength={12} style={[styles.input,{fontFamily:numberFontLoaded?'Nunito_800ExtraBold':undefined,color:colors.ink,borderColor:colors.rule,backgroundColor:'#FFFFFF'}]}/></View>;
  const selectedDate=validBirthDate(birth,today)?new Date(Number(birth.slice(0,4)),Number(birth.slice(5,7))-1,Number(birth.slice(8,10)),12):new Date(now);
  const openDate=()=>{if(disabled)return;Keyboard.dismiss();setPickerError(false);if(Platform.OS==='android') {
    try { DateTimePickerAndroid.open({value:selectedDate,mode:'date',display:'spinner',maximumDate:new Date(now),minimumDate:new Date(1900,0,1,12),
      onChange:(event,date)=>{if(event.type==='set'&&date){setAgeOnly(false);setBirth(localDateKey(date.getTime()));}},onError:()=>setPickerError(true)}); }
    catch {setPickerError(true);}
  } else setIosPicker(true);};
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
    {step===1?<>
      {ageOnly?<><Text style={t.note}>当前仅保存年龄，没有推断出生日期。</Text>{field('age','年龄（周岁）')}</>:<>
        <View style={[ui.card,{padding:24,gap:16}]}>
          <Text style={[t.title,{textAlign:'center',fontFamily:numberFontLoaded?'Nunito_800ExtraBold':undefined}]}>{birth||'尚未选择日期'}</Text>
          <Text accessibilityLiveRegion="polite" style={[t.body,{textAlign:'center'}]}>{birth&&ageOn(birth,today)!==null?`当前 ${ageOn(birth,today)} 周岁`:'选择后显示当前年龄'}</Text>
          <OnboardingButton disabled={disabled} label="打开年月日滚轮" onPress={openDate}/>
        </View>
        <Text style={t.note}>也可直接输入完整日期。滚轮由系统提供，月份天数和闰年由本机再次校验。</Text>
        <TextInput editable={!disabled} accessibilityLabel="出生日期，年四位、月日两位，例如2000-02-29" value={birth} onChangeText={setBirth} placeholder="YYYY-MM-DD" placeholderTextColor={colors.muted} keyboardType="default" maxLength={10}
          style={[styles.input,{fontFamily:numberFontLoaded?'Nunito_800ExtraBold':undefined,color:colors.ink,borderColor:colors.rule,backgroundColor:'#FFFFFF'}]}/>
        {birth&&!validBirthDate(birth,today)?<Text accessibilityRole="alert" style={t.note}>请填写有效日期，不能晚于今天。</Text>:null}
        {iosPicker?<DateTimePicker value={selectedDate} mode="date" display="spinner" maximumDate={new Date(now)} minimumDate={new Date(1900,0,1)} onChange={(_,date)=>{if(date)setBirth(localDateKey(date.getTime()));}}/>:null}
        {pickerError?<Text accessibilityRole="alert" style={t.note}>系统选择器暂不可用，请使用日期输入框。</Text>:null}
      </>}
      <PillButton disabled={disabled} variant="text" label={ageOnly?'改为填写出生日期':'暂不提供生日，仅填写年龄'} onPress={()=>setAgeOnly(!ageOnly)}/>
    </>:null}
    {step===2?<>
      <BodyRuler label="身高" unit="cm" step={1} min={100} max={250} value={numbers.heightCm} onChange={value=>setNumbers({...numbers,heightCm:value})} disabled={disabled}/>
      <BodyRuler label="体重" unit="kg" min={25} max={350} value={numbers.weightKg} onChange={value=>setNumbers({...numbers,weightKg:value})} disabled={disabled}/>
      <Text style={t.note}>先确认身体指标的适用范围。</Text>
      {([['general','普通成人参考'],['special','有特殊生理或健康情况'],['unsure','不确定 / 暂不提供']] as const).map(([value,label])=><ProfileChoice disabled={disabled} key={value} label={label} selected={input.healthScope===value} onPress={()=>setInput({...input,healthScope:value})}/>)}
      <PillButton disabled={disabled} variant="text" label="查看适用范围" onPress={()=>setHelp(true)}/>
      <View style={[ui.card,{padding:24,gap:10}]}>
        <Text style={[t.title,{fontFamily:numberFontLoaded?'Nunito_800ExtraBold':undefined}]}>BMI {metrics?metrics.bmi.toFixed(1):'暂不评估'}</Text>
        {metrics?<><Text style={t.body}>{metrics.category}</Text><Text style={t.note}>中国标准（WS/T 428），20–64 岁普通成人参考，仅供筛查，不是诊断，也不是体脂率。</Text></>:<Text style={t.note}>需有效身高、体重、20–64岁年龄及普通成人适用声明。特殊情况不生成结论。</Text>}
      </View>
      {field('bodyFat','实际测量体脂率（%，可不填）')}
      <Text style={t.note}>只记录你提供的测量值，不从 BMI 推算体脂率，也不用于当前能量计算。</Text>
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
    <Sheet visible={help} title="适用范围" onClose={()=>setHelp(false)}>
      <Text style={t.body}>孕哺期、进食障碍、肾病、糖尿病用药、特殊生理情况或其他需要营养治疗、专业竞技训练时，请选特殊情况或不确定，不生成通用目标。</Text>
      <Text style={t.note}>当前能量参考只用于 19–64 岁并满足既有保守边界的人群；本页 BMI 分类采用中国标准（WS/T 428），适用于 20–64 岁普通成人。BMI 不能区分肌肉与脂肪，也不能诊断个人健康。</Text>
    </Sheet>
  </View>;
}
const styles=StyleSheet.create({input:{minHeight:56,borderWidth:1,borderRadius:20,padding:16,fontSize:18}});
