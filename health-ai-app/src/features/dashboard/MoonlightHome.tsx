import { useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMealTitle } from '../../utils/foodDisplay.ts';
import { progress } from '../../domain/dashboard/dashboard.ts';
import { addDays, formatClock, formatDayLabel, weekOf, parseIsoDate, weekdayOf } from '../../domain/time/display.ts';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { Card, FadeIn, SectionHeader, colors, radius, tabBarHeight, rootTitleStyle } from '../../ui/oura/index.tsx';
import { BackgroundWash, EnergyBar, MealBar, NumberText } from '../../ui/oura/Texture.tsx';
import { EmptyState } from '../../ui/moonlight/Page.tsx';
import { MoonlightScene } from '../../ui/moonlight/Surface.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import type { DashboardState } from './dashboardState.ts';

import { calorieOverCopy, mealCalories, nutrientBalance } from '../records/dietPresentation.ts';

import { MealPhotoPlaceholder } from '../../ui/oura/MealPhotoPlaceholder.tsx';
import { MealThumbnail } from '../../ui/oura/MealThumbnail.tsx';
import { thumbRelativePath } from '../../domain/photos/photoPaths.ts';
import { ContentFade, ImageShimmer, MealListSkeleton, Skeleton, useDelayedFlag } from '../../ui/oura/premium/index.ts';

const ink = colors.text;
const muted = colors.muted;

/** 首页只呈现现有饮食数据；没有目标或估算时环形轨道保持为空。 */
export function MoonlightHome({ state, hasKey, pauseReason, onRecords, onOpenMeal, toUri, planning, homeDate, today, recordDates = [], onSelectDate, onOpenCalendar, onReload, onOpenHealth }: {
  state: DashboardState; hasKey: boolean | null; pauseReason: string | null;
  homeDate: string; today: string; onSelectDate: (date: string) => void; onOpenCalendar: () => void;
  /** 至少有一条未删除餐食的本地统计日，用于周条上色。 */
  recordDates?: readonly string[];
  onRecords: () => void; onReload?: () => void; onOpenHealth?: () => void;
  onOpenMeal: (id: string) => void; toUri: (path: string) => string; planning: PlanningState | null;
}) {
  const inset = useSafeAreaInsets();
  const data = state.kind === 'ready' && state.data.statisticsDate === homeDate ? state.data : null;
  const calories = nutrientBalance(data?.total?.kcal, data?.target?.kcal, 'kcal', !!data?.incompleteCount);
  const calorieCopy = calories.over ? calorieOverCopy(calories.amount ?? 0, homeDate === today) : null;
  const periods = mealCalories(data?.meals ?? []);
  const maxMealKcal = Math.max(1, ...periods.map(p => p.kcal ?? 0));
  // 首读超过 300ms 才出占位，避免一闪。
  const showSkeleton = useDelayedFlag(state.kind === 'loading');
  return <MoonlightScene><View style={s.root}><BackgroundWash />
    <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.page, { paddingTop: inset.top + 24, paddingBottom: inset.bottom + tabBarHeight + 24 }]} keyboardShouldPersistTaps="handled">
        <FadeIn>
          <View style={s.header}>
            <View style={s.titleGroup}>
              <Text accessibilityRole="header" style={[s.title, homeDate !== today && s.dateTitle]}>{homeDate === today ? '今天' : formatDayLabel(homeDate)}</Text>
              {homeDate !== today ? <Pressable accessibilityRole="button" onPress={() => onSelectDate(today)} style={s.dateAction}>
                {({ pressed }) => <View style={[s.chip, pressed && s.chipPressed]}><Text style={[s.chipText, { color: colors.action }]}>回到今天</Text></View>}
              </Pressable> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="打开首页日历" onPress={onOpenCalendar} style={s.dateAction}>
              {({ pressed }) => <View style={[s.chip, pressed && s.chipPressed]}><Icon name="calendar" color={ink} size={16} /><Text style={s.chipText}>日历</Text></View>}
            </Pressable>
          </View>
          <WeekStrip homeDate={homeDate} today={today} recordDates={recordDates} onSelectDate={onSelectDate} />
          <Card style={s.summary}>
            <View style={s.energyRow}>
              <View style={s.flex}>
                <Text style={s.ringLabel}>{calorieCopy?.label ?? '还可以吃'}</Text>
                {state.kind === 'loading' ? <View accessible accessibilityRole="progressbar" accessibilityLabel="正在读取热量" style={s.valueSlot}>{showSkeleton ? <Skeleton width={132} height={30} radius={10} /> : null}</View> : <NumberText style={[s.ringValue, calorieCopy?.exceeded && { color: colors.protein }]} value={calorieCopy?.amount ?? (data?.remaining == null ? null : Math.abs(data.remaining))}><Text style={s.ringUnit}> kcal</Text></NumberText>}
                <Text style={s.ringHint}>{state.kind === 'loading' || (state.kind === 'ready' && !data) ? '正在读取这一天的记录…' : state.kind === 'error' ? '本机数据读取失败' : !data?.target ? '设置并确认营养目标后查看剩余' : data.incompleteCount ? '有记录缺少营养估算，暂不计算剩余' : `${calorieCopy ? `${calorieCopy.hint}\n` : ''}参考目标 ${Math.round(data.target.kcal)} kcal · 已摄入 ${Math.round(data.total?.kcal ?? 0)}`}</Text>
              </View>
            </View>
            <EnergyBar value={data?.remaining == null ? null : progress(data.total?.kcal ?? null, data.target?.kcal)} />
          </Card>
          {planning?.review?.due ? <Pressable accessibilityRole="button" onPress={onOpenHealth} style={s.healthAction}><Text style={s.centerNote}>已到28天复核时间 · 请在健康档案中复核</Text></Pressable> : null}
          {planning?.review?.clockReversed ? <Pressable accessibilityRole="button" onPress={onOpenHealth} style={s.healthAction}><Text style={s.centerNote}>设备时间已回拨 · 请校准时间</Text></Pressable> : null}
          {planning?.current && planning.profile?.revision !== planning.current.profile_revision ? <Pressable accessibilityRole="button" onPress={onOpenHealth} style={s.healthAction}><Text style={s.centerNote}>档案已修改 · 新目标需确认后生效</Text></Pressable> : null}
        </FadeIn>
        <FadeIn delay={100} style={s.section}>
          <View style={s.grid}>
            <Card style={s.metric}>
              <View style={s.mealTotal}><Icon name="flame" color={colors.calorie} size={22} /><NumberText value={data?.total?.kcal} style={s.mealValue}><Text style={s.mealUnit}> kcal</Text></NumberText></View>
              <Text style={s.metricLabel}>{homeDate === today ? '今日各餐' : '当日各餐'}</Text>
              <View style={s.mealChart}>{periods.map(period => <View key={period.label} style={s.mealColumn} accessible accessibilityLabel={`${period.label} ${period.kcal === null ? '暂无热量数据' : `${Math.round(period.kcal)} kcal`}`}>
                <Text style={s.barValue}>{!data || period.kcal === null ? '—' : Math.round(period.kcal)}</Text>
                <View style={s.barSlot}><MealBar ratio={data ? (period.kcal ?? 0) / maxMealKcal : 0} color={colors.calorie} /></View>
                <Text style={s.barLabel}>{period.label}</Text>
              </View>)}</View>
            </Card>
            {(['carbs', 'fat', 'protein'] as const).map((key, i) => {
              const tint = [colors.carbs, colors.fat, colors.protein][i]!;
              const balance = nutrientBalance(data?.total?.[key], data?.target?.[key], 'g', !!data?.incompleteCount);
              const accent = balance.over ? '#F2A08F' : tint;
              return <Card key={key} style={s.metric}>
                <View style={s.metricTop}><Icon name={(['carbs', 'fat', 'protein'] as const)[i]!} color={tint} size={18} /><Text style={s.metricLabel}>{['碳水', '脂肪', '蛋白质'][i]}</Text></View>
                <NumberText value={data?.total?.[key]} decimals={1} style={s.metricValue}><Text style={s.nutrientUnit}> g</Text></NumberText>
                <View style={s.metricTrack}><View style={{ height: 6, borderRadius: 3, backgroundColor: accent, width: `${100 * (balance.progress ?? 0)}%` }} /></View>
                <Text style={[s.nutrientTarget, balance.over && { color: '#E5533D' }]}>{balance.text.replace(/g$/, ' g')}</Text>
              </Card>;
            })}
          </View>
        </FadeIn>
        <FadeIn delay={180} style={s.section}>
          <SectionHeader title={`饮食记录${data ? data.meals.length > 4 ? ' · 最近 4 条' : ` · ${data.meals.length} 条` : ''}`} />
          {data?.meals.length ? <ContentFade style={{ gap: 12, marginTop: 14 }}>{data.meals.slice(0, 4).map((meal, index) => {
            const status = describeMealStatus({ status: meal.status, recognition: meal.recognition ?? NO_RECOGNITION, hasNutrition: !!meal.nutrition, photoAvailable: meal.photoAvailable ?? !!meal.photoPath, hasKey, keyPaused: !!pauseReason, jobState: meal.jobState });
            const time = formatClock(meal.capturedAt, meal.tzOffset);
            const note = meal.nutrition && status.kind === 'estimated' ? time : `${time} · ${status.line}`;
            return <Card key={meal.id} onPress={() => onOpenMeal(meal.id)} accessibilityLabel={`查看${index === 0 ? '最近一餐' : '餐食'}，${time}，${status.line}`} style={s.recent}>
              <View>
                {meal.photoPath ? <MealThumbnail key={meal.photoPath} uri={toUri(thumbRelativePath(meal.photoPath))} fallbackUri={toUri(meal.photoPath)} imageStyle={s.thumb} placeholderStyle={s.thumb} accessibilityLabel="最近一餐照片" /> : <MealPhotoPlaceholder style={s.thumb} />}
                <ImageShimmer active={status.kind === 'processing'} />
              </View>
              <View style={s.flex}><Text numberOfLines={1} style={s.cardTitle}>{meal.names.length && (status.counted || status.kind === 'needs_rerecognition' || status.kind === 'recognized_unestimated') ? formatMealTitle(meal.names, ' · ') : '餐食记录'}</Text><Text style={s.cardNote}>{note}</Text></View>
              <Icon name="chevron" color={muted} size={18} />
            </Card>;
          })}</ContentFade> : state.kind === 'error' ? <Card style={s.empty}><Text accessibilityRole="alert" style={s.cardNote}>本机数据读取失败，请重试。</Text><Pressable accessibilityRole="button" onPress={onReload} style={s.listAction}><Text style={s.listActionText}>重新读取</Text></Pressable></Card> : data ? <View style={{ marginTop: 14 }}><EmptyState icon="records" title="从记录一餐开始" body="照片和营养估算会保存在这里。" /></View> : <View style={{ marginTop: 14 }}><MealListSkeleton rows={2} label="正在读取饮食记录" /></View>}
          <Pressable accessibilityRole="button" onPress={onRecords} style={s.listAction}>
            <Text style={s.listActionText}>全部记录{data ? ` · ${homeDate === today ? '今日' : '当日'}共 ${data.meals.length} 条` : ''}</Text><Icon name="chevron" color={muted} size={18} />
          </Pressable>
        </FadeIn>
      </ScrollView>
    </View>
  </View></MoonlightScene>;
}

/**
 * 首页周条：一次一页（一周）。从本周最多往前滑到上一周，不能往后滑过本周。
 * 只渲染当前页两侧可达的相邻页，每次翻页后把当前页移回可视位置。
 * 选中日固定白底黑字；其余有记录的日期黑色，无记录灰色，未来日期灰且不可点。
 * 若选中日期本身早于上一周（日历里选的），周条显示那一周，但不能再往更早滑。
 */
function WeekStrip({ homeDate, today, recordDates, onSelectDate }: {
  homeDate: string; today: string; recordDates: readonly string[]; onSelectDate: (date: string) => void;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const { numberFontLoaded } = useMoonlight();
  const [pageWidth, setPageWidth] = useState(() => Math.max(1, Math.min(windowWidth, 600) - 40));
  const currentWeek = weekOf(today)[0]!;
  const homeWeek = weekOf(homeDate)[0]!;
  // 选中日期换周（日历选了更早日期 / 回到今天）时，周条跟着跳到那一周。
  const [syncedWeek, setSyncedWeek] = useState(homeWeek);
  const [weekStart, setWeekStart] = useState(homeWeek);
  if (syncedWeek !== homeWeek) { setSyncedWeek(homeWeek); setWeekStart(homeWeek); }
  const lastWeek = addDays(currentWeek, -7);
  const floorWeek = homeWeek < lastWeek ? homeWeek : lastWeek;
  const shown = weekStart > currentWeek ? currentWeek : weekStart < floorWeek ? floorWeek : weekStart;
  const pages = [...(shown > floorWeek ? [addDays(shown, -7)] : []), shown, ...(shown < currentWeek ? [addDays(shown, 7)] : [])];
  const shownOffset = pages.indexOf(shown) * pageWidth;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  useLayoutEffect(() => { scroller.current?.scrollTo({ x: shownOffset, animated: false }); }, [shownOffset]);
  const hasRecord = new Set(recordDates);
  const onPageEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = Math.round(e.nativeEvent.contentOffset.x / pageWidth);
    const next = pages[Math.max(0, Math.min(pages.length - 1, page))]!;
    if (next !== shown) setWeekStart(next);
  };
  const days = weekOf(shown);
  return <ScrollView ref={scroller} testID="home-week-strip" horizontal pagingEnabled showsHorizontalScrollIndicator={false}
    contentOffset={{ x: shownOffset, y: 0 }} onMomentumScrollEnd={onPageEnd} style={s.weekScroller}
    accessibilityLabel={`选择查看日期，${formatDayLabel(days[0]!)}至${formatDayLabel(days[6]!)}`}
    onLayout={(e) => { const w = e.nativeEvent.layout.width; if (w > 0 && Math.abs(w - pageWidth) > 0.5) setPageWidth(w); }}>
    {pages.map(start => <View key={start} testID={`home-week-${start}`} style={[s.week, { width: pageWidth }]}
      importantForAccessibility={start === shown ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={start !== shown}>
      {weekOf(start).map(day => {
        const future = day > today;
        const recorded = !future && hasRecord.has(day);
        // 三档：有记录 / 选中为墨色；无记录的过去日期为次文字色（≥4.5:1）；未来日期为不可用灰。
        const tone = recorded || day === homeDate ? { color: ink } : future ? { color: colors.disabled } : null;
        return <Pressable key={day}
          accessibilityRole="button" accessibilityLabel={`${formatDayLabel(day)}${recorded ? '，有记录' : ''}`} accessibilityState={{ selected: day === homeDate, disabled: future }}
          disabled={future} onPress={() => onSelectDate(day)}
          style={[s.day, day === homeDate && s.selectedDay]}><Text testID={`home-week-day-${day}`} style={[s.dayNumber, numberFontLoaded && s.dayNumberFont, tone]}>{parseIsoDate(day).d}</Text><Text style={[s.dayLabel, tone]}>周{weekdayOf(day)}</Text></Pressable>;
      })}
    </View>)}
  </ScrollView>;
}

const s = StyleSheet.create({
  healthAction: { minHeight: 44, justifyContent: 'center' },
  // 周条：七格同宽，选中只换底不换尺寸；选中格是营养卡的白底 + 卡片边 + 卡片圆角，小格子不套卡片阴影。
  week: { flexDirection: 'row', justifyContent: 'space-between' }, weekScroller: { marginTop: 20, marginBottom: 20, flexGrow: 0 },
  day: { width: 44, minHeight: 64, justifyContent: 'center', alignItems: 'center', gap: 4, borderRadius: radius.card, borderWidth: 1, borderColor: 'transparent' },
  selectedDay: { backgroundColor: '#FFFFFF', borderColor: colors.control },
  dayNumber: { color: muted, fontSize: 18, lineHeight: 24, fontWeight: '800', fontVariant: ['tabular-nums'] }, dayNumberFont: { fontFamily: 'Nunito_800ExtraBold' }, dayLabel: { color: muted, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  summary: { padding: 20 }, valueSlot: { height: 42, justifyContent: 'center' }, energyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  root: { flex: 1, backgroundColor: colors.background }, page: { paddingHorizontal: 20, alignSelf: 'center', width: '100%', maxWidth: 600 },
  titleGroup: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  dateTitle: { fontSize: 26, lineHeight: 34, letterSpacing: -0.4 },
  // 顶栏的「日历」「回到今天」：同一种白色小胶囊（白底 + 控件描边，与次按钮同一种控件语言），外层保证 44 触控。
  dateAction: { minHeight: 44, justifyContent: 'center' },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.control },
  chipPressed: { backgroundColor: colors.surfaceRaised }, chipText: { color: ink, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },  title: rootTitleStyle,
  ringLabel: { color: muted, fontSize: 13, marginBottom: 8 }, ringValue: { color: ink, fontSize: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },  ringUnit: { color: muted, fontSize: 14, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 }, ringHint: { color: muted, fontSize: 12, marginTop: 12 }, centerNote: { color: muted, marginTop: 12, lineHeight: 21, fontSize: 13 },
  mealTotal: { flexDirection: 'row', alignItems: 'center', gap: 7 }, mealValue: { color: ink, fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] }, mealChart: { flexDirection: 'row', gap: 5, marginTop: 10 }, mealColumn: { flex: 1, alignItems: 'center' }, barSlot: { height: 40, width: '100%', alignItems: 'center', justifyContent: 'flex-end' }, barValue: { color: muted, fontSize: 11, marginBottom: 3 }, barLabel: { color: '#8A96A7', fontSize: 11, marginTop: 5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, metric: { width: '48%', flexGrow: 1, padding: 20, minHeight: 166 }, metricTop: { flexDirection: 'row', alignItems: 'center', gap: 6 }, metricValue: { color: ink, fontSize: 28, fontWeight: '800', marginTop: 12, fontVariant: ['tabular-nums'] }, metricLabel: { color: muted, fontSize: 13, marginTop: 4 }, metricTrack: { height: 6, borderRadius: 3, backgroundColor: '#F0F4F8', marginTop: 16 }, section: { marginTop: 12 },  smallLabel: { color: muted, fontSize: 12 },  mealUnit: { color: muted, fontSize: 14, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 }, nutrientUnit: { color: muted, fontSize: 12, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 }, nutrientTarget: { color: muted, fontSize: 13, fontWeight: '700', marginTop: 8 },
  recent: { padding: 20, flexDirection: 'row', alignItems: 'center', gap: 14 }, thumb: { width: 60, height: 60, borderRadius: 14, boxShadow: '0px 2px 6px rgba(16,24,40,0.08)' }, flex: { flex: 1 }, cardTitle: { color: ink, fontSize: 15, lineHeight: 23, fontWeight: '600' }, cardNote: { color: muted, fontSize: 13, lineHeight: 20, marginTop: 4 }, empty: { marginTop: 14, padding: 20 }, listAction: { minHeight: 48, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, listActionText: { color: colors.action, fontSize: 14, lineHeight: 22 }, notice: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14 }, noticeText: { color: muted, fontSize: 13, lineHeight: 22, marginTop: 8 },
  sheetRow: { minHeight: 56, paddingVertical: 14, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, split: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
});
