import { useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMealTitle } from '../../utils/foodDisplay.ts';
import { progress } from '../../domain/dashboard/dashboard.ts';
import { addDays, formatClock, formatDayLabel, weekOf, parseIsoDate, weekdayOf } from '../../domain/time/display.ts';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { Card, FadeIn, SectionHeader, colors, radius, tabBarHeight, rootTitleStyle } from '../../ui/qingshi/index.tsx';
import { BackgroundWash, EnergyBar, MealBar, NumberText } from '../../ui/qingshi/Texture.tsx';
import { MoonlightScene } from '../../ui/moonlight/Surface.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import type { DashboardState } from './dashboardState.ts';

import { calorieOverCopy, mealCalories, nutrientBalance } from '../records/dietPresentation.ts';

import { MealPhotoPlaceholder } from '../../ui/qingshi/MealPhotoPlaceholder.tsx';
import { MealThumbnail } from '../../ui/qingshi/MealThumbnail.tsx';
import { thumbRelativePath } from '../../domain/photos/photoPaths.ts';
import { ContentFade, ImageShimmer, MealListSkeleton, Skeleton, useDelayedFlag } from '../../ui/qingshi/premium/index.ts';

const ink = colors.text;
const muted = colors.muted;

/** 首页只呈现现有饮食数据；没有目标或估算时环形轨道保持为空。 */
export function MoonlightHome({ state, hasKey, managed, pauseReason, onRecords, onOpenMeal, toUri, planning, homeDate, today, beforeDayCutoff = false, recordDates = [], onSelectDate, onOpenCalendar, onReload, onOpenHealth }: {
  state: DashboardState; hasKey: boolean | null; managed?: boolean; pauseReason: string | null;
  homeDate: string; today: string; onSelectDate: (date: string) => void; onOpenCalendar: () => void;
  /** 本地时钟已过 0 点但还没到 04:00 统计日界：「今天」仍是前一个日期，需要说一句。 */
  beforeDayCutoff?: boolean;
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
  const profileRevision = planning?.profile?.revision;
  const planProfileRevision = planning?.current?.profile_revision;
  const profileEditedSincePlan = typeof profileRevision === 'number' && typeof planProfileRevision === 'number'
    && profileRevision > planProfileRevision;
  // 首读超过 300ms 才出占位，避免一闪。
  const showSkeleton = useDelayedFlag(state.kind === 'loading');
  return <MoonlightScene><View style={s.root}><BackgroundWash />
    <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.page, { paddingTop: inset.top + 8, paddingBottom: inset.bottom + tabBarHeight + 24 }]} keyboardShouldPersistTaps="handled">
        <FadeIn>
          <View style={s.header}>
            <View style={s.titleGroup}>
              <Text accessibilityRole="header" style={s.title}>{homeDate === today ? '今天' : formatDayLabel(homeDate)}</Text>
              {/* 今天：页名后面跟一句浅色的日期，标题不再是孤零零两个字。 */}
              {homeDate === today && today ? <Text style={s.titleDate}>{formatDayLabel(today)}</Text> : null}
              {homeDate !== today ? <Pressable accessibilityRole="button" onPress={() => onSelectDate(today)} style={s.dateAction}>
                {({ pressed }) => <View style={[s.chip, pressed && s.chipPressed]}><Text style={[s.chipText, { color: colors.action }]}>回到今天</Text></View>}
              </Pressable> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="打开首页日历" onPress={onOpenCalendar} style={s.dateAction}>
              {({ pressed }) => <View style={[s.chip, pressed && s.chipPressed]}><Icon name="calendar" color={ink} size={16} /><Text style={s.chipText}>日历</Text></View>}
            </Pressable>
          </View>
          {beforeDayCutoff && homeDate === today && today ? <Text testID="home-day-cutoff-note" style={s.cutoffNote}>凌晨 4 点前的记录仍算在这一天</Text> : null}
          <WeekStrip homeDate={homeDate} today={today} recordDates={recordDates} onSelectDate={onSelectDate} />
          <Card style={s.summary}>
            <View style={s.energyRow}>
              <View style={s.flex}>
                <Text style={s.ringLabel}>{calorieCopy?.label ?? '还可以吃'}</Text>
                {state.kind === 'loading' ? <View accessible accessibilityRole="progressbar" accessibilityLabel="正在读取热量" style={s.valueSlot}>{showSkeleton ? <Skeleton width={148} height={36} radius={10} /> : null}</View> : <NumberText style={[s.ringValue, calorieCopy?.exceeded && { color: colors.warn }]} value={calorieCopy?.amount ?? (data?.remaining == null ? null : Math.abs(data.remaining))}><Text style={s.ringUnit}> kcal</Text></NumberText>}
              </View>
            </View>
            <EnergyBar value={data?.remaining == null ? null : progress(data.total?.kcal ?? null, data.target?.kcal)} />
            <Text style={s.ringHint}>{state.kind === 'loading' || (state.kind === 'ready' && !data) ? '正在读取这一天的记录…' : state.kind === 'error' ? '本机数据读取失败' : !data?.target ? '设置并确认营养目标后查看剩余' : data.incompleteCount ? '有记录缺少营养估算，暂不计算剩余' : `${calorieCopy ? `${calorieCopy.hint}\n` : ''}参考目标 ${Math.round(data.target.kcal)} kcal · 已摄入 ${Math.round(data.total?.kcal ?? 0)}`}</Text>
          </Card>
          {planning?.review?.clockReversed ? <HealthNotice text="设备时间已回拨 · 请校准时间" onPress={onOpenHealth} /> : null}
          {profileEditedSincePlan ? <HealthNotice text="档案已修改 · 新目标需确认后生效" onPress={onOpenHealth} /> : null}
        </FadeIn>
        <FadeIn delay={100} style={s.section}>
          <View style={s.grid}>
            <Card style={s.metric}>
              <View>
                <View style={s.metricTop}><Icon name="flame" color={colors.calorie} size={18} /><Text style={s.metricLabel}>{homeDate === today ? '今日各餐' : '当日各餐'}</Text></View>
                <NumberText value={data?.total?.kcal} animate={false} style={s.metricValue}><Text style={s.metricUnit}> kcal</Text></NumberText>
              </View>
              <View style={s.mealChart}>{periods.map(period => <View key={period.label} style={s.mealColumn} accessible accessibilityLabel={`${period.label} ${period.empty ? '未记录' : period.kcal === null ? '暂无热量数据' : `${Math.round(period.kcal)} kcal`}`}>
                <Text style={s.barValue}>{!data || period.kcal === null ? '—' : Math.round(period.kcal)}</Text>
                <View style={s.barSlot}><MealBar ratio={data ? (period.kcal ?? 0) / maxMealKcal : 0} color={colors.calorie} /></View>
                <Text style={s.barLabel}>{period.label}</Text>
              </View>)}</View>
            </Card>
            {(['carbs', 'fat', 'protein'] as const).map((key, i) => {
              const tint = [colors.carbs, colors.fat, colors.protein][i]!;
              const balance = nutrientBalance(data?.total?.[key], data?.target?.[key], 'g', !!data?.incompleteCount);
              return <Card key={key} style={s.metric}>
                <View>
                  <View style={s.metricTop}><Icon name={(['carbs', 'fat', 'protein'] as const)[i]!} color={tint} size={18} /><Text style={s.metricLabel}>{['碳水', '脂肪', '蛋白质'][i]}</Text></View>
                  <NumberText value={data?.total?.[key]} decimals={1} animate={false} style={s.metricValue}><Text style={s.metricUnit}> g</Text></NumberText>
                </View>
                <View>
                  <View style={s.metricTrack}><View style={{ height: 6, borderRadius: 3, backgroundColor: tint, width: `${100 * (balance.progress ?? 0)}%` }} /></View>
                  <Text style={[s.nutrientTarget, balance.over && { color: colors.warn }]}>{balance.text.replace(/g$/, ' g')}</Text>
                </View>
              </Card>;
            })}
          </View>
        </FadeIn>
        <FadeIn delay={180} style={s.listSection}>
          <View style={s.listHeader}>
            <View style={s.flex}><SectionHeader title={`饮食记录${data ? data.meals.length > 4 ? ' · 最近 4 条' : ` · ${data.meals.length} 条` : ''}`} /></View>
            <Pressable accessibilityRole="button" accessibilityLabel={`全部记录${data ? `，${homeDate === today ? '今日' : '当日'}共 ${data.meals.length} 条` : ''}`} onPress={onRecords} hitSlop={8}
              style={({ pressed }) => [s.listAction, pressed && { opacity: 0.55 }]}>
              <Text style={s.listActionText}>全部记录</Text><Icon name="chevron" color={colors.action} size={16} />
            </Pressable>
          </View>
          {data?.meals.length ? <ContentFade><Card style={s.list}>{data.meals.slice(0, 4).map((meal, index, shown) => {
            const status = describeMealStatus({ status: meal.status, recognition: meal.recognition ?? NO_RECOGNITION, hasNutrition: !!meal.nutrition, manualNutrition: meal.manualNutrition, photoAvailable: meal.photoAvailable ?? !!meal.photoPath, hasKey, managed, keyPaused: !!pauseReason, jobState: meal.jobState });
            const time = formatClock(meal.capturedAt, meal.tzOffset);
            const note = meal.nutrition && status.kind === 'estimated' ? time : `${time} · ${status.line}`;
            return <Pressable key={meal.id} accessibilityRole="button" onPress={() => onOpenMeal(meal.id)} accessibilityLabel={`查看${index === 0 ? '最近一餐' : '餐食'}，${time}，${status.line}`}
              style={({ pressed }) => [s.recent, index < shown.length - 1 && s.recentDivider, pressed && { opacity: 0.6 }]}>
              <View>
                {meal.photoPath ? <MealThumbnail key={meal.photoPath} uri={toUri(thumbRelativePath(meal.photoPath))} fallbackUri={toUri(meal.photoPath)} imageStyle={s.thumb} placeholderStyle={s.thumb} accessibilityLabel="最近一餐照片" /> : <MealPhotoPlaceholder style={s.thumb} />}
                <ImageShimmer active={status.kind === 'processing'} />
              </View>
              <View style={s.flex}><Text numberOfLines={1} style={s.cardTitle}>{meal.names.length && (status.counted || status.kind === 'needs_rerecognition' || status.kind === 'recognized_unestimated') ? formatMealTitle(meal.names, ' · ') : '餐食记录'}</Text><Text style={s.cardNote}>{note}</Text></View>
              {meal.nutrition && status.kind === 'estimated' ? <Text style={s.rowKcal}>{Math.round(meal.nutrition.kcal)}<Text style={s.rowKcalUnit}> kcal</Text></Text> : null}
              <Icon name="chevron" color={colors.disabled} size={16} />
            </Pressable>;
          })}</Card></ContentFade> : state.kind === 'error' ? <Card style={s.empty}><Text accessibilityRole="alert" style={s.cardNote}>本机数据读取失败，请重试。</Text><Pressable accessibilityRole="button" onPress={onReload} style={s.retry}><Text style={s.listActionText}>重新读取</Text></Pressable></Card> : data ? <Card style={[s.empty, s.emptyRow]}>
            <View style={s.emptyIcon}><Icon name="camera" color={colors.action} size={22} /></View>
            <View style={s.flex}><Text style={s.cardTitle}>从记录一餐开始</Text><Text style={s.cardNote}>照片和营养估算会保存在这里。</Text></View>
          </Card> : <MealListSkeleton rows={2} label="正在读取饮食记录" />}
        </FadeIn>
      </ScrollView>
    </View>
  </View></MoonlightScene>;
}

/** 首页健康待办，点按打开健康档案。 */
function HealthNotice({ text, onPress }: { text: string; onPress?: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.notice, pressed && { opacity: 0.7 }]}>
    <Icon name="warning" color={colors.warn} size={18} />
    <Text style={s.noticeText}>{text}</Text>
    <Icon name="chevron" color={colors.warn} size={16} />
  </Pressable>;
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
  root: { flex: 1, backgroundColor: colors.background }, page: { paddingHorizontal: 20, alignSelf: 'center', width: '100%', maxWidth: 600 }, flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, title: rootTitleStyle,
  titleGroup: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  titleDate: { color: muted, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  cutoffNote: { color: muted, fontSize: 13, lineHeight: 18, marginTop: -4, marginBottom: 8 },
  // 顶栏的「日历」「回到今天」：同一种白色小胶囊（白底 + 控件描边，与次按钮同一种控件语言），外层保证 44 触控。
  dateAction: { minHeight: 44, justifyContent: 'center' },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.control },
  chipPressed: { backgroundColor: colors.surfaceRaised }, chipText: { color: ink, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  // 周条：七格同宽，选中只换底不换尺寸；选中格是营养卡的白底 + 卡片边 + 卡片圆角，小格子不套卡片阴影。
  week: { flexDirection: 'row', justifyContent: 'space-between' }, weekScroller: { marginTop: 8, marginBottom: 16, flexGrow: 0 },
  day: { width: 44, minHeight: 64, justifyContent: 'center', alignItems: 'center', gap: 4, borderRadius: radius.card, borderWidth: 1, borderColor: 'transparent' },
  selectedDay: { backgroundColor: '#FFFFFF', borderColor: colors.control },
  dayNumber: { color: muted, fontSize: 18, lineHeight: 24, fontWeight: '800', fontVariant: ['tabular-nums'] }, dayNumberFont: { fontFamily: 'Nunito_800ExtraBold' }, dayLabel: { color: muted, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  // 剩余热量是这一屏唯一的大数字：44，比下面四张小卡的 26 高出一整级。
  summary: { padding: 20 }, energyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 }, valueSlot: { height: 54, justifyContent: 'center' },
  ringLabel: { color: muted, fontSize: 13, lineHeight: 18, marginBottom: 2 },
  ringValue: { color: ink, fontSize: 44, lineHeight: 54, fontWeight: '700', fontVariant: ['tabular-nums'] },
  ringUnit: { color: muted, fontSize: 15, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 },
  ringHint: { color: muted, fontSize: 12, lineHeight: 18, marginTop: 8 },
  // 健康档案提醒：白底小条 + 提醒色图标 + ›，看得出能点。
  notice: { minHeight: 48, marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.warnTint },
  noticeText: { flex: 1, color: ink, fontSize: 13, lineHeight: 20, fontWeight: '500' },
  // 四张小卡同高：标签和数字贴顶，进度贴底，中间的空隙由卡片自己分。
  section: { marginTop: 12 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metric: { width: '48%', flexGrow: 1, padding: 18, minHeight: 164, justifyContent: 'space-between', gap: 12 },
  metricTop: { flexDirection: 'row', alignItems: 'center', gap: 6 }, metricLabel: { color: muted, fontSize: 13, lineHeight: 18 },
  metricValue: { color: ink, fontSize: 26, lineHeight: 34, fontWeight: '800', marginTop: 6, fontVariant: ['tabular-nums'] },
  metricUnit: { color: muted, fontSize: 13, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 },
  metricTrack: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  nutrientTarget: { color: muted, fontSize: 12, lineHeight: 18, fontWeight: '600', marginTop: 8, fontVariant: ['tabular-nums'] },
  mealChart: { flexDirection: 'row', gap: 4 }, mealColumn: { flex: 1, alignItems: 'center' },
  barSlot: { height: 32, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  barValue: { color: ink, fontSize: 11, lineHeight: 14, fontWeight: '600', marginBottom: 4, fontVariant: ['tabular-nums'] }, barLabel: { color: muted, fontSize: 11, lineHeight: 14, marginTop: 5 },
  // 饮食记录：一张卡里分行，不再一餐一张卡；「全部记录」收到标题右侧。
  listSection: { marginTop: 28 }, listHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  listAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2 }, listActionText: { color: colors.action, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  list: { paddingVertical: 4, paddingHorizontal: 16 },
  recent: { minHeight: 76, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }, recentDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  thumb: { width: 52, height: 52, borderRadius: 12 },
  cardTitle: { color: ink, fontSize: 15, lineHeight: 22, fontWeight: '600' }, cardNote: { color: muted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  rowKcal: { color: ink, fontSize: 14, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] }, rowKcalUnit: { color: muted, fontSize: 12, fontWeight: '500' },
  empty: { padding: 20 }, emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  emptyIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
});
