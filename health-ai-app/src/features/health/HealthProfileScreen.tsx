import { emptyProfileDetails, ageOn, localDateKey, validBirthDate, effectiveProfile, type ProfileNumbers, type ProfileDetails } from '../../domain/health/profileDetails.ts';
import { ProfileWizardStep, PROFILE_STEPS } from './ProfileWizardStep.tsx';
import { OnboardingButton, OnboardingPressable, OnboardingScaffold, ui } from './OnboardingUI.tsx';
import { NumberText } from '../../ui/oura/Texture.tsx';
import { colors as orea } from '../../ui/oura/index.tsx';
import { ProfileSummary } from './ProfileSummary.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, AppState, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useBackInterceptor } from '../../app/navigation/BackContext.tsx';
import { Callout, Panel, PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { assessHealth, emptyHealthInput, parseHealthNumber, type HealthErrors, type HealthInput } from '../../domain/health/nutritionPlan.ts';
import { confirmNutritionPlan, estimateFromPlan, loadPlanningState, PlanningError, prepareNutritionPlan, saveHealthProfile, skipHealthOnboarding,
  type PlanningState, type StoredPlan } from '../../infrastructure/persistence/healthRepository.ts';
import type { SqlDatabase } from '../../infrastructure/persistence/sqlDatabase.ts';

export function HealthAction({ label, onPress, disabled = false, primary = false, busy = false }: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; busy?: boolean }) {
  return <OnboardingButton label={label} onPress={onPress} disabled={disabled} primary={primary} busy={busy} />;
}
const errorMessage = (error: unknown): string => {
  if (!(error instanceof PlanningError)) return '本地保存或读取失败，请重试。原有计划不会被本次失败覆盖。';
  return ({ invalid: '资料存在错误，请检查输入。', incomplete: '资料尚未完整，暂不能生成目标。', unsupported: '当前资料不适用通用估算，暂不生成目标。',
    stale: '资料或计划已变化，请重新打开档案并计算。', clock: '设备时间早于已保存记录，请校准时间后重试。', missing: '找不到此计划，请重新计算。', corrupt: '计划数据校验未通过，请重新计算。' })[error.code];
};

export function PlanningCard({ state, onOpen }: { state: PlanningState | null; onOpen: () => void }) {
  const { colors } = useMoonlight();
  return <View style={[s.card, { backgroundColor: colors.tint }]}>
    <Text style={[s.heading, { color: colors.ink }]}>健康档案与营养目标</Text>
    <Text style={{ color: colors.muted }}>
      {!state ? '档案暂时无法读取，请打开重试。' : state.review?.clockReversed ? '设备时间早于计划确认时间，请校准；不会自动调整目标。'
        : state.review?.due ? '已到 28 天复核时间。请确认维持原目标，或更新资料后重新计算。'
          : state.profile?.eligibility === 'unsupported' ? '目前资料不适用通用估算，首页暂不展示旧目标。'
            : state.profile?.eligibility === 'incomplete' ? '档案待补充，暂不展示个人目标。'
              : state.current && state.profile?.revision !== state.current.profile_revision ? '档案已修改，原计划保留；新目标需重新计算并确认。'
                : state.current ? `当前计划版本 ${state.current.version ?? '旧版'} · 目标为生活方式参考估算`
                  : state.profile ? '档案已保存，计算并确认后目标才生效。' : '建立本机健康档案，生成可复核的参考目标；也可稍后设置。'}
    </Text>
    <HealthAction label={state?.review?.due ? '复核营养目标' : state?.profile ? '查看健康档案' : '开始健康建档'} onPress={onOpen} />
  </View>;
}

/** W2 / W3 / M3（W1-12）：沿用原有档案和目标逻辑，只换成月白整页；返回键由集中返回栈处理。 */
export function HealthProfileScreen({ db, now, newId, onExit, onboarding = false, initialStep }: { db: SqlDatabase; now: () => number; newId: () => string; onExit: () => Promise<void>; onboarding?: boolean; initialStep?: number }) {
  const { colors, reduceMotion } = useMoonlight();
  const text = { color: colors.ink, fontSize: 16, lineHeight: 24 };
  const muted = { color: colors.muted, fontSize: 14, lineHeight: 22 };
  const [state, setState] = useState<PlanningState | null>(null);
  const [mode, setMode] = useState<'overview' | 'edit' | 'confirm'>('overview');
  const [input, setInput] = useState<HealthInput>(emptyHealthInput);
  const [numbers, setNumbers] = useState<ProfileNumbers>({ age: '', heightCm: '', weightKg: '', bodyFat: '' });
  const [draftRevision,setDraftRevision]=useState<number|null>(null);
  const [details, setDetails] = useState<ProfileDetails>(emptyProfileDetails);
  const [birth, setBirth] = useState('');
  const [ageOnly, setAgeOnly] = useState(false);
  const [step, setStep] = useState(Math.max(0,Math.min(4,initialStep ?? 0)));
  const [historyOpen,setHistoryOpen]=useState(false);
  const [methodOpen,setMethodOpen]=useState(false);
  const [phase] = useState(()=>new Animated.Value(1));
  const saving=useRef(false);
  useEffect(() => {
    if (mode !== 'edit') return;
    phase.setValue(reduceMotion ? 1 : 0.7);
    const animation=Animated.timing(phase,{toValue:1,duration:reduceMotion?0:180,useNativeDriver:true});animation.start();
    AccessibilityInfo.announceForAccessibility(`第 ${step+1} 步，共 5 步。${PROFILE_STEPS[step]}`);
    return ()=>animation.stop();
  },[step,mode,phase,reduceMotion]);
  const [errors, setErrors] = useState<HealthErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<StoredPlan | null>(null);
  const fill = useCallback((data: HealthInput, extra: ProfileDetails = emptyProfileDetails(), revision: number|null = null) => {
    setDraftRevision(revision); setInput(data); setDetails(extra); setBirth(extra.birthDate ?? ''); setAgeOnly(!extra.birthDate && data.age !== null);
    setNumbers({ age: data.age?.toString() ?? '', heightCm: data.heightCm?.toString() ?? '', weightKg: data.weightKg?.toString() ?? '', bodyFat: extra.measuredBodyFatPercent?.toString() ?? '' });
  }, []);
  const reload = useCallback(async () => {
    const data = await loadPlanningState(db, now()); setState(data); fill(data.profile?.input ?? emptyHealthInput(), data.profile?.details, data.profile?.revision ?? null); return data;
  }, [db, now, fill]);
  useEffect(() => {
    let active = true;
    void loadPlanningState(db, now()).then((data) => {
      if (!active) return;
      setState(data); fill(data.profile?.input ?? emptyHealthInput(), data.profile?.details, data.profile?.revision ?? null); setMode(data.profile && initialStep === undefined ? 'overview' : 'edit');
    }).catch(() => { if (active) setMessage('本地档案读取失败，请重试。'); });
    return () => { active = false; };
  }, [db, now, fill, initialStep]);
  // Refresh review timing on resume and while overview stays open; never overwrite an editing form.
  useEffect(() => {
    if (mode !== 'overview') return;
    let active = true;
    const refreshTiming = () => {
      if (AppState.currentState !== 'active') return;
      void loadPlanningState(db, now()).then((data) => { if (active) setState(data); })
        .catch(() => { if (active) setMessage('本地档案读取失败，请返回首页后重试。'); });
    };
    const timer = setInterval(refreshTiming, 30_000);
    const sub = AppState.addEventListener('change', (value) => { if (value === 'active') refreshTiming(); });
    return () => { active = false; clearInterval(timer); sub.remove(); };
  }, [db, now, mode]);
  const exit = useCallback(async () => {
    if (saving.current) return;
    saving.current=true; setBusy(true);
    try { await skipHealthOnboarding(db); await onExit(); }
    catch (e) { setMessage(errorMessage(e)); saving.current=false; setBusy(false); }
  }, [db, onExit]);
  // 返回键：确认页 → 修改；修改（已有档案）→ 概览；否则离开（首次使用时等于「稍后建档」，原逻辑）
  const back = useCallback(() => {
    if(saving.current)return;
    if (mode === 'confirm') { setMode('edit'); setStep(4); setPreview(null); }
    else if (mode === 'edit' && step > 0) { Keyboard.dismiss(); setStep(step-1); }
    else if (mode === 'edit' && state?.profile) { setMode('overview'); }
    else void exit();
  }, [mode, state, step, exit]);
  useBackInterceptor(true, back);
  const perform = async (fn: () => Promise<void>) => {
    if (saving.current) return;
    saving.current=true; setBusy(true); setMessage(null);
    try { await fn(); } catch (e) { setMessage(errorMessage(e)); }
    finally { saving.current=false; setBusy(false); }
  };
  const save = async (calculate: boolean) => {
    Keyboard.dismiss();
    const data = effectiveProfile(input,numbers,birth,ageOnly,now());
    if (!ageOnly && birth && (!validBirthDate(birth,localDateKey(now())) || ageOn(birth,localDateKey(now()))!>120)) { setStep(1); setMessage('请核对出生日期，不能晚于今天且年龄不能超过120岁。'); return; }
    const fat=parseHealthNumber(numbers.bodyFat);
    if (fat!==null && (!Number.isFinite(fat)||fat<0||fat>100)) { setStep(2); setMessage('测量体脂率需为0–100之间的数值，或留空。'); return; }
    const extra:ProfileDetails={...details,birthDate:ageOnly?null:birth||null,measuredBodyFatPercent:fat};
    const assessment = assessHealth(data); setErrors(assessment.errors);
    if (assessment.kind === 'invalid') { setStep(assessment.errors.age ? 1 : 2); setMessage('请修正标出的输入错误。'); return; }
    if (calculate && assessment.kind !== 'eligible') { setMessage(assessment.reasons.join('\n')); return; }
    await perform(async () => {
      const profile = await saveHealthProfile(db, data, draftRevision, now(), extra);
      const next = await reload();
      if (calculate) {
        const draft = await prepareNutritionPlan(db, newId(), profile.revision, now());
        setPreview(draft); setMode('confirm');
      } else {
        setMode('overview'); setMessage(next.profile?.eligibility === 'eligible' ? '档案已保存。当前目标不会自动变化。' : assessment.reasons.join('\n'));
      }
    });
  };
  const assessment = state?.profile ? assessHealth(state.profile.input) : null;
  const draftAssessment=assessHealth(effectiveProfile(input,numbers,birth,ageOnly,now()));
  const ageChanged=!!state?.profile?.details?.birthDate && ageOn(state.profile.details.birthDate,localDateKey(now()))!==state.profile.input.age;
  const nextStep=()=>{Keyboard.dismiss();setMessage(null);setErrors({});setStep(Math.min(4,step+1));};
  let estimate = null;
  if (preview) { try { estimate = estimateFromPlan(preview); } catch { /* Repository rejects corrupt drafts. */ } }
  const footer=state && mode==='edit'?<View style={s.stack}>
    {step<4?<HealthAction primary label="继续" disabled={busy} onPress={nextStep}/>:
      <HealthAction primary busy={busy} label={draftAssessment.kind==='eligible'?'保存并预览参考目标':'仅保存档案，不改变目标'} disabled={busy}
        onPress={()=>{void save(draftAssessment.kind==='eligible');}}/>}
  </View>:mode==='confirm'&&preview&&estimate?<HealthAction primary busy={busy} label={busy?'正在确认…':'确认并启用这份目标'} disabled={busy||ageChanged}
    onPress={()=>{void perform(async()=>{await confirmNutritionPlan(db, preview.id, now());await reload();await onExit();});}}/>:undefined;
  return <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':'height'}><OnboardingScaffold step={mode === 'edit' ? step : undefined} title={mode === 'confirm' ? '确认营养目标' : mode === 'edit' ? PROFILE_STEPS[step]! : '健康档案与目标'}
    footer={footer} progress={state && mode === 'edit' ? <View accessibilityRole="tablist" style={{flexDirection:'row',gap:8,marginTop:-8}}>
        {PROFILE_STEPS.map((title,index)=><OnboardingPressable key={title} accessibilityRole="tab" accessibilityState={{selected:step===index}} accessibilityLabel={`第${index+1}步，${title}`} disabled={busy}
          onPress={()=>{Keyboard.dismiss();setStep(index);setMessage(null);}} style={{flex:1,minHeight:44,justifyContent:'center'}}>
          <View style={{height:5,borderRadius:3,backgroundColor:step===index?orea.blue:index<step?'#A8C9F5':'#DFE7F0'}}/>
        </OnboardingPressable>)}
      </View> : undefined} onBack={back} backLabel={onboarding && !state?.profile && mode === 'edit' && step === 0 ? '稍后建档，返回' : '返回上一页'}>
    <Text style={muted}>{mode==='edit' ? ['资料仅保存在本机，目标由你确认后生效。','用于按年龄选择适用的估算范围。','用于计算 BMI 和估算静息能量。','用于估算每日活动消耗。','先预览参考目标，再由你确认启用。'][step] : '目标由你确认后生效，28 天后复核。'}</Text>
    {message ? <View accessibilityLiveRegion="polite"><Callout tone="warn" body={message} /></View> : null}
    {!state ? <View style={s.stack}>{!message ? <ActivityIndicator /> : null}<HealthAction label="重试读取" onPress={() => { void perform(async () => { const data = await reload(); setMode(data.profile && initialStep === undefined ? 'overview' : 'edit'); }); }} disabled={busy} /></View> : null}
    {state && mode === 'edit' ? <>
      <Animated.View style={{opacity:phase}}><ProfileWizardStep step={step} input={input} setInput={setInput} numbers={numbers} setNumbers={setNumbers}
        birth={birth} setBirth={setBirth} ageOnly={ageOnly} setAgeOnly={setAgeOnly} details={details} setDetails={setDetails} now={now()} disabled={busy}/></Animated.View>
      {step===4 && draftAssessment.kind!=='eligible'?<Text style={muted}>{draftAssessment.reasons[0]} · 仍可保存可用资料。</Text>:null}
      {Object.values(errors).map((error,index)=><Text key={index} accessibilityRole="alert" style={muted}>{error}</Text>)}
    </> : null}
    {state && mode === 'overview' ? <>
      <View style={s.stack}>
        <ProfileSummary state={state} now={now()} onEdit={(target)=>{setStep(target);setErrors({});setMessage(null);setMode('edit');}}/>
        {ageChanged?<Text style={muted}>年龄已随生日变化。请编辑并保存资料后重新预览；原目标不会自动覆盖。</Text>:null}
        <HealthAction label="计算新的参考目标" disabled={busy || ageChanged || assessment?.kind !== 'eligible'} onPress={() => { void perform(async () => {
          const draft = await prepareNutritionPlan(db, newId(), state.profile!.revision, now()); setPreview(draft); setMode('confirm');
        }); }} />
        {state.draft ? <HealthAction label="查看尚未确认的草稿" disabled={busy || ageChanged} onPress={() => { setPreview(state.draft); setMode('confirm'); }} /> : null}
      </View>
      <HealthAction label="查看已确认目标与历史" onPress={()=>setHistoryOpen(true)}/>
      <Sheet visible={historyOpen} title="目标与历史" onClose={()=>setHistoryOpen(false)}>
      <View style={s.stack}>
        <Text style={[s.heading, text]}>已确认计划</Text>
        <Text style={text}>{state.current ? `${state.current.kcal_target} kcal · 蛋白质 ${state.current.protein_g} g · 脂肪 ${state.current.fat_g} g · 碳水 ${state.current.carbs_g} g` : '尚无已确认目标'}</Text>
        {state.current ? <Text style={muted}>版本 {state.current.version ?? '旧版'} · 确认于 {new Date(state.current.confirmed_at!).toLocaleString()}。修改档案不会覆盖这份历史计划；资料不完整或不适用时首页暂不展示它。</Text> : null}
        {state.review ? <Text style={muted}>{state.review.clockReversed ? '设备时间已回拨，请校准后再操作。' : state.review.due ? '已到 28 天复核时间。没有连续体重趋势时不自动调整，请核实当前体重和活动。' : `下次复核：${new Date(state.review.dueAt).toLocaleDateString()}`}</Text> : null}
        {state.review?.due ? <HealthAction label="保持原目标并预览确认" disabled={busy || ageChanged || state.profile?.revision !== state.current?.profile_revision || assessment?.kind !== 'eligible'} onPress={() => { void perform(async () => {
          const draft = await prepareNutritionPlan(db, newId(), state.profile!.revision, now(), 'keep'); setPreview(draft); setMode('confirm');
        }); }} /> : null}
        {state.review?.due && state.profile?.revision !== state.current?.profile_revision ? <Text style={muted}>档案已变化，请用新资料重新计算；不静默沿用旧资料。</Text> : null}
        <Text style={muted}>最近 20 份已确认计划（全部历史保存在本机）</Text>
        {state.history.map((p) => <Text key={p.id} style={muted}>历史版本 {p.version ?? '旧版'}：{p.kcal_target} kcal · {new Date(p.confirmed_at!).toLocaleDateString()}</Text>)}
      </View>
      </Sheet>
    </> : null}
    {mode === 'confirm' && preview ? <>
      <Panel style={ui.card}>
        {estimate ? <>
          <Text style={{color:orea.muted,fontSize:13}}>每日目标</Text>
          <NumberText value={estimate.kcal} style={{fontSize:40,lineHeight:54,color:orea.text}}><Text style={{fontSize:14,fontWeight:'700',color:orea.muted}}> kcal/天</Text></NumberText>
          <View style={{flexDirection:'row'}}>{([['蛋白质',estimate.protein],['脂肪',estimate.fat],['碳水',estimate.carbs]] as const).map(([label,value],i)=><View key={label} style={{flex:1,alignItems:'center',gap:6,borderLeftWidth:i?1:0,borderColor:'#EEF1F5'}}>
            <Text style={{color:orea.muted,fontSize:12}}>{label}</Text><NumberText value={value} decimals={1} style={{fontSize:18,color:orea.text}}><Text style={{fontSize:12,color:orea.muted}}> g</Text></NumberText>
          </View>)}</View>
        </> : <Text style={text}>草稿校验失败，请返回重新计算。</Text>}
      </Panel>
      {estimate ? <>
        <OnboardingPressable accessibilityRole="button" accessibilityLabel="计算方式" onPress={()=>setMethodOpen(true)} style={{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><Text style={{color:orea.text,fontSize:15,fontWeight:'700'}}>计算方式</Text><Text style={{color:orea.muted,fontSize:22}}>›</Text></OnboardingPressable>
        <Sheet opaque visible={methodOpen} title="计算方式" onClose={()=>setMethodOpen(false)}>
          <Text style={text}>静息能量约 {Math.round(estimate.restingKcal)} kcal × 活动系数 {estimate.activityFactor} = 维持参考约 {Math.round(estimate.maintenanceKcal)} kcal；目标系数 {estimate.goalFactor}。热量取整至 10 kcal，宏量至 0.1 g。</Text>
          <Text style={muted}>依据：Mifflin–St Jeor（1990）；EFSA 活动系数；成人 AMDR 范围内选择蛋白质 20%、脂肪 30%、碳水 50%。减脂/增重的 ±10% 是保守起始策略，不是临床处方。</Text>
          <Text style={muted}>这是生活方式参考估算，不是实测消耗或实际摄入，不承诺个人准确性。确认后从当前时间生效，28 天后再复核；原餐食快照不受影响。</Text>
        </Sheet>
      </> : null}
      <PillButton variant="text" label="返回修改（暂不启用）" disabled={busy} onPress={() => { setPreview(null); setStep(4); setMode('edit'); }} />
    </> : null}
    {mode==='edit' && step===4 ? <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12}}>
      {draftAssessment.kind==='eligible'?<OnboardingPressable accessibilityRole="button" accessibilityLabel="仅保存档案，不改变目标" disabled={busy} onPress={()=>{void save(false);}} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:orea.text,fontSize:15,fontWeight:'700'}}>仅保存档案</Text></OnboardingPressable>:null}
      {!state?.profile?<PillButton variant="text" label="稍后建档" disabled={busy} onPress={()=>{void exit();}}/>:null}
    </View> : !state?.profile && mode==='edit' ? <PillButton variant="text" label="稍后建档，先去拍照记录" disabled={busy} onPress={() => { void exit(); }} /> : null}
  </OnboardingScaffold></KeyboardAvoidingView>;
}
const s = StyleSheet.create({
  stack: { gap: 14 }, card: { gap: 14, padding: 20, borderRadius: 24 },
  heading: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
});
