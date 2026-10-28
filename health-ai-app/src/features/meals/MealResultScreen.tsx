import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Animated, BackHandler, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DashboardMeal } from '../../domain/dashboard/dashboard.ts';
import type { MealListRow } from '../../infrastructure/persistence/mealRepository.ts';
import { GlassIconButton, GlassSurface, MoonlightScene } from '../../ui/moonlight/Glass.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { errorCopy, estimateText, mealTitle, recognitionFromRow, retryAction, statusText } from './presentation.ts';

export function MealResultScreen({ meal, record, refreshingError, hasKey, pauseReason, running, photoUri, onBack, onRetry, onRetake, onTools, onDelete, onRefresh }: {
  meal: DashboardMeal | null; record: MealListRow | null; refreshingError: boolean; hasKey: boolean; pauseReason: string | null; running: boolean;
  photoUri: string | null; onBack: () => void; onRetry: () => Promise<void>; onRetake: () => void; onTools: () => void; onDelete: () => void; onRefresh: () => void;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const inset = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const [sources, setSources] = useState(false);
  const [original, setOriginal] = useState(false);
  const [menu, setMenu] = useState(false);
  const [photoUnavailable, setPhotoUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [phase] = useState(() => new Animated.Value(1));
  const [panelShift] = useState(() => new Animated.Value(0));
  const panelWasExpanded = useRef(false);
  const heading = useRef<ComponentRef<typeof Text> | null>(null);
  const detailsButton = useRef<ComponentRef<typeof View> | null>(null);
  const status = meal?.status ?? record?.meal_status ?? 'unavailable';
  const recognition = recognitionFromRow(record);
  const estimate = estimateText(meal?.nutrition);
  const title = mealTitle(meal, record);
  const action = retryAction(record, hasKey, pauseReason);
  const processing = status === 'processing';
  const failed = status === 'failed_final';
  const missing = !meal && !record;
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22 };
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (original) setOriginal(false);
      else if (expanded) setExpanded(false);
      else onBack();
      return true;
    });
    return () => back.remove();
  }, [expanded, original, onBack]);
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
  const retry = () => Alert.alert('重新识别这份餐食？', '照片已保留。重试将调用DeepSeek，可能产生调用费用。', [
    { text: '暂不重试', style: 'cancel' }, { text: '重新识别', onPress: () => {
      if (busy || running) return;
      setBusy(true); setRetryError(null);
      void onRetry().catch(() => setRetryError('暂时无法重新排队，请稍后重试。')).finally(() => setBusy(false));
    } },
  ]);
  const menuAction = (label: string, run: () => void) => <Pressable accessibilityRole="button" accessibilityLabel={label}
    onPress={() => { setMenu(false); run(); }} style={({ pressed }) => [s.sourceRow, { backgroundColor: pressed ? colors.pressed : 'transparent', borderColor: colors.rule }]}>
    <Text style={[body, { flex: 1 }]}>{label}</Text><Icon name="chevron" color={colors.ink} />
  </Pressable>;
  const recovery = action === 'retry' ? retry : action === 'retake' ? onRetake : onTools;
  const recoveryLabel = action === 'retry' ? '重新识别这份餐食' : action === 'retake' ? '重新拍摄餐食照片' : '打开AI与诊断';
  return <MoonlightScene photoUri={photoUri} onPhotoUnavailable={() => setPhotoUnavailable(true)}>
    <ScrollView importantForAccessibility={menu || original ? 'no-hide-descendants' : 'auto'} contentContainerStyle={{ paddingTop: inset.top + 12, minHeight: height, paddingBottom: inset.bottom + 16 }} keyboardShouldPersistTaps="handled">
      <View style={s.top}>
        <GlassIconButton icon="back" label={expanded ? '收起食物与营养详情' : '返回上一页'} onPress={returnFromPanel} />
        <GlassIconButton icon="more" label="餐食更多操作" opensOverlay onPress={() => setMenu(true)} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={photoUnavailable ? '本机照片暂不可用' : '查看完整餐食照片'} disabled={!photoUri || photoUnavailable} onPress={() => setOriginal(true)}
        style={{ minHeight: expanded ? 60 : Math.max(180, height * 0.32), alignItems: 'center', justifyContent: 'center' }}>
        {!photoUri || photoUnavailable ? <Text style={body}>本机照片暂不可用</Text> : null}
      </Pressable>
      <Animated.View style={{ transform: [{ translateY: panelShift }] }}><GlassSurface radius={32} style={[s.panel, { minHeight: expanded ? height * 0.68 : height * 0.39 }]}>
        <View style={[s.handle, { backgroundColor: colors.outline }]} accessible={false} />
        {expanded ? <View style={s.panelHeader}><Text ref={heading} accessible accessibilityRole="header" style={[s.panelTitle, { color: colors.ink }]}>食物与营养</Text>
          <GlassIconButton icon="close" label="收起食物与营养详情" onPress={() => setExpanded(false)} />
        </View> : null}
        <Animated.View style={[s.status, { opacity: phase }]}>
          {(processing || busy) ? <ActivityIndicator size="small" color={colors.ink} accessibilityLabel={busy ? '正在重新排队' : '正在识别餐食'} /> : null}
          <Text accessibilityLiveRegion="polite" style={note}>{refreshingError ? '读取更新失败，以下为上次读取结果' : missing ? '找不到这份记录，请返回重新读取' : statusText(status, !!meal?.nutrition)}</Text>
          <Text accessibilityRole="header" style={[meal?.nutrition ? s.value : s.unknown, { color: colors.ink, fontFamily: 'serif' }]}>
            {missing ? '暂不可用' : failed ? '识别未完成' : processing ? '正在识别' : status === 'retry_wait' ? '等待重试' : estimate.value}
          </Text>
          {meal?.nutrition ? <Text style={body}>{estimate.unit}</Text> : null}
          <Text style={[note, s.center]}>{failed ? errorCopy(record?.last_error_class) : processing || status === 'retry_wait' ? '照片已保存 · 此餐暂不计入' : missing ? '记录可能已被删除' : estimate.range}</Text>
          {meal?.incomplete && meal.nutrition ? <Text style={note}>部分估算 · 数据仍待完善</Text> : null}
          {status === 'needs_confirmation' ? <Text style={note}>需要确认个人份量或重复风险，暂不计入。</Text> : null}
          {!processing && !failed && !missing ? <Text style={note}>{title}</Text> : null}
          {retryError ? <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{retryError}</Text> : null}
        </Animated.View>
        {expanded ? <View style={s.details}>
          {recognition?.food_items.length ? recognition.food_items.map((food, i) => <View key={`${food.display_name}-${i}`} style={[s.food, { borderColor: colors.rule }]}>
            <Text style={body}>{food.display_name}</Text>
            <Text style={note}>估算份量约 {Math.round(food.estimated_portion_g)} g（{Math.round(food.portion_lower_g)}–{Math.round(food.portion_upper_g)} g）</Text>
            <Text style={note}>{food.needs_user_confirmation ? '份量线索需核对 · ' : ''}单项营养快照暂不可用</Text>
          </View>) : <Text style={body}>{missing ? '记录不可用' : '食物线索尚未生成'}</Text>}
          {meal?.nutrition ? (['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={[s.split, fontScale > 1.3 && { flexDirection: 'column', alignItems: 'stretch' }]}>
            <Text style={body}>{['蛋白质', '脂肪', '碳水化合物'][i]}</Text><Text style={body}>{meal.nutrition![key].toFixed(1)} g</Text>
          </View>) : <Text style={note}>营养快照尚未生成 · 三大营养素待完善</Text>}
          <Pressable accessibilityRole="button" accessibilityLabel="查看来源与估算依据" accessibilityState={{ expanded: sources }}
            onPress={() => setSources(v => !v)} style={[s.sourceRow, { borderColor: colors.rule }]}>
            <Text style={[body, { flex: 1 }]}>来源与估算依据</Text><Icon name="chevron" color={colors.ink} />
          </Pressable>
          {sources ? <View style={s.details}>
            <Text style={note}>{meal?.nutrition ? '整餐营养来自现有有效快照；本页不重新计算或补造单项来源。' : '暂无可靠营养快照，不生成热量、宏量或营养来源。'}</Text>
            {recognition?.uncertainty_notes.map((text, i) => <Text key={i} style={note}>{text}</Text>)}
            {recognition?.unreliable_image ? <Text style={note}>图片暂不足以支持可靠估算。</Text> : null}
            <Text style={note}>照片识别与份量线索由既有识别结果提供，不是实测摄入。更多原始诊断可在AI与诊断查看。</Text>
          </View> : null}
        </View> : null}
        <View style={s.actions}>
          <GlassIconButton buttonRef={detailsButton} icon="details" label={expanded ? '收起食物与营养详情' : '展开食物与营养详情'} expanded={expanded} onPress={() => setExpanded(v => !v)} />
          <View style={{ alignItems: 'center', gap: 6 }}>
            <GlassIconButton testID="result-action" icon={failed && action === 'retry' ? 'retry' : failed && action === 'retake' ? 'camera' : failed ? 'settings' : processing ? 'home' : 'check'}
              label={failed ? recoveryLabel : '完成查看并返回'} disabled={busy || (failed && action === 'retry' && running)}
              hint={failed && action === 'retry' ? '可能产生调用费用' : '仅返回，不确认摄入'} onPress={failed ? recovery : onBack} />
            {failed ? <Text style={note}>{action === 'retry' ? '重试' : action === 'retake' ? '重拍' : '诊断'}</Text> : null}
          </View>
        </View>
        {failed && action === 'retry' ? <Text style={[note, s.center]}>重试可能产生调用费用</Text> : null}
      </GlassSurface></Animated.View>
    </ScrollView>
    <Sheet visible={menu} title="餐食操作" onClose={() => setMenu(false)}>
      {photoUri && !photoUnavailable ? menuAction('查看完整照片', () => setOriginal(true)) : null}
      {menuAction('重新读取', onRefresh)}
      {menuAction('AI与诊断', onTools)}
      {menuAction('删除记录', () => { setTimeout(onDelete, reduceMotion ? 0 : 240); })}
    </Sheet>
    <Modal visible={original} animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={() => setOriginal(false)}>
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: inset.top, paddingBottom: inset.bottom }}>
        <GlassIconButton icon="close" label="关闭完整照片" onPress={() => setOriginal(false)} />
        {photoUri ? <Image source={{ uri: photoUri }} resizeMode="contain" style={{ flex: 1 }} accessibilityLabel="完整餐食照片，未裁切" /> : null}
      </View>
    </Modal>
  </MoonlightScene>;
}
const s = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20 },
  panel: { padding: 20, marginHorizontal: 8, gap: 18 }, handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center' },
  panelHeader: { flexDirection: 'row', gap: 12, alignItems: 'center' }, panelTitle: { fontSize: 24, lineHeight: 32, flex: 1 },
  status: { alignItems: 'center', gap: 12, paddingVertical: 8 }, value: { fontSize: 52, lineHeight: 64, textAlign: 'center' }, unknown: { fontSize: 32, lineHeight: 44, textAlign: 'center' },
  center: { textAlign: 'center' }, actions: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, marginTop: 8 },
  details: { gap: 16 }, food: { gap: 4, paddingBottom: 12, borderBottomWidth: 1 }, sourceRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, gap: 8 },
  split: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 16 },
});
