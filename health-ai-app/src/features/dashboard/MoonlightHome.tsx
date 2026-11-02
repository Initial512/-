import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { progress } from '../../domain/dashboard/dashboard.ts';
import { formatClock, formatDayLabel, weekOf, parseIsoDate, weekdayOf } from '../../domain/time/display.ts';
import { homeConditionRows, homeDockSlots, type FeatureAvailability } from '../../app/featureFlags.ts';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { Card, FadeIn, ScoreRing, SectionHeader, colors } from '../../ui/oura/index.tsx';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { GlassSurface, MoonlightScene } from '../../ui/moonlight/Glass.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { createPhotoSourceController, type PhotoSource } from '../meals/photoSourceFlow.ts';
import { estimateText } from '../meals/presentation.ts';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import type { DashboardState } from './dashboardState.ts';

const ink = colors.text;
const muted = colors.muted;
const blue = colors.calorie;

/** 首页只呈现现有饮食数据；没有目标或估算时环形轨道保持为空。 */
export function MoonlightHome({ state, online, hasKey, keyReadError, pauseReason, features, onPickSource, onRecords, onMe, onAi, onAiKey, onHealth, onRefresh, onOpenMeal, toUri, planning }: {
  state: DashboardState; online: boolean | null; hasKey: boolean | null; keyReadError: boolean; pauseReason: string | null; features: FeatureAvailability;
  onPickSource: (source: PhotoSource) => void | Promise<void>; onRecords: () => void; onMe: () => void; onAi: () => void; onAiKey: () => void; onHealth: () => void; onRefresh: () => void;
  onOpenMeal: (id: string) => void; toUri: (path: string) => string; planning: PlanningState | null;
}) {
  const { colors: sheetColors, reducedGlass, setReducedGlass, rememberFocus } = useMoonlight();
  const lens = useRef<ComponentRef<typeof View> | null>(null);
  const { width, fontScale } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const [overview, setOverview] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceController] = useState(() => createPhotoSourceController(setSourceOpen));
  useEffect(() => { if (!sourceOpen) void sourceController.flush(onPickSource); }, [sourceOpen, sourceController, onPickSource]);
  const data = state.kind === 'ready' ? state.data : null;
  const recent = data?.meals[0];
  const estimate = data ? estimateText(data.total) : null;
  const conditionRows = homeConditionRows(features, { hasKey, keyPaused: !!pauseReason, todayReportReady: false });
  const recentStatus = recent ? describeMealStatus({ status: recent.status, recognition: recent.recognition ?? NO_RECOGNITION,
    hasNutrition: !!recent.nutrition, partial: recent.incomplete && !!recent.nutrition, photoAvailable: recent.photoAvailable ?? !!recent.photoPath,
    hasKey, keyPaused: !!pauseReason }) : null;
  const body = { color: sheetColors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: sheetColors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  const actionRow = (label: string, action: () => void) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action}
    style={({ pressed }) => [s.sheetRow, { borderColor: sheetColors.rule, backgroundColor: pressed ? sheetColors.pressed : 'transparent' }]}>
    <Text style={[body, { flex: 1 }]}>{label}</Text><Icon name="chevron" color={sheetColors.ink} />
  </Pressable>;
  const slots = homeDockSlots(features);
  const dockButton = (slot: (typeof slots)[number]) => {
    const camera = slot === 'camera';
    const label = camera ? '记录这一餐，选择照片来源' : slot === 'records' ? '查看饮食记录' : '打开我的';
    const caption = camera ? '记录一餐' : slot === 'records' ? '记录' : '我的';
    const action = camera ? () => sourceController.open() : slot === 'records' ? onRecords : onMe;
    return <Pressable key={slot} testID={`${slot === 'camera' ? 'camera' : slot}-action`} accessibilityRole="button" accessibilityLabel={label} onPress={action}
      style={({ pressed }) => [s.dockButton, camera && s.dockPrimary, { opacity: pressed ? 0.65 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] }]}>
      <Icon name={camera ? 'camera' : slot === 'records' ? 'records' : 'person'} color={camera ? colors.action : colors.muted} size={camera ? 25 : 22} />
      <Text style={[s.dockLabel, camera && s.dockPrimaryLabel]}>{caption}</Text>
    </Pressable>;
  };
  return <MoonlightScene><View style={s.root}>
    <View pointerEvents="none" style={s.wash}><Svg width="100%" height="100%"><Defs><LinearGradient id="homeWash" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#DDEEFF" /><Stop offset="1" stopColor={colors.background} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#homeWash)" /></Svg></View>
    <View style={{ flex: 1 }} importantForAccessibility={overview || sourceOpen ? 'no-hide-descendants' : 'auto'}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.page, { paddingTop: inset.top + 24, paddingBottom: 110 }]} keyboardShouldPersistTaps="handled">
        <FadeIn>
          <View style={s.header}>
            <View><Text style={s.date}>{data ? formatDayLabel(data.statisticsDate) : state.kind === 'loading' ? '正在读取统计日' : '统计日暂不可用'}</Text>
              <Text accessibilityRole="header" style={s.title}>今日健康</Text></View>
          </View>
          <Text style={s.intro}>好好吃饭，慢慢记录。</Text>
          {data ? <View style={s.week} accessibilityLabel="本周日期，历史记录可从全部记录查看">{weekOf(data.statisticsDate).map(day => <View key={day} style={[s.day, day === data.statisticsDate && s.selectedDay]}><Text style={[s.dayNumber, day === data.statisticsDate && { color: colors.action }]}>{parseIsoDate(day).d}</Text><Text style={s.dayLabel}>周{weekdayOf(day)}</Text></View>)}</View> : null}
          <Card style={s.summary}>
            <Pressable ref={lens} accessibilityRole="button" accessibilityLabel="查看今日估算与数据完整性" accessibilityHint="打开今日概况" onPress={() => { rememberFocus(lens); setOverview(true); }} style={({ pressed }) => [s.energyRow, { opacity: pressed ? 0.75 : 1 }]}>
              <View style={s.flex}><Text style={s.ringLabel}>今日估算摄入</Text>
                {state.kind === 'loading' ? <ActivityIndicator color={ink} /> : <Text style={estimate?.unit ? s.ringValue : s.ringUnknown}>{state.kind === 'error' ? '暂不可用' : estimate?.value ?? '待估算'}{estimate?.unit ? <Text style={s.ringUnit}> kcal</Text> : null}</Text>}
                <Text style={s.ringHint}>{data?.target ? `已确认目标 ${Math.round(data.target.kcal)} kcal` : data ? '目标未设置' : state.kind === 'error' ? '本机数据读取失败' : '本机数据读取中'}</Text>
              </View>
              <ScoreRing value={progress(data?.total?.kcal ?? null, data?.target?.kcal)} size={78} strokeWidth={9} color={blue}><Icon name="overview" color={colors.calorie} size={24} /></ScoreRing>
            </Pressable>
            <Text style={s.centerNote}>{data?.incompleteCount ? `${data.incompleteCount} 条记录待识别或完善` : data?.total ? estimate?.range : '营养待完善'}</Text>
            {data && !data.meals.length ? <Text style={s.centerNote}>今天还没有饮食记录</Text> : null}
          </Card>
          {planning?.review?.due ? <Text style={s.centerNote}>已到28天复核时间 · 请在健康档案中复核</Text> : null}
          {planning?.review?.clockReversed ? <Text style={s.centerNote}>设备时间已回拨 · 请校准时间</Text> : null}
          {planning?.current && planning.profile?.revision !== planning.current.profile_revision ? <Text style={s.centerNote}>档案已修改 · 新目标需确认后生效</Text> : null}
        </FadeIn>
        <FadeIn delay={100} style={s.section}>
          <SectionHeader title="营养概览" action="查看详情" onAction={() => setOverview(true)} />
          <Card style={s.nutrients}>
            {(['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={[s.nutrient, i > 0 && s.nutrientDivider]}>
              <View style={s.nutrientHeading}><ScoreRing value={progress(data?.total?.[key] ?? null, data?.target?.[key])} size={18} strokeWidth={4} color={[colors.sage, colors.gold, colors.lavender][i]} /><Text style={s.smallLabel}>{['蛋白质', '脂肪', '碳水'][i]}</Text></View>
              <Text style={s.nutrientValue}>{data?.total ? `${data.total[key].toFixed(1)}` : '—'}<Text style={s.nutrientUnit}> g</Text></Text>
              <Text style={s.nutrientTarget}>{data?.target ? `目标 ${Math.round(data.target[key])} g` : '目标未设置'}</Text>
            </View>)}
          </Card>
        </FadeIn>
        <FadeIn delay={180} style={s.section}>
          <SectionHeader title="饮食记录" action="全部记录" onAction={onRecords} />
          {recent && recentStatus ? <View style={{ gap: 12, marginTop: 14 }}>{data!.meals.slice(0, 3).map((meal, index) => {
            const status = describeMealStatus({ status: meal.status, recognition: meal.recognition ?? NO_RECOGNITION, hasNutrition: !!meal.nutrition, partial: meal.incomplete && !!meal.nutrition, photoAvailable: meal.photoAvailable ?? !!meal.photoPath, hasKey, keyPaused: !!pauseReason });
            return <Card key={meal.id} onPress={() => onOpenMeal(meal.id)} accessibilityLabel={`查看${index === 0 ? '最近一餐' : '餐食'}，${formatClock(meal.capturedAt, meal.tzOffset)}，${status.line}`} style={s.recent}>
              {meal.photoPath ? <MealThumb key={meal.photoPath} uri={toUri(meal.photoPath)} /> : <View style={s.thumbPlaceholder}><Icon name="photo" color={colors.blue} size={24} /></View>}
              <View style={s.flex}><Text numberOfLines={1} style={s.cardTitle}>{meal.names.length && status.counted ? meal.names.join(' · ') : '餐食记录'}</Text><Text style={s.cardNote}>{formatClock(meal.capturedAt, meal.tzOffset)} · {status.line}</Text></View>
              <Icon name="chevron" color={muted} size={18} />
            </Card>;
          })}</View> : <Card style={s.empty}><Text style={s.cardTitle}>从记录一餐开始</Text><Text style={s.cardNote}>照片和营养估算会保存在这里。</Text></Card>}
        </FadeIn>
        <FadeIn delay={240} style={s.section}>
          <Card onPress={onAi} accessibilityLabel="查看 AI 识别" style={s.aiCard}>
            <View style={s.flex}><Text style={s.smallLabel}>AI 识别</Text><Text style={s.cardTitle}>查看你的识别结果</Text><Text style={s.cardNote}>回顾最近一餐的分析与状态</Text></View><Icon name="chevron" color={muted} size={20} />
          </Card>
          {conditionRows.includes('aiSetup') ? <Pressable accessibilityRole="button" accessibilityLabel={pauseReason ? 'AI 识别已暂停，去设置' : 'AI 未设置，去设置'} onPress={onAiKey} style={s.notice}>
            <Text style={s.noticeText}>{pauseReason ? 'AI 识别已暂停' : 'AI 未设置'} · 去设置</Text><Icon name="chevron" color={muted} size={18} />
          </Pressable> : null}
          {online === false ? <Text style={s.noticeText}>当前离线 · 照片先保存在本机</Text> : null}
          {state.kind === 'error' ? <Pressable onPress={onRefresh} accessibilityRole="button"><Text style={s.noticeText}>重新读取本机数据</Text></Pressable> : null}
          {keyReadError && state.kind !== 'error' ? <Pressable onPress={onRefresh} accessibilityRole="button"><Text style={s.noticeText}>重新读取 AI 状态</Text></Pressable> : null}
        </FadeIn>
      </ScrollView>
      <View pointerEvents="box-none" style={[s.dockArea, { paddingBottom: inset.bottom + 10, paddingLeft: inset.left + 24, paddingRight: inset.right + 24 }]}><GlassSurface radius={36} style={[s.dock, { maxWidth: Math.min(390, width - inset.left - inset.right - 48) }]}>{slots.map(dockButton)}</GlassSurface></View>
    </View>
    <Sheet visible={sourceOpen} restoreFocusOnClose={!sourceController.hasSelection()} title="记录这一餐" onClose={() => sourceController.cancel()}>
      <PillButton label="拍照" onPress={() => sourceController.choose('camera')} /><PillButton label="从相册选择" onPress={() => sourceController.choose('library')} /><PillButton label="取消" onPress={() => sourceController.cancel()} />
    </Sheet>
    <Sheet visible={overview} title="今日概况" onClose={() => setOverview(false)}>
      <Text style={body}>{data ? `${formatDayLabel(data.statisticsDate)} · 每日04:00起算` : '本机数据暂不可用'}</Text>
      <Text style={body}>{data?.total ? `${estimate?.value} kcal，${estimate?.range}` : data ? '营养待估算，不以未知数据代替0' : '请返回重新读取'}</Text>
      {data?.incompleteCount ? <Text style={note}>还有 {data.incompleteCount} 条待处理，暂不计算参考剩余。</Text> : null}
      {(['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={[s.split, fontScale > 1.3 && { flexDirection: 'column', alignItems: 'stretch' }]}><Text style={body}>{['蛋白质', '脂肪', '碳水化合物'][i]}</Text><Text style={body}>{data?.total ? `${data.total[key].toFixed(1)} g` : '待估算'}</Text></View>)}
      <Text style={body}>{data?.target ? `已确认营养目标 ${Math.round(data.target.kcal)} kcal` : '营养目标未设置'}</Text>
      {data?.remaining !== null && data?.remaining !== undefined ? <Text style={note}>{data.remaining < 0 ? '估算中心值高于参考目标' : '参考剩余'} {Math.round(Math.abs(data.remaining))} kcal</Text> : null}
      {data?.total && data.target && data.total.low <= data.target.kcal && data.total.high >= data.target.kcal ? <Text style={note}>估算范围跨越目标，暂不能判断是否超出。</Text> : null}
      {actionRow('查看健康档案与已确认计划', () => { setOverview(false); onHealth(); })}
      <View style={s.split}><Text style={[body, s.flex]}>减少透明效果（本次会话）</Text><Switch value={reducedGlass} onValueChange={setReducedGlass} accessibilityLabel="减少透明效果，关闭实时模糊" /></View>
    </Sheet>
  </View></MoonlightScene>;
}

function MealThumb({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <View style={s.thumbPlaceholder}><Icon name="camera" color={muted} size={26} /></View> : <Image source={{ uri }} style={s.thumb} onError={() => setFailed(true)} accessibilityLabel="最近一餐照片" />;
}
const s = StyleSheet.create({
  wash: { position: 'absolute', top: 0, left: 0, right: 0, height: 340 },
  week: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 22, marginBottom: 20 }, day: { width: 42, minHeight: 62, justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 18 }, selectedDay: { backgroundColor: '#FFFFFFD9', borderWidth: 1, borderColor: '#FFFFFF' }, dayNumber: { color: ink, fontSize: 17, fontWeight: '700' }, dayLabel: { color: muted, fontSize: 11 },
  summary: { padding: 20 }, energyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 }, nutrientHeading: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 10 },
  root: { flex: 1, backgroundColor: colors.background }, page: { paddingHorizontal: 20, alignSelf: 'center', width: '100%', maxWidth: 600 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, date: { color: muted, fontSize: 13, letterSpacing: 1, marginBottom: 8 }, title: { color: ink, fontSize: 32, lineHeight: 42, fontWeight: '700' }, intro: { color: muted, fontSize: 14, marginTop: 8 },
  ringButton: { alignSelf: 'center', marginTop: 30, marginBottom: 18 }, ringLabel: { color: muted, fontSize: 13, marginBottom: 8 }, ringValue: { color: ink, fontSize: 32, fontWeight: '700', fontVariant: ['tabular-nums'] }, ringUnknown: { color: ink, fontSize: 25, fontWeight: '700' }, ringUnit: { color: ink, fontSize: 16 }, ringHint: { color: muted, fontSize: 12, marginTop: 12 }, centerNote: { color: muted, marginTop: 12, lineHeight: 21, fontSize: 13 },
  section: { marginTop: 24 }, nutrients: { marginTop: 14, flexDirection: 'row', paddingVertical: 20, paddingHorizontal: 8 }, nutrient: { flex: 1, paddingHorizontal: 12 }, nutrientDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border }, smallLabel: { color: muted, fontSize: 12 }, nutrientValue: { color: ink, fontSize: 23, fontWeight: '700', fontVariant: ['tabular-nums'] }, nutrientUnit: { color: muted, fontSize: 12 }, nutrientTarget: { color: muted, fontSize: 11, marginTop: 8 },
  recent: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14 }, thumb: { width: 60, height: 60, borderRadius: 12 }, thumbPlaceholder: { width: 60, height: 60, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }, flex: { flex: 1 }, cardTitle: { color: ink, fontSize: 15, lineHeight: 23, fontWeight: '600' }, cardNote: { color: muted, fontSize: 13, lineHeight: 20, marginTop: 4 }, empty: { marginTop: 14, padding: 20 }, aiCard: { padding: 20, flexDirection: 'row', alignItems: 'center' }, notice: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14 }, noticeText: { color: muted, fontSize: 13, lineHeight: 22, marginTop: 8 },
  dockArea: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center', paddingTop: 8 }, dock: { width: '100%', minHeight: 70, paddingHorizontal: 10, paddingVertical: 6, shadowColor: '#334E70', shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, dockButton: { minWidth: 72, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 3 }, dockPrimary: { backgroundColor: '#E4F0FF', borderRadius: 28, minWidth: 110, flexDirection: 'row', gap: 8 }, dockLabel: { color: muted, fontSize: 11 }, dockPrimaryLabel: { color: colors.action, fontSize: 13 },
  sheetRow: { minHeight: 56, paddingVertical: 14, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, split: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
});
