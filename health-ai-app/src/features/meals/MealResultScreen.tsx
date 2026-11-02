import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DashboardMeal } from '../../domain/dashboard/dashboard.ts';
import type { MealListRow } from '../../infrastructure/persistence/mealRepository.ts';
import { summarizeRecognition } from '../../infrastructure/deepseek/foodRecognition.ts';
import { formatDateTime, timeSourceLabel } from '../../domain/time/display.ts';
import { currentTzOffsetMinutes } from '../../domain/time/statisticsDate.ts';
import { mealMenuItems, type FeatureAvailability } from '../../app/featureFlags.ts';
import { useBackInterceptor } from '../../app/navigation/BackContext.tsx';
import { GlassIconButton, GlassSurface } from '../../ui/moonlight/Glass.tsx';
import { NumberText } from '../../ui/oura/Texture.tsx';
import { Card, colors as orea } from '../../ui/oura/index.tsx';
import Svg, { Path } from 'react-native-svg';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { describeMealStatus, suggestsRetake } from './mealStatus.ts';
import { errorCopy, estimateText, mealTitle, recognitionFromRow, retryAction } from './presentation.ts';

/** D1 / D2 / D3 / D7 / D8（W1-09）。照片、AI、营养分三处写（F-01）；菜单只放能用的项（K4）。 */
export function MealResultScreen({ meal, record, refreshingError, hasKey, pauseReason, running, photoUri, photoCount, consentMatches, features, onBack, onRetry, onRetake, onAiKey, onConfirmDelete, onRefresh }: {
  meal: DashboardMeal | null; record: MealListRow | null; refreshingError: boolean; hasKey: boolean | null; pauseReason: string | null; running: boolean;
  photoUri: string | null; photoCount: number; consentMatches: boolean; features: FeatureAvailability; onBack: () => void; onRetry: () => Promise<void>; onRetake: () => void;
  onAiKey: () => void; onConfirmDelete: () => Promise<boolean>; onRefresh: () => void;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const inset = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const [sources, setSources] = useState(false);
  const [original, setOriginal] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'retry' | null>(null);
  const [photoUnavailable, setPhotoUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [phase] = useState(() => new Animated.Value(1));
  const [panelShift] = useState(() => new Animated.Value(0));
  const panelWasExpanded = useRef(false);
  const heading = useRef<ComponentRef<typeof Text> | null>(null);
  const detailsButton = useRef<ComponentRef<typeof View> | null>(null);
  const status = meal?.status ?? record?.meal_status ?? 'unavailable';
  const recognition = recognitionFromRow(record);
  const missing = !meal && !record;
  const photoUsable = !!photoUri && !photoUnavailable && (meal?.photoAvailable ?? record?.photo_status === 'local_saved');
  const view = describeMealStatus({ status, recognition: meal?.recognition ?? summarizeRecognition(record?.job_state, record?.result_json),
    hasNutrition: !!meal?.nutrition, partial: !!meal?.incomplete && !!meal?.nutrition, photoAvailable: photoUsable, hasKey, keyPaused: !!pauseReason });
  const estimate = estimateText(meal?.nutrition);
  const title = mealTitle(meal, record);
  const action = retryAction(record, hasKey, pauseReason);
  const failed = view.kind === 'failed';
  const processing = view.kind === 'processing';
  const jobInFlight = (meal?.jobState ?? record?.job_state) === 'processing';
  const capturedAt = meal?.capturedAt ?? record?.captured_at_utc ?? null;
  const tz = meal?.tzOffset ?? currentTzOffsetMinutes();
  const source = timeSourceLabel(meal?.captureSource);
  const when = capturedAt ? formatDateTime(capturedAt, tz) : '';
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  // 返回键：先收起展开的面板，再由返回栈回上一页（完整照片、菜单、确认框是 Modal，自己处理返回键）
  useBackInterceptor(expanded, () => { setExpanded(false); });
  useEffect(() => {
    phase.setValue(reduceMotion ? 1 : 0.6);
    const animation = Animated.timing(phase, { toValue: 1, duration: reduceMotion ? 0 : 180, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [status, reduceMotion, phase]);
  useEffect(() => {
    const changed = panelWasExpanded.current !== expanded;
    panelWasExpanded.current = expanded;
    const travel = Math.max(180, height * 0.32) - 60;
    panelShift.setValue(reduceMotion ? 0 : expanded ? travel : changed ? -travel : 0);
    const animation = Animated.timing(panelShift, { toValue: 0, duration: reduceMotion ? 0 : 240, useNativeDriver: true });
    animation.start(({ finished }) => { if (finished && expanded && heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus'); });
    return () => animation.stop();
  }, [expanded, reduceMotion, height, panelShift]);
  const wasExpanded = useRef(false);
  useEffect(() => {
    const closing = wasExpanded.current && !expanded;
    wasExpanded.current = expanded;
    if (!closing) return;
    const timer = setTimeout(() => { if (detailsButton.current) AccessibilityInfo.sendAccessibilityEvent(detailsButton.current, 'focus'); }, reduceMotion ? 0 : 260);
    return () => clearTimeout(timer);
  }, [expanded, reduceMotion]);
  const returnFromPanel = () => expanded ? setExpanded(false) : onBack();
  const doRetry = () => {
    if (busy || running) return;
    setBusy(true); setActionError(null);
    void onRetry().then(() => setConfirm(null)).catch(() => setActionError('暂时无法重新排队，请稍后重试。')).finally(() => setBusy(false));
  };
  const doDelete = () => {
    if (busy) return;
    setBusy(true); setActionError(null);
    void onConfirmDelete().then((ok) => { if (!ok) setActionError('删除没有完成，请重试。'); setConfirm(null); }).finally(() => setBusy(false));
  };
  const menuItems = mealMenuItems(features, photoUsable);
  const menuRow = (label: string, run: () => void, opts: { detail?: string; danger?: boolean } = {}) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={opts.detail ? `${label}，${opts.detail}` : label}
    onPress={() => { setMenu(false); setTimeout(run, reduceMotion ? 0 : 240); }} style={({ pressed }) => [s.sourceRow, { backgroundColor: pressed ? colors.pressed : 'transparent', borderColor: colors.rule }]}>
    {opts.danger ? <Icon name="trash" color={colors.error} size={20} /> : null}
    <View style={{ flex: 1 }}><Text style={[body, opts.danger && { color: colors.error }]}>{label}</Text>{opts.detail ? <Text style={note}>{opts.detail}</Text> : null}</View>
    <Icon name="chevron" color={opts.danger ? colors.error : colors.ink} />
  </Pressable>;
  const retake = suggestsRetake(view) && !processing;
  const primary = !failed && action === 'retry'
    ? { icon: 'retry' as const, label: '继续识别这份餐食', text: '继续识别', run: () => setConfirm('retry') }
    : failed
    ? { icon: action === 'retry' ? 'retry' as const : action === 'retake' ? 'camera' as const : 'settings' as const,
      label: action === 'retry' ? '重新识别这份餐食' : action === 'retake' ? '重新拍摄餐食照片' : '打开AI与Key', text: action === 'retry' ? '重试' : action === 'retake' ? '重拍' : '去设置',
      run: action === 'retry' ? () => setConfirm('retry') : action === 'retake' ? onRetake : onAiKey }
    : view.kind === 'no_key' || view.kind === 'paused' ? { icon: 'key' as const, label: '去设置 AI Key', text: '去设置', run: onAiKey }
      : retake ? { icon: 'camera' as const, label: '重新拍摄餐食照片，会新建一条记录', text: '重拍', run: onRetake }
        : { icon: processing ? 'home' as const : 'check' as const, label: '完成查看并返回', text: null, run: onBack };
  return <View style={{ flex: 1, backgroundColor: colors.background }}>
    <ScrollView importantForAccessibility={menu || original || confirm ? 'no-hide-descendants' : 'auto'} contentContainerStyle={{ paddingTop: inset.top + 12, minHeight: height, paddingBottom: inset.bottom + 16 }} keyboardShouldPersistTaps="handled">
      <View style={s.top}>
        <GlassIconButton icon="back" label={expanded ? '收起食物与营养详情' : '返回上一页'} onPress={returnFromPanel} />
        <Text accessibilityRole="header" style={[s.pageTitle, { color: colors.ink }]}>餐食详情</Text>
        <GlassIconButton icon="more" label="餐食更多操作" opensOverlay onPress={() => setMenu(true)} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={photoUsable ? '查看完整餐食照片' : '照片不可用'} disabled={!photoUsable} onPress={() => setOriginal(true)}
        style={[s.photo, { backgroundColor: orea.surfaceRaised, minHeight: expanded ? 120 : Math.max(330, height * 0.46) }]}>
        {photoUsable && photoUri ? <Image source={{ uri: photoUri }} onError={() => setPhotoUnavailable(true)} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityLabel="本机餐食照片" /> : <><View style={s.photoPlaceholderIcon}><Icon name="photo" color={orea.blue} size={32} /></View><Text style={[note, { color: colors.muted }]}>照片不可用</Text></>}
        {photoUsable && meal?.nutrition && !expanded ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {(['kcal', 'carbs', 'fat', 'protein'] as const).map((key, i) => <View key={key} style={[s.bubble, [s.bubbleEnergy, s.bubbleCarbs, s.bubbleFat, s.bubbleProtein][i]]}>
            <Icon name={(['flame', 'carbs', 'fat', 'protein'] as const)[i]!} size={19} color={[orea.calorie, orea.carbs, orea.fat, orea.protein][i]!} />
            <NumberText value={meal.nutrition![key]} decimals={key === 'kcal' ? 0 : 1} style={s.bubbleValue}><Text style={s.bubbleUnit}> {key === 'kcal' ? 'kcal' : 'g'}</Text></NumberText>
            <Text style={s.bubbleLabel}>{['估算热量', '碳水', '脂肪', '蛋白质'][i]}</Text>
          </View>)}
        </View> : null}
        {photoUsable ? <View pointerEvents="none" style={s.photoHint}><GlassSurface radius={18} style={s.photoHintSurface}><Icon name="photo" color={colors.ink} size={16} /><Text style={[note, { fontSize: 12 }]}>查看原图</Text></GlassSurface></View> : null}
      </Pressable>
      <Animated.View style={{ transform: [{ translateY: panelShift }] }}><Card style={s.panel}>
        {expanded ? <View style={s.panelHeader}><Text ref={heading} accessible accessibilityRole="header" style={[s.panelTitle, { color: colors.ink }]}>食物与营养</Text>
          <GlassIconButton icon="close" label="收起食物与营养详情" onPress={() => setExpanded(false)} />
        </View> : null}
        <Animated.View style={[s.status, { opacity: phase }]}>
          {missing ? null : <View accessible accessibilityLabel={`${view.photo}，${view.ai}`} style={s.statusLine}>
            <View style={[s.statusBadge, { backgroundColor: view.counted ? '#EAF8F0' : orea.surfaceRaised }]}><View style={[s.statusDot, { backgroundColor: view.counted ? orea.sage : orea.blue }]} /><Text style={[note, { fontSize: 12, color: view.counted ? '#23774B' : colors.muted }]}>{view.ai}</Text></View>
            <Text style={[note, { fontSize: 12 }]}>{view.photo}</Text>
          </View>}
          {(processing || busy) ? <ActivityIndicator size="small" color={colors.ink} accessibilityLabel={busy ? '正在处理' : '正在识别餐食'} /> : null}
          {refreshingError ? <Text accessibilityLiveRegion="polite" style={note}>读取更新失败，以下为上次读取结果</Text> : null}
          {view.kind === 'recognized' || view.kind === 'estimated' || view.kind === 'partial' ? <Text style={[s.mealName, { color: colors.ink }]}>{title}</Text> : null}
          {!photoUsable || !meal?.nutrition || expanded ? <>
          <View style={s.energyLabel}><Svg width={18} height={22} viewBox="0 0 20 24" accessible={false}><Path d="M11 1C12 7 18 9 18 15a8 8 0 0 1-16 0C2 9 7 5 8 3c0 4 1 5 2 6 1-2 1-5 1-8Zm-1 12c-3 3-3 7 0 8 4-1 3-5 0-8Z" fill={orea.calorie} /></Svg><Text style={[note, { fontSize: 13 }]}>{meal?.nutrition && view.headline === null ? '估算摄入' : '识别状态'}</Text></View>
          <View style={s.energyValue}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" accessibilityLabel={missing ? '暂不可用' : view.headline ?? estimate.value} style={[view.headline === null && !missing ? s.value : s.unknown, { color: colors.ink }]}>
              {missing ? '暂不可用' : view.headline ?? (meal?.nutrition ? <>约 <NumberText value={meal.nutrition.kcal} /></> : estimate.value)}
            </Text>
            {meal?.nutrition && view.headline === null ? <Text style={[s.unit, { color: colors.muted }]}>{estimate.unit}</Text> : null}
          </View>
          </> : null}
          <Text style={note}>{missing ? '记录可能已被删除' : failed ? `${errorCopy(record?.last_error_class)} · ${view.detail}` : view.headline === null ? `${estimate.range} · ${view.detail}` : view.detail}</Text>
          {record && ['queued', 'retry_wait'].includes(record.job_state) ? <Text style={[note, s.center]}>{record.consent_state === 'delivery_uncertain'
            ? '上次请求可能已送达，继续识别可能重复收费，请重新确认。'
            : record.consent_state !== 'granted' || !consentMatches ? '这张照片尚未确认当前 Key 的费用，不会自动发送。'
              : record.remaining_requests === 0 ? '已用完允许的请求次数，请重新确认。' : '已确认费用，等待符合条件时识别。'}</Text> : null}
          {when ? <Text style={[note, source.warn && { color: colors.warning }]}>{when} · {source.label}</Text> : null}
          {actionError ? <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{actionError}</Text> : null}
        </Animated.View>
        {meal?.nutrition && (!photoUsable || expanded) ? <View style={[s.nutrients, fontScale > 1.3 && { flexDirection: 'column' }]}>
          {(['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={[s.nutrient, i > 0 && fontScale <= 1.3 && s.nutrientDivider]}>
            <View style={s.nutrientLabel}><View style={[s.nutrientDot, { backgroundColor: [orea.protein, orea.fat, orea.carbs][i] }]} /><Text style={[note, { fontSize: 12 }]}>{['蛋白质', '脂肪', '碳水'][i]}</Text></View>
            <NumberText value={meal.nutrition![key]} decimals={1} style={[s.nutrientValue, { color: colors.ink }]}><Text style={[s.nutrientUnit, { color: colors.muted }]}> g</Text></NumberText>
          </View>)}
        </View> : null}
        {expanded ? <View style={s.details}>
          {view.kind === 'unreliable' && recognition?.food_items.length ? <Text style={note}>以下只是可能的线索，图片不够可靠，不计入今日估算。</Text> : null}
          {recognition?.food_items.length ? recognition.food_items.map((food, i) => <View key={`${food.display_name}-${i}`} style={[s.food, { borderColor: colors.rule }]}>
            <Text style={body}>{food.display_name}</Text>
            <Text style={note}>份量线索 约 {Math.round(food.estimated_portion_g)} g（{Math.round(food.portion_lower_g)}–{Math.round(food.portion_upper_g)} g）</Text>
            <Text style={[note, food.needs_user_confirmation && { color: colors.warning }]}>{food.needs_user_confirmation ? '份量需核对 · ' : ''}待估算</Text>
          </View>) : <Text style={body}>{missing ? '记录不可用' : '食物线索尚未生成'}</Text>}
          {!meal?.nutrition ? <Text style={note}>营养快照尚未生成 · 蛋白质、脂肪、碳水化合物待估算</Text> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="查看来源与估算依据" accessibilityState={{ expanded: sources }}
            onPress={() => setSources(v => !v)} style={[s.sourceRow, { borderColor: colors.rule }]}>
            <Text style={[body, { flex: 1 }]}>来源与估算依据</Text><Icon name="chevron" color={colors.ink} />
          </Pressable>
          {sources ? <View style={s.details}>
            <Text style={note}>{meal?.nutrition ? '整餐营养来自现有有效快照；本页不重新计算或补造单项来源。' : '暂无可靠营养快照，不生成热量、宏量或营养来源。'}</Text>
            {recognition?.uncertainty_notes.map((text, i) => <Text key={i} style={note}>{text}</Text>)}
            {recognition?.unreliable_image ? <Text style={note}>图片暂不足以支持可靠估算。</Text> : null}
            <Text style={note}>这是估算摄入，不是实测。份量线索来自 AI，没有称重。</Text>
          </View> : null}
        </View> : null}
        <View style={s.actions}>
          <Pressable ref={detailsButton} accessibilityRole="button" accessibilityLabel={expanded ? '收起食物与营养详情' : '展开食物与营养详情'} accessibilityState={{ expanded }} onPress={() => setExpanded(v => !v)}
            style={({ pressed }) => [s.actionButton, s.secondaryAction, { opacity: pressed ? 0.7 : 1 }]}>
            <Icon name="details" size={24} color={orea.text} /><Text style={s.secondaryActionText}>{expanded ? '收起详情' : '食物与营养'}</Text>
          </Pressable>
          <Pressable testID="result-action" accessibilityRole="button" accessibilityLabel={primary.label} accessibilityHint={primary.text ? undefined : '仅返回，不确认摄入'}
            accessibilityState={{ disabled: busy || (failed && action === 'retry' && running) }} disabled={busy || (failed && action === 'retry' && running)} onPress={primary.run}
            style={({ pressed }) => [s.actionButton, s.primaryAction, { opacity: busy || (failed && action === 'retry' && running) ? 0.45 : pressed ? 0.7 : 1 }]}>
            <Icon name={primary.icon} size={24} color="#FFFFFF" /><Text style={s.primaryActionText}>{primary.text ?? '完成查看'}</Text>
          </Pressable>
        </View>
        {failed && action === 'retry' ? <Text style={[note, s.center]}>重试可能产生调用费用</Text> : null}
      </Card></Animated.View>
    </ScrollView>
    <Sheet visible={menu} title="餐食操作" onClose={() => setMenu(false)}>
      {when ? <Text style={note}>{when}</Text> : null}
      {menuItems.map((item) => item === 'fullPhoto' ? menuRow('查看完整照片', () => setOriginal(true))
        : item === 'reread' ? menuRow('重新读取', onRefresh, { detail: '只读本机，不发请求' })
          : item === 'aiKey' ? menuRow('AI 与 Key', onAiKey)
            : item === 'delete' ? menuRow('删除这条记录', () => { setActionError(null); setConfirm('delete'); }, { danger: true }) : null)}
    </Sheet>
    <ConfirmDialog visible={confirm === 'delete'} title="删除这条饮食记录？" busy={busy} destructive cancelLabel="保留" confirmLabel="删除"
      onCancel={() => setConfirm(null)} onConfirm={doDelete}
      paragraphs={[
        `这一餐的 ${photoCount} 张照片、识别结果和食物明细会一起删除。${jobInFlight ? '' : '今日估算会重新计算。'}`,
        jobInFlight && '这一餐正在识别。删除后，App 不再接收、也不使用结果。已发给 DeepSeek 的请求仍可能执行并收费。',
        '删除后不能撤销。已经发给 DeepSeek 的照片，App 收不回来。',
      ]} />
    <ConfirmDialog visible={confirm === 'retry'} title="重新识别这份餐食？" busy={busy} cancelLabel="暂不重试" confirmLabel="重新识别"
      onCancel={() => setConfirm(null)} onConfirm={doRetry}
      paragraphs={['仅发送这一餐的 1 张照片给 DeepSeek。首次请求可能收费，最多自动重试 2 次，每次重试也可能收费。', '如果之前的请求已送达但未收到结果，再次发送可能重复收费。', '选「暂不重试」不会保存授权，也不会发出请求。']} />
    <Modal visible={original} animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={() => setOriginal(false)}>
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: inset.top, paddingBottom: inset.bottom }}>
        <View style={{ paddingHorizontal: 20 }}><GlassIconButton icon="close" label="关闭完整照片" onPress={() => setOriginal(false)} /></View>
        {photoUri ? <Image source={{ uri: photoUri }} resizeMode="contain" style={{ flex: 1 }} accessibilityLabel="完整餐食照片，未裁切" /> : null}
        {when ? <Text style={[note, s.center, { padding: 12 }]}>{when} · {source.label}</Text> : null}
      </View>
    </Modal>
  </View>;
}
const s = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, marginBottom: 20 },
  pageTitle: { flexShrink: 1, fontSize: 21, lineHeight: 30, fontWeight: '700' },
  photo: { marginHorizontal: 20, marginBottom: 0, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 12 },
  bubble: { position: 'absolute', backgroundColor: '#FFFFFFF5', borderRadius: 44, width: 86, minHeight: 86, padding: 10, alignItems: 'center', justifyContent: 'center', gap: 3 }, bubbleEnergy: { top: 16, left: 16, width: 100, minHeight: 100, borderRadius: 50 }, bubbleCarbs: { bottom: 64, left: 16 }, bubbleFat: { top: 88, right: 12 }, bubbleProtein: { bottom: 64, right: 20 }, bubbleValue: { fontSize: 19, fontWeight: '800', color: orea.text }, bubbleUnit: { fontSize: 9, color: orea.muted, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 }, bubbleLabel: { fontSize: 11, color: orea.muted },
  photoPlaceholderIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#FFFFFFA8', alignItems: 'center', justifyContent: 'center' },
  photoHint: { position: 'absolute', right: 14, bottom: 14, borderRadius: 18, overflow: 'hidden' }, photoHintSurface: { borderRadius: 18, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 5, gap: 6 },
  panel: { padding: 20, marginHorizontal: 20, marginTop: 14, gap: 18 },
  panelHeader: { flexDirection: 'row', gap: 12, alignItems: 'center' }, panelTitle: { fontSize: 22, lineHeight: 30, flex: 1, fontWeight: '700' },
  status: { gap: 10, paddingTop: 2 }, statusLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 4 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3 }, statusDot: { width: 6, height: 6, borderRadius: 3 },
  mealName: { fontSize: 21, lineHeight: 30, fontWeight: '700', marginTop: 2 }, energyLabel: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 2 },
  energyValue: { flexDirection: 'row', alignItems: 'baseline', gap: 7, flexWrap: 'wrap' }, value: { fontSize: 43, lineHeight: 54, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.5 }, unit: { fontSize: 19.35, fontWeight: '600' }, unknown: { fontSize: 28, lineHeight: 38, fontWeight: '700' },
  nutrients: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: orea.border, paddingTop: 18, gap: 10 }, nutrient: { flex: 1, gap: 6 }, nutrientDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: orea.border, paddingLeft: 12 },
  nutrientLabel: { flexDirection: 'row', gap: 5, alignItems: 'center' }, nutrientDot: { width: 7, height: 7, borderRadius: 4 }, nutrientValue: { fontSize: 23, fontWeight: '700', fontVariant: ['tabular-nums'] }, nutrientUnit: { fontSize: 10.35, fontWeight: '600', fontFamily: 'System', letterSpacing: 0 },
  center: { textAlign: 'center' }, actions: { flexDirection: 'row', gap: 12 }, actionButton: { flex: 1, minHeight: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 8, paddingVertical: 10 }, secondaryAction: { backgroundColor: '#EFF1F4' }, primaryAction: { backgroundColor: orea.text }, secondaryActionText: { color: orea.text, fontSize: 14, fontWeight: '600', flexShrink: 1 }, primaryActionText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  details: { gap: 16 }, food: { gap: 4, paddingBottom: 12, borderBottomWidth: 1 }, sourceRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, gap: 8 },
});
