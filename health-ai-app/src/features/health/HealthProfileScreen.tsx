import { initialProfileMode, confirmedProfileDestination } from './profileNavigation.ts';
import { emptyProfileDetails, effectiveProfile, type ProfileNumbers, type ProfileDetails } from '../../domain/health/profileDetails.ts';
import { ProfileWizardStep, PROFILE_STEPS } from './ProfileWizardStep.tsx';
import { OnboardingButton, OnboardingPressable, OnboardingScaffold, ui } from './OnboardingUI.tsx';
import { NumberText } from '../../ui/qingshi/Texture.tsx';
import { colors as qingshi } from '../../ui/qingshi/index.tsx';
import { ProfileSummary } from './ProfileSummary.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, AppState, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useBackInterceptor } from '../../ui/navigation/BackContext.tsx';
import { Callout, Panel, PillButton } from '../../ui/moonlight/Page.tsx';
import { TargetConfirmationActions } from './TargetConfirmationActions.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { assessHealth, emptyHealthInput, GOAL_LABELS, type HealthErrors, type HealthInput, type StoredPlanEstimate } from '../../domain/health/nutritionPlan.ts';
import { estimateFromPlan, PlanningError, type HealthPlanning, type PlanningState, type StoredPlan } from '../../application/healthPlanning.ts';

export function HealthAction({ label, onPress, disabled = false, primary = false, busy = false }: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; busy?: boolean }) {
  return <OnboardingButton label={label} onPress={onPress} disabled={disabled} primary={primary} busy={busy} />;
}
const STEP_INTROS = [
  '用于选择适合的能量估算公式。',
  null,
  null,
  null,
  '先选一个方向，确认目标前仍会展示完整估算结果。',
] as const;
const errorMessage = (error: unknown): string => {
  if (!(error instanceof PlanningError)) return '本地保存或读取失败，请重试。原有计划不会被本次失败覆盖。';
  return ({ invalid: '资料存在错误，请检查输入。', incomplete: '资料尚未完整，暂不能生成目标。', unsupported: '当前资料不适用通用估算，暂不生成目标。',
    stale: '资料或计划已变化，请重新打开档案并计算。', clock: '设备时间早于已保存记录，请校准时间后重试。', missing: '找不到此计划，请重新计算。', corrupt: '计划数据校验未通过，请重新计算。' })[error.code];
};

/** W2 / W3 / M3（W1-12）：沿用原有档案和目标逻辑，只换成月白整页；返回键由集中返回栈处理。 */
export function HealthProfileScreen({ planning, onExit, onReturnHome, onProfileCompleted, onboarding = false, initialStep }: {
  planning: HealthPlanning; onExit: () => Promise<void>; onReturnHome?: () => void;
  onProfileCompleted?: () => void; onboarding?: boolean; initialStep?: number;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const { width, fontScale } = useWindowDimensions();
  const stackedMacros = (Math.min(width, 560) - 88) / fontScale < 240;
  const text = { color: colors.ink, fontSize: 16, lineHeight: 24 };
  const muted = { color: colors.muted, fontSize: 14, lineHeight: 22 };
  const [state, setState] = useState<PlanningState | null>(null);
  const [mode, setMode] = useState<'overview' | 'edit' | 'confirm'>('overview');
  const [input, setInput] = useState<HealthInput>(emptyHealthInput);
  const [numbers, setNumbers] = useState<ProfileNumbers>({ age: '', heightCm: '', weightKg: '' });
  const [draftRevision,setDraftRevision]=useState<number|null>(null);
  const [details, setDetails] = useState<ProfileDetails>(emptyProfileDetails);
  const [step, setStep] = useState(Math.max(0,Math.min(4,initialStep ?? 0)));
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
    const healthScope = data.healthScope === 'general' || data.healthScope === null ? 'default_adult' : data.healthScope;
    setDraftRevision(revision); setInput({...data, healthScope}); setDetails(extra);
    setNumbers({ age: data.age?.toString() ?? '', heightCm: data.heightCm?.toString() ?? '', weightKg: data.weightKg?.toString() ?? '' });
  }, []);
  const reload = useCallback(async () => {
    const data = await planning.read(); setState(data); fill(data.profile?.input ?? emptyHealthInput(), data.profile?.details, data.profile?.revision ?? null); return data;
  }, [planning, fill]);
  useEffect(() => {
    let active = true;
    void planning.read().then((data) => {
      if (!active) return;
      setState(data); fill(data.profile?.input ?? emptyHealthInput(), data.profile?.details, data.profile?.revision ?? null); setMode(initialProfileMode(onboarding, initialStep));
    }).catch(() => { if (active) setMessage('本地档案读取失败，请重试。'); });
    return () => { active = false; };
  }, [planning, fill, initialStep, onboarding]);
  // Refresh review timing on resume; never overwrite an editing form.
  // 不再 30 秒轮询：「28 天复核」按天变化，回到前台读一次就够了。
  useEffect(() => {
    if (mode !== 'overview') return;
    let active = true;
    const refreshTiming = () => {
      if (AppState.currentState !== 'active') return;
      void planning.read().then((data) => { if (active) setState(data); })
        .catch(() => { if (active) setMessage('本地档案读取失败，请返回首页后重试。'); });
    };
    const sub = AppState.addEventListener('change', (value) => { if (value === 'active') refreshTiming(); });
    return () => { active = false; sub.remove(); };
  }, [planning, mode]);
  const exit = useCallback(async () => {
    if (saving.current) return;
    saving.current=true; setBusy(true);
    try { await planning.skipOnboarding(); await onExit(); }
    catch (e) { setMessage(errorMessage(e)); saving.current=false; setBusy(false); }
  }, [planning, onExit]);
  // 返回键：确认页 → 修改；修改（已有档案）→ 概览；否则离开（首次使用时等于「稍后建档」，原逻辑）
  const back = useCallback(() => {
    if(saving.current)return;
    if (mode === 'confirm') { setMode('edit'); setStep(4); setPreview(null); }
    else if (mode === 'edit' && step > 0) { Keyboard.dismiss(); setStep(step-1); }
    else if (mode === 'edit' && !onboarding) { setMode('overview'); }
    else void exit();
  }, [mode, onboarding, step, exit]);
  useBackInterceptor(true, back);
  const perform = async (fn: () => Promise<void>) => {
    if (saving.current) return;
    saving.current=true; setBusy(true); setMessage(null);
    try { await fn(); } catch (e) { setMessage(errorMessage(e)); }
    finally { saving.current=false; setBusy(false); }
  };
  const draft = effectiveProfile(input, numbers);
  const assessment = assessHealth(draft);
  const canPreview = assessment.kind === 'eligible';
  const canSkip = onboarding && !state?.profile;
  const stepMessage = canSkip ? '请先完成当前步骤，或选择稍后完善。' : '请完善当前步骤后继续。';
  const save = async (calculate: boolean) => {
    Keyboard.dismiss();
    const extra: ProfileDetails = { ...details };
    if (assessment.kind === 'invalid') {
      setErrors(assessment.errors);
      setStep(assessment.errors.age || assessment.errors.healthScope ? 1 : 2);
      setMessage('请修正标出的输入错误。');
      return;
    }
    if (calculate && assessment.kind !== 'eligible') { setMessage(assessment.reasons.join('\n')); return; }
    await perform(async () => {
      const profile = await planning.save(draft, draftRevision, extra);
      const next = await reload();
      if (calculate) {
        const target = await planning.preview(profile.revision);
        setPreview(target); setMode('confirm');
      } else {
        setMode('overview');
        setMessage(next.current
          ? '档案已保存。当前不生成营养目标，原目标已暂停，历史记录仍保留。'
          : '档案已保存在本机，当前不生成营养目标。你仍可以开始记录饮食。');
        if (assessment.kind === 'unsupported') onProfileCompleted?.();
      }
    });
  };
  const nextStep=()=>{
    Keyboard.dismiss();
    const nextErrors: HealthErrors = {};
    if (step === 0 && !draft.sex) nextErrors.sex = '请选择男或女。';
    if (step === 1 && draft.age === null) nextErrors.age = '请输入年龄。';
    if (step === 2 && draft.heightCm === null) nextErrors.heightCm = '请输入身高。';
    if (step === 2 && draft.weightKg === null) nextErrors.weightKg = '请输入体重。';
    if (step === 3 && !draft.activity) nextErrors.activity = '请选择一天里的整体活动水平。';
    if (step === 1 && assessment.errors.age) nextErrors.age = assessment.errors.age;
    if (step === 2) {
      if (assessment.errors.heightCm) nextErrors.heightCm = assessment.errors.heightCm;
      if (assessment.errors.weightKg) nextErrors.weightKg = assessment.errors.weightKg;
    }
    if (Object.keys(nextErrors).length) { setErrors(nextErrors); setMessage(stepMessage); return; }
    setMessage(null);setErrors({});setStep(Math.min(4,step+1));
  };
  let estimate: StoredPlanEstimate | null = null;
  if (preview) { try { estimate = estimateFromPlan(preview); } catch { /* Repository rejects corrupt drafts. */ } }
  const footer=state && mode==='edit'?<View style={s.stack}>
    {step<4?<HealthAction primary label="继续" disabled={busy} onPress={nextStep}/>:
      <HealthAction primary busy={busy} label={canPreview ? '保存并预览参考目标' : '保存档案（暂不生成目标）'} disabled={busy}
        onPress={()=>{void save(canPreview);}}/>}
  </View>:mode==='confirm'&&preview?(estimate?<TargetConfirmationActions busy={busy}
    onBack={() => { setPreview(null); setStep(4); setMode('edit'); }}
    onConfirm={() => { void perform(async () => {
      await planning.confirm(preview.id);
      await reload();
      if (confirmedProfileDestination(onboarding) === 'home') await onExit();
      else { setPreview(null); setMode('overview'); }
      onProfileCompleted?.();
    }); }} />:
    <HealthAction label="返回修改资料" disabled={busy} onPress={() => { setPreview(null); setStep(4); setMode('edit'); }} />):mode === 'overview' && onReturnHome ? <HealthAction primary label="返回首页" onPress={onReturnHome} /> : undefined;
  // Android resizes the app window for the keyboard. iOS needs keyboard padding.
  return <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><OnboardingScaffold step={mode === 'edit' ? step : undefined} title={mode === 'confirm' ? '确认营养目标' : mode === 'edit' ? PROFILE_STEPS[step]! : '健康档案与目标'}
    footer={footer} scrollFooter={mode === 'confirm'} progress={state && mode === 'edit' ? <View accessibilityRole="tablist" style={{flexDirection:'row',gap:8}}>
        {PROFILE_STEPS.map((title,index)=><OnboardingPressable key={title} accessibilityRole="tab" accessibilityState={{selected:step===index}} accessibilityLabel={`第${index+1}步，${title}`} disabled={busy}
          onPress={()=>{Keyboard.dismiss();setStep(index);setMessage(null);}} style={{flex:1,minHeight:44,justifyContent:'center'}}>
          <View style={{height:5,borderRadius:3,backgroundColor:step===index?qingshi.blue:index<step?'#A8C9F5':'#DFE7F0'}}/>
        </OnboardingPressable>)}
      </View> : undefined} onBack={back} backLabel={onboarding && !state?.profile && mode === 'edit' && step === 0 ? '稍后建档，返回' : '返回上一页'}>
    {message ? <View accessibilityLiveRegion="polite"><Callout tone="warn" body={message} /></View> : null}
    {!state ? <View style={s.stack}>{!message ? <ActivityIndicator /> : null}<HealthAction label="重试读取" onPress={() => { void perform(async () => { await reload(); setMode(initialProfileMode(onboarding, initialStep)); }); }} disabled={busy} /></View> : null}
    {state && mode === 'edit' ? <>
      {STEP_INTROS[step] ? <Text style={muted}>{STEP_INTROS[step]}</Text> : null}
      <Animated.View style={{opacity:phase}}><ProfileWizardStep step={step} input={input} setInput={setInput} numbers={numbers} setNumbers={setNumbers}
        details={details} setDetails={setDetails} disabled={busy}/></Animated.View>
      {step === 4 && !canPreview && !message ? <Text style={muted}>{assessment.reasons.join('\n')}</Text> : null}
      {Object.values(errors).map((error,index)=><Text key={index} accessibilityRole="alert" style={muted}>{error}</Text>)}
    </> : null}
    {state && mode === 'overview' ? <>
      <View style={s.stack}>
        <ProfileSummary state={state} now={planning.now()} onEdit={(target)=>{setStep(target);setErrors({});setMessage(null);setMode('edit');}}/>
      </View>
    </> : null}
    {mode === 'confirm' && preview ? <>
      <Panel style={[ui.card,s.targetCard]}>
        {estimate ? <>
          <Text style={text}>{estimate.input.goal ? GOAL_LABELS[estimate.input.goal] : '营养参考'}</Text>
          <Text style={{color:qingshi.muted,fontSize:13,lineHeight:18,fontWeight:'600',letterSpacing:0.4}}>每日目标</Text>
          <View style={s.kcalRow}>
            <NumberText value={estimate.kcal} style={s.kcalValue} />
            <Text style={s.kcalUnit}>kcal/天</Text>
          </View>
          <View style={[s.macros, stackedMacros && s.macrosStacked]}>
            {([['蛋白质', estimate.protein], ['脂肪', estimate.fat], ['碳水', estimate.carbs]] as const).map(([label, value], index) => (
              <View key={label} style={stackedMacros ? s.macroRow : [s.macroColumn, index > 0 && s.macroDivider]}>
                <Text style={s.macroLabel}>{label}</Text>
                <NumberText value={value} decimals={1} style={s.macroValue}><Text style={s.macroUnit}> g</Text></NumberText>
              </View>
            ))}
          </View>
        </> : <Text style={text}>草稿校验失败，请返回重新计算。</Text>}
      </Panel>
    </> : null}
    {canSkip && mode==='edit' ? <PillButton variant="text" label="稍后完善，先去记录" disabled={busy} onPress={() => { void exit(); }} /> : null}
  </OnboardingScaffold></KeyboardAvoidingView>;
}
const s = StyleSheet.create({
  stack: { gap: 14 }, card: { gap: 14, padding: 20, borderRadius: 24 },
  targetCard: { padding: 24, gap: 20 },
  heading: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  kcalRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 4 },
  kcalValue: { fontSize: 48, lineHeight: 58, color: qingshi.text, letterSpacing: -1.2, maxWidth: '100%' },
  kcalUnit: { fontSize: 14, fontWeight: '600', color: qingshi.muted },
  macros: { flexDirection: 'row', paddingTop: 20, borderTopWidth: StyleSheet.hairlineWidth, borderColor: qingshi.border },
  macrosStacked: { flexDirection: 'column', gap: 8, paddingTop: 12 },
  macroColumn: { flex: 1, alignItems: 'center', gap: 6 },
  macroDivider: { borderLeftWidth: 1, borderColor: qingshi.border },
  macroRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 },
  macroLabel: { color: qingshi.muted, fontSize: 12, lineHeight: 18 },
  macroValue: { color: qingshi.text, fontSize: 20, maxWidth: '100%' },
  macroUnit: { color: qingshi.muted, fontSize: 12 },
});
