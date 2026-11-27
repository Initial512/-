import { useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMealTitle } from '../../utils/foodDisplay.ts';
import { addDays, formatClock, formatDayLabel, weekOf, parseIsoDate, weekdayOf } from '../../domain/time/display.ts';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { Card, FadeIn, SectionHeader, colors, mistBlueTheme, quietCardShadow, radius, tabBarHeight, rootTitleStyle } from '../../ui/qingshi/index.tsx';
import { MealBar, NumberText } from '../../ui/qingshi/Texture.tsx';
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

/** 首页呈现当前统计日的饮食数据，缺少目标或估算时只画进度轨道。 */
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
  const energyProgress = data?.remaining != null ? calories.progress : null;
  const consumedPercent = energyProgress !== null && data?.total && data.target ? Math.round(data.total.kcal / data.target.kcal * 100) : null;
  const progressColor = calorieCopy?.exceeded ? colors.warn : mistBlueTheme.primary;
  const summaryHint = state.kind === 'loading' || (state.kind === 'ready' && !data) ? '正在读取这一天的记录…'
    : state.kind === 'error' ? '本机数据读取失败'
    : !data?.target ? '设置并确认营养目标后查看剩余'
    : data.incompleteCount ? '有记录缺少营养估算，暂不计算剩余' : calorieCopy?.hint;
  const periods = mealCalories(data?.meals ?? []);
  const maxMealKcal = Math.max(1, ...periods.map(p => p.kcal ?? 0));
  const profileRevision = planning?.profile?.revision;
  const planProfileRevision = planning?.current?.profile_revision;
  const profileEditedSincePlan = typeof profileRevision === 'number' && typeof planProfileRevision === 'number'
    && profileRevision > planProfileRevision;
  // 首读超过 300ms 才出占位，避免一闪。
  const showSkeleton = useDelayedFlag(state.kind === 'loading');
  return <MoonlightScene><View style={s.root}>
    <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.page, { paddingTop: inset.top + 8, paddingBottom: inset.bottom + tabBarHeight + 24 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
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
            <View>
              <View style={s.energyHeading}>
                <Text style={s.energyLabel}>{calorieCopy?.label ?? '还可以吃'}</Text>
                {consumedPercent !== null ? <Text style={s.energyPercent} accessibilityLabel={`已摄入目标热量的 ${consumedPercent}%`}>已摄入 {consumedPercent}%</Text> : null}
              </View>
              {state.kind === 'loading' ? <View accessible accessibilityRole="progressbar" accessibilityLabel="正在读取热量" style={s.valueSlot}>{showSkeleton ? <Skeleton width={126} height={32} radius={8} /> : null}</View> : <NumberText grouped style={[s.ringValue, calorieCopy?.exceeded && { color: colors.warn }]} value={calorieCopy?.amount ?? (data?.remaining == null ? null : Math.abs(data.remaining))}><Text style={s.ringUnit}> kcal</Text></NumberText>}
            </View>
            <View style={s.energyTrack}>
              {energyProgress !== null ? <View style={[s.energyFill, { width: `${100 * energyProgress}%`, backgroundColor: progressColor }]} /> : null}
            </View>
            {data?.remaining != null && data.total && data.target ? <View style={s.energyCaption}>
              <Text style={s.ringHint}>已摄入 {Math.round(data.total.kcal).toLocaleString()} kcal</Text>
              <Text style={s.ringHint}>参考目标 {Math.round(data.target.kcal).toLocaleString()} kcal</Text>
            </View> : null}
            {summaryHint ? <Text style={s.ringHint}>{summaryHint}</Text> : null}
          </Card>
          {planning?.review?.clockReversed ? <HealthNotice text="设备时间已回拨 · 请校准时间" onPress={onOpenHealth} /> : null}
          {profileEditedSincePlan ? <HealthNotice text="档案已修改 · 新目标需确认后生效" onPress={onOpenHealth} /> : null}
        </FadeIn>
        <FadeIn delay={100} style={s.section}>
          <View style={s.grid}>
            <Card style={s.metric}>
              <View>
                <View style={s.metricTop}><Icon name="flame" color={colors.calorie} size={18} /><Text style={s.metricLabel}>{homeDate === today ? '今日各餐' : '当日各餐'}</Text></View>
                <NumberText value={data?.total?.kcal} grouped animate={false} style={s.metricValue}><Text style={s.metricUnit}> kcal</Text></NumberText>
              </View>
              <View style={s.mealChart}>{periods.map(period => <View key={period.label} style={s.mealColumn} accessible accessibilityLabel={`${period.label} ${period.empty ? '未记录' : period.kcal === null ? '暂无热量数据' : `${Math.round(period.kcal)} kcal`}`}>
                <Text style={s.barValue}>{!data || period.kcal === null ? '—' : Math.round(period.kcal)}</Text>
                <View style={s.barSlot}><MealBar ratio={data ? (period.kcal ?? 0) / maxMealKcal : 0} color={colors.calorie} /></View>
                <Text style={s.barLabel}>{period.label}</Text>
              </View>)}</View>
            </Card>
            {(['carbs', 'fat', 'protein'] as const).map((key, i) => {
              const tint = colors[key];
              const label = ['碳水', '脂肪', '蛋白质'][i]!;
              const balance = nutrientBalance(data?.total?.[key], data?.target?.[key], 'g', !!data?.incompleteCount);
              const progressLabel = balance.progress === null ? `${label}进度暂无`
                : balance.over ? `${label}已超过目标` : `${label}已摄入目标的 ${Math.round(balance.progress * 100)}%`;
              return <Card key={key} style={s.metric}>
                <View>
                  <View style={s.metricTop}><Icon name={key} color={tint} size={18} /><Text style={s.metricLabel}>{label}</Text></View>
                  <NumberText value={data?.total?.[key]} decimals={1} animate={false} style={s.metricValue}><Text style={s.metricUnit}> g</Text></NumberText>
                </View>
                <View>
                  <View accessible accessibilityRole="progressbar" accessibilityLabel={progressLabel} style={s.metricTrack}>
                    {balance.progress !== null && balance.progress > 0 ? <View style={[s.metricFill, { backgroundColor: tint, width: `${100 * balance.progress}%` }]} /> : null}
                  </View>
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

type DayBox = { x: number; y: number; width: number; height: number };

/**
 * 单周日期行：复用食谱分类栏的滑动胶囊方案（spring speed 20 / bounciness 5），
 * 选中白卡平滑滑向目标日期，卡内反衬墨色文字随滑动同步过渡。
 */
function WeekPage({ start, pageWidth, shown, homeDate, today, hasRecord, numberFontLoaded, reduceMotion, onSelectDate }: {
  start: string; pageWidth: number; shown: boolean; homeDate: string; today: string;
  hasRecord: ReadonlySet<string>; numberFontLoaded: boolean; reduceMotion: boolean; onSelectDate: (date: string) => void;
}) {
  const days = weekOf(start);
  const [boxes, setBoxes] = useState<Record<string, DayBox>>({});
  const [slideX] = useState(() => new Animated.Value(0));
  const placedDay = useRef<string | null>(null);
  const activeDay = days.includes(homeDate) ? homeDate : null;
  const active = activeDay ? boxes[activeDay] : undefined;
  const measured = days.flatMap(day => { const box = boxes[day]; return box ? [{ day, box }] : []; });
  const ready = measured.length === days.length;
  const activeX = active?.x;
  useLayoutEffect(() => {
    if (!activeDay) { placedDay.current = null; return; }
    if (!ready || activeX === undefined) return;
    if (reduceMotion || placedDay.current === null || placedDay.current === activeDay) {
      placedDay.current = activeDay;
      slideX.setValue(activeX);
      return;
    }
    placedDay.current = activeDay;
    const spring = Animated.spring(slideX, { toValue: activeX, speed: 20, bounciness: 5, useNativeDriver: process.env.EXPO_OS !== 'web' });
    spring.start();
    return () => spring.stop();
  }, [ready, activeDay, activeX, reduceMotion, slideX]);
  return <View testID={`home-week-${start}`} style={[s.week, { width: pageWidth }]}
    importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!shown}>
    {days.map(day => {
      const future = day > today;
      const recorded = !future && hasRecord.has(day);
      // 三档：有记录 / 静态选中为墨色；无记录的过去日期为次文字色（≥4.5:1）；未来日期为不可用灰。
      const tone = recorded || (!ready && day === homeDate) ? { color: ink } : future ? { color: colors.disabled } : null;
      return <Pressable key={day}
        accessibilityRole="button" accessibilityLabel={`${formatDayLabel(day)}${recorded ? '，有记录' : ''}`} accessibilityState={{ selected: day === homeDate, disabled: future }}
        disabled={future} onPress={() => onSelectDate(day)}
        onLayout={e => {
          const { x, y, width, height } = e.nativeEvent.layout;
          setBoxes(prev => {
            const cur = prev[day];
            if (cur && cur.x === x && cur.y === y && cur.width === width && cur.height === height) return prev;
            return { ...prev, [day]: { x, y, width, height } };
          });
        }}
        // 量到位置之前先用静态选中样式，避免首帧闪烁。
        style={[s.day, !ready && day === homeDate && s.selectedDay]}><Text testID={`home-week-day-${day}`} style={[s.dayNumber, numberFontLoaded && s.dayNumberFont, tone]}>{parseIsoDate(day).d}</Text><Text style={[s.dayLabel, tone]}>周{weekdayOf(day)}</Text></Pressable>;
    })}
    {ready && active ? <Animated.View testID="home-week-pill" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[s.dayPill, { top: active.y, width: active.width, height: active.height, transform: [{ translateX: slideX }] }]}>
      <Animated.View style={{ transform: [{ translateX: Animated.multiply(slideX, -1) }] }}>
        {measured.map(({ day, box }) => <View key={day} style={[s.dayPillCell, { left: box.x, width: box.width, height: active.height }]}>
          <Text style={[s.dayNumber, numberFontLoaded && s.dayNumberFont, { color: ink }]}>{parseIsoDate(day).d}</Text>
          <Text style={[s.dayLabel, { color: ink }]}>周{weekdayOf(day)}</Text>
        </View>)}
      </Animated.View>
      <View pointerEvents="none" style={s.dayPillBorder} />
    </Animated.View> : null}
  </View>;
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
  const { numberFontLoaded, reduceMotion } = useMoonlight();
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
    {pages.map(start => <WeekPage key={start} start={start} pageWidth={pageWidth} shown={start === shown}
      homeDate={homeDate} today={today} hasRecord={hasRecord} numberFontLoaded={numberFontLoaded}
      reduceMotion={reduceMotion} onSelectDate={onSelectDate} />)}
  </ScrollView>;
}

const s = StyleSheet.create({
  root: { flex: 1 }, page: { paddingHorizontal: 20, alignSelf: 'center', width: '100%', maxWidth: 600 }, flex: { flex: 1 },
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
  day: { flex: 1, maxWidth: 44, minHeight: 64, justifyContent: 'center', alignItems: 'center', gap: 4, borderRadius: radius.card, borderWidth: 1, borderColor: 'transparent' },
  selectedDay: { backgroundColor: '#FFFFFF', borderColor: colors.control },
  dayPill: { position: 'absolute', left: 0, top: 0, borderRadius: radius.card, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  dayPillCell: { position: 'absolute', top: 0, justifyContent: 'center', alignItems: 'center', gap: 4 },
  dayPillBorder: { ...StyleSheet.absoluteFill, borderRadius: radius.card, borderWidth: 1, borderColor: colors.control },
  dayNumber: { color: muted, fontSize: 18, lineHeight: 24, fontWeight: '800', fontVariant: ['tabular-nums'] }, dayNumberFont: { fontFamily: 'Nunito_800ExtraBold' }, dayLabel: { color: muted, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  summary: { padding: 16, gap: 8, boxShadow: quietCardShadow },
  energyHeading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 8 },
  valueSlot: { minHeight: 48, justifyContent: 'center' },
  energyLabel: { color: muted, fontSize: 14, lineHeight: 20 },
  energyPercent: { color: muted, fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  ringValue: { color: ink, fontSize: 42, lineHeight: 48, fontVariant: ['tabular-nums'] },
  ringUnit: { color: muted, fontSize: 15, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 },
  energyTrack: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.track },
  energyFill: { height: '100%', borderRadius: 4 },
  energyCaption: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8 },
  ringHint: { color: muted, fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  // 健康档案提醒：白底小条 + 提醒色图标 + ›，看得出能点。
  notice: { minHeight: 48, marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.warnTint },
  noticeText: { flex: 1, color: ink, fontSize: 13, lineHeight: 20, fontWeight: '500' },
  // 四张小卡同高：标签和数字贴顶，进度贴底，中间的空隙由卡片自己分。
  section: { marginTop: 12 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: { width: '48%', flexGrow: 1, paddingVertical: 14, paddingHorizontal: 12, minHeight: 154, justifyContent: 'space-between', gap: 8, boxShadow: quietCardShadow },
  metricTop: { flexDirection: 'row', alignItems: 'center', gap: 6 }, metricLabel: { color: muted, fontSize: 13, lineHeight: 18 },
  metricValue: { color: ink, fontSize: 26, lineHeight: 32, marginTop: 3, fontVariant: ['tabular-nums'] },
  metricUnit: { color: muted, fontSize: 13, fontFamily: 'System', fontWeight: '600', letterSpacing: 0 },
  metricTrack: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  metricFill: { height: '100%', borderRadius: 3 },
  nutrientTarget: { color: muted, fontSize: 12, lineHeight: 18, fontWeight: '600', marginTop: 8, fontVariant: ['tabular-nums'] },
  mealChart: { flexDirection: 'row', gap: 2 }, mealColumn: { flex: 1, minWidth: 0, alignItems: 'center' },
  barSlot: { width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  barValue: { color: ink, fontSize: 11, lineHeight: 14, fontWeight: '600', marginBottom: 2, fontVariant: ['tabular-nums'] }, barLabel: { color: muted, fontSize: 11, lineHeight: 14, marginTop: 4 },
  // 饮食记录：一张卡里分行，不再一餐一张卡；「全部记录」收到标题右侧。
  listSection: { marginTop: 28 }, listHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  listAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2 }, listActionText: { color: colors.action, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  list: { paddingVertical: 4, paddingHorizontal: 16, boxShadow: quietCardShadow },
  recent: { minHeight: 76, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }, recentDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  thumb: { width: 52, height: 52, borderRadius: 12 },
  cardTitle: { color: ink, fontSize: 15, lineHeight: 22, fontWeight: '600' }, cardNote: { color: muted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  rowKcal: { color: ink, fontSize: 14, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] }, rowKcalUnit: { color: muted, fontSize: 12, fontWeight: '500' },
  empty: { padding: 20, boxShadow: quietCardShadow }, emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  emptyIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
});
