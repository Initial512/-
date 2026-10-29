import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useBackInterceptor } from '../../app/navigation/BackContext.tsx';
import { Callout, PageScaffold, Panel, PillButton } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { ACTIVITIES, ACTIVITY_LABELS, assessHealth, emptyHealthInput, GOAL_LABELS, parseHealthNumber, type HealthErrors, type HealthInput } from '../../domain/health/nutritionPlan.ts';
import { confirmNutritionPlan, estimateFromPlan, loadPlanningState, PlanningError, prepareNutritionPlan, saveHealthProfile, skipHealthOnboarding,
  type PlanningState, type StoredPlan } from '../../infrastructure/persistence/healthRepository.ts';
import type { SqlDatabase } from '../../infrastructure/persistence/sqlDatabase.ts';

/** W1-12：月白单选行（VISUAL_SPEC §12）：左侧 20 圆点，选中为深色实心圆点 + 白圈。 */
function Choice({ label, selected, onPress, disabled = false }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean }) {
  const { colors } = useMoonlight();
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected, disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [s.choice, { borderColor: colors.rule, backgroundColor: pressed ? colors.pressed : 'transparent' }, disabled && { opacity: 0.45 }]}>
    <View style={[s.radio, { borderColor: colors.ink, backgroundColor: selected ? colors.ink : 'transparent' }]}>{selected ? <View style={s.radioDot} /> : null}</View>
    <Text style={{ color: colors.ink, fontSize: 16, lineHeight: 24, flex: 1 }}>{label}</Text>
  </Pressable>;
}
export function HealthAction({ label, onPress, disabled = false, primary = false }: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean }) {
  return <PillButton label={label} onPress={onPress} disabled={disabled} variant={primary ? 'primary' : 'secondary'} />;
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
export function HealthProfileScreen({ db, now, newId, onExit, onboarding = false }: { db: SqlDatabase; now: () => number; newId: () => string; onExit: () => Promise<void>; onboarding?: boolean }) {
  const { colors } = useMoonlight();
  const text = { color: colors.ink, fontSize: 16, lineHeight: 24 };
  const muted = { color: colors.muted, fontSize: 14, lineHeight: 22 };
  const [state, setState] = useState<PlanningState | null>(null);
  const [mode, setMode] = useState<'overview' | 'edit' | 'confirm'>('overview');
  const [input, setInput] = useState<HealthInput>(emptyHealthInput);
  const [numbers, setNumbers] = useState({ age: '', heightCm: '', weightKg: '' });
  const [errors, setErrors] = useState<HealthErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<StoredPlan | null>(null);
  const fill = useCallback((data: HealthInput) => {
    setInput(data); setNumbers({ age: data.age?.toString() ?? '', heightCm: data.heightCm?.toString() ?? '', weightKg: data.weightKg?.toString() ?? '' });
  }, []);
  const reload = useCallback(async () => {
    const data = await loadPlanningState(db, now()); setState(data); fill(data.profile?.input ?? emptyHealthInput()); return data;
  }, [db, now, fill]);
  useEffect(() => {
    let active = true;
    void loadPlanningState(db, now()).then((data) => {
      if (!active) return;
      setState(data); fill(data.profile?.input ?? emptyHealthInput()); setMode(data.profile ? 'overview' : 'edit');
    }).catch(() => { if (active) setMessage('本地档案读取失败，请重试。'); });
    return () => { active = false; };
  }, [db, now, fill]);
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
    if (busy) return;
    setBusy(true);
    try { await skipHealthOnboarding(db); await onExit(); }
    catch (e) { setMessage(errorMessage(e)); setBusy(false); }
  }, [busy, db, onExit]);
  // 返回键：确认页 → 修改；修改（已有档案）→ 概览；否则离开（首次使用时等于「稍后建档」，原逻辑）
  const back = useCallback(() => {
    if (mode === 'confirm') { setMode('edit'); setPreview(null); }
    else if (mode === 'edit' && state?.profile) { fill(state.profile.input); setMode('overview'); }
    else void exit();
  }, [mode, state, fill, exit]);
  useBackInterceptor(true, back);
  const perform = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setMessage(null);
    try { await fn(); } catch (e) { setMessage(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const save = async (calculate: boolean) => {
    const data: HealthInput = { ...input, age: parseHealthNumber(numbers.age), heightCm: parseHealthNumber(numbers.heightCm), weightKg: parseHealthNumber(numbers.weightKg) };
    const assessment = assessHealth(data); setErrors(assessment.errors);
    if (assessment.kind === 'invalid') { setMessage('请修正标出的输入错误。'); return; }
    if (calculate && assessment.kind !== 'eligible') { setMessage(assessment.reasons.join('\n')); return; }
    await perform(async () => {
      const profile = await saveHealthProfile(db, data, state?.profile?.revision ?? null, now());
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
  let estimate = null;
  if (preview) { try { estimate = estimateFromPlan(preview); } catch { /* hide invalid preview; confirmation repository rejects it */ } }
  return <PageScaffold title={mode === 'confirm' ? '确认营养目标' : mode === 'edit' ? (state?.profile ? '修改健康档案' : '建立健康档案') : '健康档案与目标'}
    onBack={back} backLabel={onboarding && !state?.profile && mode !== 'confirm' ? '稍后建档，返回' : '返回上一页'}>
    <Text style={muted}>资料仅保存在本机 SQLite，不会自动发送给 DeepSeek。跳过建档仍可拍照记录。</Text>
    {message ? <View accessibilityLiveRegion="polite"><Callout tone="warn" body={message} /></View> : null}
    {!state ? <View style={s.stack}>{!message ? <ActivityIndicator /> : null}<HealthAction label="重试读取" onPress={() => { void perform(async () => { const data = await reload(); setMode(data.profile ? 'overview' : 'edit'); }); }} disabled={busy} /></View> : null}
    {state && mode === 'edit' ? <Panel style={s.card}>
      <Text style={[s.heading, text]}>基础信息</Text>
      {([['age', '年龄（周岁）'], ['heightCm', '身高（cm）'], ['weightKg', '当前体重（kg）']] as const).map(([key, label]) => <View key={key} style={s.stack}>
        <Text style={text}>{label}</Text><TextInput accessibilityLabel={label} value={numbers[key]} editable={!busy}
          keyboardType={key === 'age' ? 'number-pad' : 'decimal-pad'} maxLength={12} style={[s.input, text, { borderColor: colors.rule, backgroundColor: colors.tint }]}
          placeholder="请填写" placeholderTextColor={colors.muted} onChangeText={(value) => setNumbers((old) => ({ ...old, [key]: value }))} />
        {errors[key] ? <Text accessibilityRole="alert" style={text}>{errors[key]}</Text> : null}
      </View>)}
      <Text style={[s.heading, text]}>公式所需生理参数</Text>
      <Text style={muted}>Mifflin–St Jeor 使用男/女研究参数计算静息能量；这不代表性别认同判断。若不愿提供、激素治疗等情况不适用，选择“不适用”，不会猜测参数或生成目标。</Text>
      {([['male', '男性参数'], ['female', '女性参数'], ['not_applicable', '不适用 / 不愿提供']] as const).map(([value, label]) => <Choice key={value} label={label} selected={input.sex === value} disabled={busy} onPress={() => setInput((p) => ({ ...p, sex: value }))} />)}
      {errors.sex ? <Text style={text}>{errors.sex}</Text> : null}
      <Text style={[s.heading, text]}>日常活动水平</Text>
      <Text style={muted}>按全天整体活动选择，而不是只看一次运动；从以坐为主、日常走动，到频繁活动和重体力活动递增。</Text>
      {(Object.keys(ACTIVITIES) as (keyof typeof ACTIVITIES)[]).map((value) => <Choice key={value} label={ACTIVITY_LABELS[value]} selected={input.activity === value} disabled={busy} onPress={() => setInput((p) => ({ ...p, activity: value }))} />)}
      {errors.activity ? <Text style={text}>{errors.activity}</Text> : null}
      <Text style={[s.heading, text]}>体重管理目标</Text>
      {(Object.keys(GOAL_LABELS) as (keyof typeof GOAL_LABELS)[]).map((value) => <Choice key={value} label={GOAL_LABELS[value]} selected={input.goal === value} disabled={busy} onPress={() => setInput((p) => ({ ...p, goal: value }))} />)}
      <Text style={[s.heading, text]}>适用情况（请主动选择）</Text>
      <Text style={muted}>本功能不用于孕哺期、进食障碍、肾病、糖尿病用药或其他需营养治疗的情况；也不适用于特殊生理情况或专业竞技训练。</Text>
      {([['general', '上述特殊情况均不适用，使用普通成人参考'], ['special', '存在上述情况，暂不生成通用目标'], ['unsure', '不确定，暂不生成通用目标']] as const).map(([value, label]) => <Choice key={value} label={label} selected={input.healthScope === value} disabled={busy} onPress={() => setInput((p) => ({ ...p, healthScope: value }))} />)}
      {errors.healthScope ? <Text style={text}>{errors.healthScope}</Text> : null}
      <Text style={muted}>当前估算适用于 19–64 岁且满足保守体重及能量边界的人群。不完整资料可保存草稿；不适用人群可继续记录饮食。</Text>
      <HealthAction label="保存档案（不改变目标）" disabled={busy} onPress={() => { void save(false); }} />
      <HealthAction primary label="保存并预览参考目标" disabled={busy} onPress={() => { void save(true); }} />
    </Panel> : null}
    {state && mode === 'overview' ? <>
      <Panel style={s.card}>
        <Text style={[s.heading, text]}>已保存的本机资料</Text>
        <Text style={text}>年龄 {state.profile?.input.age ?? '未填写'} 岁 · 身高 {state.profile?.input.heightCm ?? '未填写'} cm · 体重 {state.profile?.input.weightKg ?? '未填写'} kg</Text>
        <Text style={text}>生理参数：{state.profile?.input.sex === 'male' ? '男性参数' : state.profile?.input.sex === 'female' ? '女性参数' : '未提供 / 不适用'}</Text>
        <Text style={text}>活动：{state.profile?.input.activity ? ACTIVITY_LABELS[state.profile.input.activity] : '未填写'}</Text>
        <Text style={text}>目标：{state.profile?.input.goal ? GOAL_LABELS[state.profile.input.goal] : '未填写'}</Text>
        <Text style={text}>适用声明：{state.profile?.input.healthScope === 'general' ? '普通成人参考' : state.profile?.input.healthScope === 'special' ? '特殊情况' : '未确定'}</Text>
        {assessment && assessment.kind !== 'eligible' ? <Text style={muted}>{assessment.reasons.join('\n')}</Text> : null}
        <HealthAction label="修改档案" disabled={busy} onPress={() => { setErrors({}); setMessage(null); setMode('edit'); }} />
        <HealthAction label="计算新的参考目标" disabled={busy || assessment?.kind !== 'eligible'} onPress={() => { void perform(async () => {
          const draft = await prepareNutritionPlan(db, newId(), state.profile!.revision, now()); setPreview(draft); setMode('confirm');
        }); }} />
        {state.draft ? <HealthAction label="查看尚未确认的草稿" disabled={busy} onPress={() => { setPreview(state.draft); setMode('confirm'); }} /> : null}
      </Panel>
      <Panel style={s.card}>
        <Text style={[s.heading, text]}>已确认计划</Text>
        <Text style={text}>{state.current ? `${state.current.kcal_target} kcal · 蛋白质 ${state.current.protein_g} g · 脂肪 ${state.current.fat_g} g · 碳水 ${state.current.carbs_g} g` : '尚无已确认目标'}</Text>
        {state.current ? <Text style={muted}>版本 {state.current.version ?? '旧版'} · 确认于 {new Date(state.current.confirmed_at!).toLocaleString()}。修改档案不会覆盖这份历史计划；资料不完整或不适用时首页暂不展示它。</Text> : null}
        {state.review ? <Text style={muted}>{state.review.clockReversed ? '设备时间已回拨，请校准后再操作。' : state.review.due ? '已到 28 天复核时间。没有连续体重趋势时不自动调整，请核实当前体重和活动。' : `下次复核：${new Date(state.review.dueAt).toLocaleDateString()}`}</Text> : null}
        {state.review?.due ? <HealthAction label="保持原目标并预览确认" disabled={busy || state.profile?.revision !== state.current?.profile_revision || assessment?.kind !== 'eligible'} onPress={() => { void perform(async () => {
          const draft = await prepareNutritionPlan(db, newId(), state.profile!.revision, now(), 'keep'); setPreview(draft); setMode('confirm');
        }); }} /> : null}
        {state.review?.due && state.profile?.revision !== state.current?.profile_revision ? <Text style={muted}>档案已变化，请用新资料重新计算；不静默沿用旧资料。</Text> : null}
        <Text style={muted}>最近 20 份已确认计划（全部历史保存在本机）</Text>
        {state.history.map((p) => <Text key={p.id} style={muted}>历史版本 {p.version ?? '旧版'}：{p.kcal_target} kcal · {new Date(p.confirmed_at!).toLocaleDateString()}</Text>)}
      </Panel>
    </> : null}
    {mode === 'confirm' && preview ? <Panel style={s.card}>
      {estimate ? <>
        <Text style={[s.heading, text]}>{GOAL_LABELS[estimate.input.goal!]} · {preview.confirmation_kind === 'keep' ? '沿用原目标' : '新计划草稿'}</Text>
        <Text style={[s.title, text]}>{estimate.kcal} kcal / 天</Text>
        <Text style={text}>蛋白质 {estimate.protein} g · 脂肪 {estimate.fat} g · 碳水化合物 {estimate.carbs} g</Text>
        <Text style={muted}>静息能量约 {Math.round(estimate.restingKcal)} kcal × 活动系数 {estimate.activityFactor} = 维持参考约 {Math.round(estimate.maintenanceKcal)} kcal；目标系数 {estimate.goalFactor}。热量取整至 10 kcal，宏量至 0.1 g。</Text>
        <Text style={muted}>依据：Mifflin–St Jeor（1990）；EFSA 活动系数；成人 AMDR 范围内选择蛋白质 20%、脂肪 30%、碳水 50%。减脂/增重的 ±10% 是本版本保守起始策略，不是临床处方。</Text>
        <Text style={muted}>这是生活方式参考估算，不是实测消耗或实际摄入，不承诺个人准确性。方法版本 {estimate.methodVersion}。仅在确认后从当前时间生效，28 天后再复核；原餐食快照不受影响。</Text>
        <HealthAction primary label={busy ? '正在确认…' : '确认并启用这份目标'} disabled={busy} onPress={() => { void perform(async () => {
          await confirmNutritionPlan(db, preview.id, now()); await reload(); await onExit();
        }); }} />
      </> : <Text style={text}>草稿校验失败，请返回重新计算。</Text>}
      <HealthAction label="返回修改（暂不启用）" disabled={busy} onPress={() => { setPreview(null); setMode('edit'); }} />
    </Panel> : null}
    {!state?.profile ? <PillButton variant="text" label="稍后建档，先去拍照记录" disabled={busy} onPress={() => { void exit(); }} /> : null}
  </PageScaffold>;
}
const s = StyleSheet.create({
  stack: { gap: 14 }, card: { gap: 14, padding: 20, borderRadius: 24 }, title: { fontSize: 24, lineHeight: 32, fontFamily: 'serif' },
  heading: { fontSize: 16, lineHeight: 24, fontWeight: '600' }, input: { borderWidth: 1, padding: 14, minHeight: 52, borderRadius: 16, fontSize: 16 },
  choice: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF' },
});
