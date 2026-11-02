import { useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { progress } from '../../domain/dashboard/dashboard.ts';
import { formatClock, formatDayLabel, weekOf, parseIsoDate, weekdayOf } from '../../domain/time/display.ts';
import { homeConditionRows, type FeatureAvailability } from '../../app/featureFlags.ts';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { Card, FadeIn, ScoreRing, SectionHeader, colors, tabBarHeight, rootTitleStyle } from '../../ui/oura/index.tsx';
import Svg, { Defs, LinearGradient, Rect, Stop, Circle } from 'react-native-svg';
import { MoonlightScene } from '../../ui/moonlight/Glass.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { type PhotoSource } from '../meals/photoSourceFlow.ts';
import { estimateText } from '../meals/presentation.ts';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import type { DashboardState } from './dashboardState.ts';

import { mealCalories, nutrientBalance } from '../records/dietPresentation.ts';

const ink = colors.text;
const muted = colors.muted;

/** 首页只呈现现有饮食数据；没有目标或估算时环形轨道保持为空。 */
export function MoonlightHome({ state, online, hasKey, keyReadError, pauseReason, features, onRecords, onAi, onAiKey, onHealth, onRefresh, onOpenMeal, toUri, planning }: {
  state: DashboardState; online: boolean | null; hasKey: boolean | null; keyReadError: boolean; pauseReason: string | null; features: FeatureAvailability;
  onPickSource: (source: PhotoSource) => void | Promise<void>; onRecords: () => void; onMe: () => void; onAi: () => void; onAiKey: () => void; onHealth: () => void; onRefresh: () => void;
  onOpenMeal: (id: string) => void; toUri: (path: string) => string; planning: PlanningState | null;
}) {
  const { colors: sheetColors, reducedGlass, setReducedGlass, rememberFocus } = useMoonlight();
  const lens = useRef<ComponentRef<typeof View> | null>(null);
  const inset = useSafeAreaInsets();
  const [overview, setOverview] = useState(false);
  const data = state.kind === 'ready' ? state.data : null;
  const calories = nutrientBalance(data?.total?.kcal, data?.target?.kcal, 'kcal', !!data?.incompleteCount);
  const periods = mealCalories(data?.meals ?? []);
  const maxMealKcal = Math.max(1, ...periods.map(p => p.kcal ?? 0));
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
  return <MoonlightScene><View style={s.root}>
    <View style={{ flex: 1 }} importantForAccessibility={overview ? 'no-hide-descendants' : 'auto'}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.page, { paddingTop: inset.top + 24, paddingBottom: inset.bottom + tabBarHeight + 24 }]} keyboardShouldPersistTaps="handled">
        <FadeIn>
          <View style={s.header}>
            <Text accessibilityRole="header" style={s.title}>今天</Text>
            <Text style={s.smallLabel}>{data ? formatDayLabel(data.statisticsDate) : '本机饮食记录'}</Text>
          </View>
          {data ? <View style={s.week} accessibilityLabel="本周日期，历史记录可从全部记录查看">{weekOf(data.statisticsDate).map(day => <View key={day} style={[s.day, day === data.statisticsDate && s.selectedDay, day > data.statisticsDate && s.futureDay]}><Text style={[s.dayNumber, day === data.statisticsDate && { color: ink }]}>{parseIsoDate(day).d}</Text><Text style={s.dayLabel}>周{weekdayOf(day)}</Text></View>)}</View> : null}
          <Card style={s.summary}>
            <Pressable ref={lens} accessibilityRole="button" accessibilityLabel="查看今日估算与数据完整性" accessibilityHint="打开今日概况" onPress={() => { rememberFocus(lens); setOverview(true); }} style={({ pressed }) => [s.energyRow, { opacity: pressed ? 0.75 : 1 }]}>
              <View style={s.flex}>
                <Text style={s.ringLabel}>{calories.over ? '已超出' : '还可以吃'}</Text>
                {state.kind === 'loading' ? <ActivityIndicator color={ink} /> : <Text style={[s.ringValue, calories.over && { color: colors.calorie }]}>{data?.remaining !== null && data?.remaining !== undefined ? Math.round(Math.abs(data.remaining)) : '—'}<Text style={s.ringUnit}> kcal</Text></Text>}
                <Text style={s.ringHint}>{state.kind === 'error' ? '本机数据读取失败' : !data?.target ? '设置并确认营养目标后查看剩余' : data.incompleteCount ? '有记录待完善，暂不计算剩余' : `参考目标 ${Math.round(data.target.kcal)} kcal · 已摄入 ${Math.round(data.total?.kcal ?? 0)}`}</Text>
              </View><Icon name="chevron" color={muted} size={18} />
            </Pressable>
            <View style={{ marginTop: 20 }}><Svg width="100%" height={22} viewBox="0 0 310 22" preserveAspectRatio="none">
              <Defs><LinearGradient id="energyProgress" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#FF635D" /><Stop offset="0.4" stopColor="#FFB553" /><Stop offset="1" stopColor="#76AAFF" /></LinearGradient></Defs>
              <Rect x={0} y={7} width={310} height={8} rx={4} fill={colors.background} />
              {data?.remaining !== null && data?.remaining !== undefined ? <><Rect x={0} y={7} width={310 * (progress(data.total?.kcal ?? null, data.target?.kcal) ?? 0)} height={8} rx={4} fill="url(#energyProgress)" /><Circle cx={Math.max(7, Math.min(303, 310 * (progress(data.total?.kcal ?? null, data.target?.kcal) ?? 0)))} cy={11} r={7} fill="#78A9FF" stroke="white" strokeWidth={2} /></> : null}
            </Svg></View>
          </Card>
          {planning?.review?.due ? <Text style={s.centerNote}>已到28天复核时间 · 请在健康档案中复核</Text> : null}
          {planning?.review?.clockReversed ? <Text style={s.centerNote}>设备时间已回拨 · 请校准时间</Text> : null}
          {planning?.current && planning.profile?.revision !== planning.current.profile_revision ? <Text style={s.centerNote}>档案已修改 · 新目标需确认后生效</Text> : null}
        </FadeIn>
        <FadeIn delay={100} style={s.section}>
          <View style={s.grid}>
            <Card style={s.metric} onPress={() => setOverview(true)} accessibilityLabel="查看今日各餐摄入热量">
              <View style={s.mealTotal}><Icon name="flame" color={colors.calorie} size={22} /><Text style={s.mealValue}>{data?.total ? Math.round(data.total.kcal) : '—'}<Text style={s.nutrientUnit}> kcal</Text></Text></View>
              <Text style={s.metricLabel}>今日各餐{data?.incompleteCount ? ' · 部分估算' : ''}</Text>
              <View style={s.mealChart}>{periods.map(period => <View key={period.label} style={s.mealColumn} accessible accessibilityLabel={`${period.label} ${!data || period.kcal === null ? '待估算' : `${Math.round(period.kcal)} kcal`}${period.partial ? '，部分估算' : ''}`}>
                <Text style={s.barValue}>{!data || period.kcal === null ? '—' : Math.round(period.kcal)}</Text>
                <View style={s.barSlot}><View style={{ width: 16, height: data ? 40 * (period.kcal ?? 0) / maxMealKcal : 0, backgroundColor: colors.calorie, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} /></View>
                <Text style={s.barLabel}>{period.label}</Text>
              </View>)}</View>
            </Card>
            {(['carbs', 'fat', 'protein'] as const).map((key, i) => {
              const tint = [colors.carbs, colors.fat, colors.protein][i]!;
              const balance = nutrientBalance(data?.total?.[key], data?.target?.[key], 'g', !!data?.incompleteCount);
              const accent = balance.over ? colors.calorie : tint;
              return <Card key={key} onPress={() => setOverview(true)} accessibilityLabel={`查看${['碳水', '脂肪', '蛋白质'][i]}详情`} style={s.metric}>
                <View style={s.metricTop}><Icon name={(['carbs', 'fat', 'protein'] as const)[i]!} color={tint} size={22} /><ScoreRing value={balance.progress} size={28} strokeWidth={4} color={accent} /></View>
                <Text style={s.metricValue}>{data?.total ? data.total[key].toFixed(1) : '—'}<Text style={s.nutrientUnit}> g</Text></Text>
                <Text style={s.metricLabel}>{['碳水', '脂肪', '蛋白质'][i]}</Text>
                <View style={s.metricTrack}><View style={{ height: 4, borderRadius: 2, backgroundColor: accent, width: `${100 * (balance.progress ?? 0)}%` }} /></View>
                <Text style={[s.nutrientTarget, balance.over && { color: colors.calorie }]}>{balance.text}{data?.incompleteCount ? ' · 部分估算' : ''}</Text>
              </Card>;
            })}
          </View>
        </FadeIn>
        <FadeIn delay={180} style={s.section}>
          <SectionHeader title={`饮食记录${data ? ` · ${data.meals.length} 餐` : ''}`} action="全部记录" onAction={onRecords} />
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
    </View>
    <Sheet visible={overview} title="今日概况" onClose={() => setOverview(false)}>
      <Text style={body}>{data ? `${formatDayLabel(data.statisticsDate)} · 每日04:00起算` : '本机数据暂不可用'}</Text>
      <Text style={body}>{data?.total ? `${estimate?.value} kcal，${estimate?.range}` : data ? '营养待估算，不以未知数据代替0' : '请返回重新读取'}</Text>
      {data?.incompleteCount ? <Text style={note}>还有 {data.incompleteCount} 条待处理，暂不计算参考剩余。</Text> : null}
      {(['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={s.split}><Text style={body}>{['蛋白质', '脂肪', '碳水化合物'][i]}</Text><Text style={body}>{data?.total ? `${data.total[key].toFixed(1)} g` : '待估算'}</Text></View>)}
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
  futureDay: { opacity: 0.4 }, week: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 24, marginBottom: 20 }, day: { width: 42, minHeight: 62, justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 14 }, selectedDay: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#DFE3E9' }, dayNumber: { color: ink, fontSize: 17, fontWeight: '700' }, dayLabel: { color: muted, fontSize: 12 },
  summary: { padding: 20 }, energyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  root: { flex: 1, backgroundColor: colors.background }, page: { paddingHorizontal: 20, alignSelf: 'center', width: '100%', maxWidth: 600 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },  title: rootTitleStyle,
  ringLabel: { color: muted, fontSize: 13, marginBottom: 8 }, ringValue: { color: ink, fontSize: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },  ringUnit: { color: ink, fontSize: 16 }, ringHint: { color: muted, fontSize: 12, marginTop: 12 }, centerNote: { color: muted, marginTop: 12, lineHeight: 21, fontSize: 13 },
  mealTotal: { flexDirection: 'row', alignItems: 'center', gap: 7 }, mealValue: { color: ink, fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] }, mealChart: { flexDirection: 'row', gap: 5, marginTop: 10 }, mealColumn: { flex: 1, alignItems: 'center' }, barSlot: { height: 40, width: '100%', alignItems: 'center', justifyContent: 'flex-end', borderBottomWidth: 1, borderColor: colors.border }, barValue: { color: muted, fontSize: 11, marginBottom: 3 }, barLabel: { color: muted, fontSize: 11, marginTop: 5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, metric: { width: '48%', flexGrow: 1, padding: 16, minHeight: 166 }, metricTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, metricValue: { color: ink, fontSize: 27, fontWeight: '800', marginTop: 12, fontVariant: ['tabular-nums'] }, metricLabel: { color: muted, fontSize: 13, marginTop: 4 }, metricTrack: { height: 4, borderRadius: 2, backgroundColor: colors.background, marginTop: 16 }, section: { marginTop: 16 },  smallLabel: { color: muted, fontSize: 12 },  nutrientUnit: { color: muted, fontSize: 12 }, nutrientTarget: { color: muted, fontSize: 11, marginTop: 8 },
  recent: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14 }, thumb: { width: 60, height: 60, borderRadius: 12 }, thumbPlaceholder: { width: 60, height: 60, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }, flex: { flex: 1 }, cardTitle: { color: ink, fontSize: 15, lineHeight: 23, fontWeight: '600' }, cardNote: { color: muted, fontSize: 13, lineHeight: 20, marginTop: 4 }, empty: { marginTop: 14, padding: 20 }, aiCard: { padding: 20, flexDirection: 'row', alignItems: 'center' }, notice: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14 }, noticeText: { color: muted, fontSize: 13, lineHeight: 22, marginTop: 8 },
  sheetRow: { minHeight: 56, paddingVertical: 14, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, split: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
});
