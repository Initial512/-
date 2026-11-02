import { formatWeightKg, roundWeightKg } from '../../domain/health/bodyMeasurement.ts';
import { useId, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, colors, FadeIn, shadow } from '../../ui/oura/index.tsx';
import { BackgroundWash, NumberText } from '../../ui/oura/Texture.tsx';
import { GlassIconButton } from '../../ui/moonlight/Glass.tsx';
import { weightSeriesStats } from '../preview/mockWeightData.ts';
import type { WeightPeriod, WeightTrendData, WeightSeries } from '../preview/mockWeightData.ts';

const orange = '#FFA94F';
const periods: readonly { key: WeightPeriod; label: string }[] = [{key:'day',label:'日'},{key:'week',label:'周'},{key:'month',label:'月'}];
const bands = [{label:'偏瘦',color:'#9C92F5'},{label:'正常',color:'#4BD5BA'},{label:'超重',color:'#FFBC68'},{label:'肥胖',color:'#F58CA6'}];
function SampleTag() { return <Text style={s.sample}>示例数据</Text>; }
function TrendChart({ series }: { series: WeightSeries }) {
  const id = `area${useId().replace(/\W/g,'')}`;
  const values = series.points.map(p => p.kg);
  const low = Math.floor(Math.min(...values) - 0.5);
  const high = Math.ceil(Math.max(...values) + 0.5);
  const points = series.points.map((p,i) => ({x:12+i*260/(values.length-1),y:20+(high-p.kg)/(high-low)*142}));
  const line = points.reduce((path,p,i) => {
    if (!i) return `M ${p.x} ${p.y}`;
    const prev = points[i-1]!; const mid = (prev.x+p.x)/2;
    return `${path} C ${mid} ${prev.y}, ${mid} ${p.y}, ${p.x} ${p.y}`;
  },'');
  const last = points[points.length-1]!;
  return <View accessible accessibilityLabel={`${series.title}，示例体重趋势，${series.points.map(p=>`${p.label} ${formatWeightKg(p.kg)}公斤`).join('，')}`}>
    <Svg width="100%" height={200} viewBox="0 0 320 214" accessible={false}>
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={orange} stopOpacity={0.24}/><Stop offset="1" stopColor={orange} stopOpacity={0}/></LinearGradient></Defs>
      {[high,(high+low)/2,low].map((n,i)=><Line key={`line${i}`} x1={12} x2={282} y1={20+i*71} y2={20+i*71} stroke="#EAF0F5" strokeDasharray="3 4"/>)}
      {[high,(high+low)/2,low].map((n,i)=><SvgText fontFamily="sans-serif" key={i} x={314} y={24+i*71} textAnchor="end" fontSize={11} fill="#697588">{formatWeightKg(n)}</SvgText>)}
      <Path d={`${line} L ${last.x} 170 L 12 170 Z`} fill={`url(#${id})`}/>
      <Path d={line} fill="none" stroke={orange} strokeWidth={3} strokeLinecap="round"/>
      <Circle cx={last.x} cy={last.y} r={10} fill={orange} fillOpacity={0.16}/>
      {points.map((p,i)=><Circle key={i} cx={p.x} cy={p.y} r={i===points.length-1?5:3.8} fill={orange} stroke="white" strokeWidth={2}/>)}
      {series.points.map((p,i)=><SvgText fontFamily="sans-serif" key={i} x={points[i]!.x} y={201} textAnchor="middle" fontSize={11} fill="#697588">{p.label}</SvgText>)}
    </Svg>
  </View>;
}

/** Presentation only: all measurements and historical series arrive through props. */
export function WeightTrendScreen({ data, onBack }: { data: WeightTrendData; onBack: () => void }) {
  const [period,setPeriod] = useState<WeightPeriod>('week');
  const [progressWidth,setProgressWidth] = useState(300);
  const inset = useSafeAreaInsets();
  const id = `weight${useId().replace(/\W/g,'')}`;
  const series = data.series[period];
  const { averageKg: avg, deltaKg: delta } = weightSeriesStats(series);
  const progress = data.initialKg === data.targetKg ? 1 : Math.max(0,Math.min(1,(data.currentKg-data.initialKg)/(data.targetKg-data.initialKg)));
  const progressX = 1 + (progressWidth - 2) * progress;
  const bmi = data.bmi;
  // Adult reference bands match the profile's existing 18.5 / 25 / 30 cutoffs.
  const band = bmi===null?null:bmi<18.5?0:bmi<25?1:bmi<30?2:3;
  const bmiPosition = bmi===null?0:bmi<18.5?(bmi/18.5)*25:bmi<25?25+(bmi-18.5)/6.5*25:bmi<30?50+(bmi-25)/5*25:75+(bmi-30)/10*25;
  return <View style={{flex:1,backgroundColor:colors.background,paddingTop:inset.top}}>
    <BackgroundWash/>
    <View style={s.header}><GlassIconButton icon="back" label="返回我的" onPress={onBack}/><Text accessibilityRole="header" style={s.title}>体重趋势</Text><View style={{width:44}}/></View>
    <ScrollView contentContainerStyle={[s.content,{paddingBottom:inset.bottom+28}]}>
      <FadeIn style={{gap:12}}>
        <View accessibilityRole="tablist" style={s.tabs}>{periods.map(p=><Card key={p.key} accessibilityLabel={`按${p.label}查看体重趋势${period===p.key?'，已选中':''}`} onPress={()=>setPeriod(p.key)} style={[s.tab,period===p.key?s.selected:s.unselected]}><Text style={[s.tabText,{color:period===p.key?colors.text:colors.muted}]}>{p.label}</Text></Card>)}</View>
        <Text style={s.date}>{series.title}</Text>
        <Card style={{padding:16}}>
          <View style={s.row}><Text style={s.label}>当前体重</Text>{data.sample.current?<SampleTag/>:null}</View>
          <NumberText value={roundWeightKg(data.currentKg)} decimals={1} style={s.weight} accessibilityLabel={`当前体重 ${formatWeightKg(data.currentKg)} 公斤`}><Text style={s.unit}> kg</Text></NumberText>
          <View onLayout={event=>setProgressWidth(event.nativeEvent.layout.width)} style={{height:34,marginTop:6}} accessible accessibilityLabel={`从初始 ${formatWeightKg(data.initialKg)} 公斤到目标 ${formatWeightKg(data.targetKg)} 公斤，进度 ${Math.round(progress*100)}%，初始与目标为示例数据`}>
            <Svg width="100%" height={34}><Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#FFAD62"/><Stop offset="1" stopColor="#FFD16C"/></LinearGradient></Defs><Rect x={1} y={13} width={progressWidth-2} height={14} rx={7} fill={orange} fillOpacity={0.12}/><Rect x={1} y={13} width={Math.max(1,(progressWidth-2)*progress)} height={14} rx={7} fill={`url(#${id})`}/><Line x1={progressX} x2={progressX} y1={1} y2={33} stroke="#FFCB8D"/><Circle cx={progressX} cy={20} r={10} fill={orange} stroke="white" strokeWidth={3}/></Svg>
          </View>
          <View style={s.row}><Text style={s.meta}>初始 {formatWeightKg(data.initialKg)} kg</Text><Text style={s.meta}>目标 {formatWeightKg(data.targetKg)} kg</Text></View>
          {data.sample.initial||data.sample.target?<View style={{alignItems:'flex-end',marginTop:4}}><SampleTag/></View>:null}
        </Card>
        <Card style={{padding:16}}>
          <View style={s.row}><Text style={s.bmiTitle}>BMI <NumberText value={bmi} decimals={1}/></Text><Text style={{color:colors.text,fontSize:14,fontWeight:'600'}}>{band===null?'暂不评估':bands[band]!.label}</Text></View>
          <View style={{marginTop:10,paddingTop:10}} accessible accessibilityLabel={`BMI ${bmi?.toFixed(1)??'未知'}，${band===null?'暂不评估':bands[band]!.label}，成人参考`}>
            {bmi!==null?<View style={[s.pointer,{left:`${Math.max(2,Math.min(98,bmiPosition))}%`}]}/>:null}
            <View style={s.bands}>{bands.map(b=><View key={b.label} style={{flex:1,height:10,backgroundColor:b.color}}/>)}</View>
            <View style={[s.row,{marginTop:8}]}>{bands.map(b=><Text key={b.label} style={s.bandLabel}>{b.label}</Text>)}</View>
          </View>
          <View style={[s.row,{marginTop:8}]}><Text style={s.footnote}>20岁及以上参考 · 身高 {Math.round(data.heightCm)} cm</Text>{data.sample.current||data.sample.height?<SampleTag/>:null}</View>
        </Card>
        <Card style={{padding:16}}>
          <View style={s.row}><Text style={s.label}>平均体重</Text>{data.sample.history?<SampleTag/>:null}</View>
          <View style={[s.row,{alignItems:'baseline',marginTop:5}]}><NumberText value={roundWeightKg(avg)} decimals={1} style={s.average}><Text style={s.smallUnit}> kg</Text></NumberText><Text style={s.delta}>{roundWeightKg(delta)>0?'+':''}{formatWeightKg(delta)} kg <Text style={s.footnote}>{series.comparison}</Text></Text></View>
          <View style={{marginTop:14}}><TrendChart series={series}/></View>
        </Card>
      </FadeIn>
    </ScrollView>
  </View>;
}
const s = StyleSheet.create({
  header:{paddingHorizontal:20,paddingVertical:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  title:{fontSize:21,fontWeight:'700',color:colors.text}, content:{paddingHorizontal:20,paddingTop:4,width:'100%',maxWidth:600,alignSelf:'center'},
  tabs:{flexDirection:'row',backgroundColor:'#EEF3F8',borderRadius:28,padding:4,gap:4},tab:{flex:1,padding:0,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:24},
  selected:{backgroundColor:'white',boxShadow:shadow},unselected:{backgroundColor:'transparent',borderColor:'transparent',boxShadow:'none'},tabText:{fontSize:16,fontWeight:'700'},
  date:{textAlign:'center',fontSize:14,fontWeight:'600',color:colors.text,marginVertical:2},row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},
  label:{fontSize:14,color:colors.muted,fontWeight:'500'},sample:{fontSize:11,lineHeight:17,color:colors.muted,backgroundColor:'#F2F5F8',paddingHorizontal:7,borderRadius:5},
  weight:{fontSize:50,lineHeight:60,color:colors.text,marginTop:3},unit:{fontSize:22,fontWeight:'600',color:colors.muted,fontFamily:undefined},meta:{fontSize:13,color:colors.muted},
  bmiTitle:{fontSize:17,color:colors.text,fontWeight:'700'},pointer:{position:'absolute',top:0,marginLeft:-4,width:0,height:0,borderLeftWidth:4,borderRightWidth:4,borderTopWidth:6,borderLeftColor:'transparent',borderRightColor:'transparent',borderTopColor:colors.text},
  bands:{flexDirection:'row',gap:2,borderRadius:5,overflow:'hidden'},bandLabel:{fontSize:11,color:colors.muted,flex:1,textAlign:'center'},footnote:{fontSize:11,color:colors.muted,fontWeight:'400'},
  average:{fontSize:26,color:colors.text},smallUnit:{fontSize:12,color:colors.muted,fontFamily:undefined,fontWeight:'600'},delta:{fontSize:13,color:colors.text,fontWeight:'600'},
});
