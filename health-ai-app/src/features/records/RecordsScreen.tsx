import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { addDays, formatDayLabel } from '../../domain/time/display.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { ConfirmDialog, PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';
import { useOptionalBackInterceptor } from '../../ui/navigation/BackContext.tsx';
import { MealPhotoPlaceholder } from '../../ui/qingshi/MealPhotoPlaceholder.tsx';
import { MealThumbnail } from '../../ui/qingshi/MealThumbnail.tsx';
import { thumbRelativePath } from '../../domain/photos/photoPaths.ts';
import { DietSummary } from './DietSummary.tsx';
import { insightTitle } from '../ai/insightPresentation.ts';
import { colors as qingshi, Card, radius, shadow } from '../../ui/qingshi/index.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { DatePickerSheet } from './DatePickerSheet.tsx';
import { buildRecordRows, pendingRows } from './recordsModel.ts';
import { periodOf } from '../../domain/meals/period.ts';
import { ContentFade, ImageShimmer, MealListSkeleton, SegmentedControl } from '../../ui/qingshi/premium/index.ts';

/**
 * R1 饮食记录整页 + R2 选日期（W1-06）。按统计日列出；以后的日期不能点；相册补记在这里。
 * 长按记录进入多选（传了 onDeleteMeals 才启用）：点击切换勾选，底部动作区显示「已选 N 条 / 取消 / 删除」；
 * 取消、返回键、切换日期都退出多选；离开页面时组件卸载，选择随之清空。
 */
const IN_FLIGHT = new Set(['queued', 'processing', 'retry_wait']);

export function RecordsScreen({ date, today, summaryHour, data, loading, error, recordDates, hasKey, keyPaused, managed, toUri, onSelectDate, onOpenMeal, onLibrary, onBack, onReload, onDeleteMeals }: {
  date: string; today: string; summaryHour?: number | null; data: DashboardData | null; loading: boolean; error: boolean; recordDates: string[]; hasKey: boolean | null; keyPaused: boolean; managed?: boolean;
  toUri: (path: string) => string; onSelectDate: (date: string) => void; onOpenMeal: (id: string) => void; onLibrary: () => void; onBack: () => void; onReload: () => void;
  /** 逐条删除选中的记录，返回没删掉的记录 id。 */
  onDeleteMeals?: (ids: string[]) => Promise<string[]>;
}) {
  const { colors } = useMoonlight();
  const [entranceFinished, setEntranceFinished] = useState(false);
  const finishEntrance = useCallback(() => setEntranceFinished(true), []);
  const [filter, setFilter] = useState<'all' | 'pending'>('all');
  const [picker, setPicker] = useState(false);
  // null = 不在多选模式；空集合 = 多选模式但没有勾选。
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const exitSelection = () => { if (deleting) return; setSelection(null); setConfirmDelete(false); setDeleteError(null); };
  const dateRef = useRef(date);
  useEffect(() => { dateRef.current = date; }, [date]);
  // 切换日期即退出多选（渲染期按日期重置，避免 effect 里 setState）。
  const [selectionDate, setSelectionDate] = useState(date);
  if (selectionDate !== date) { setSelectionDate(date); setSelection(null); setConfirmDelete(false); setDeleteError(null); }
  useOptionalBackInterceptor(selection !== null, () => { exitSelection(); return true; });
  const initialLoading = loading && !data;
  const rows = useMemo(() => buildRecordRows(data?.meals ?? [], { hasKey, keyPaused, managed }), [data, hasKey, keyPaused, managed]);
  // 只统计仍在列表里的记录；删掉的记录刷新后自然从选择里消失。
  const selectedIds = selection ? rows.filter(r => selection.has(r.id)).map(r => r.id) : [];
  const toggle = (id: string) => setSelection(prev => { const next = new Set(prev ?? []); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const startSelection = (id: string) => { if (!onDeleteMeals) return; if (selection) toggle(id); else { setDeleteError(null); setSelection(new Set([id])); } };
  // 一次分组：只随数据变化重算，勾选 / 取消不再重新分组。
  const mealById = useMemo(() => new Map((data?.meals ?? []).map((m) => [m.id, m])), [data]);
  // 确认框只留一句标题；选中项含识别中的记录时，补一句收费提示。
  const selectedInFlight = selectedIds.some(id => IN_FLIGHT.has(mealById.get(id)?.jobState ?? ''));
  const runDelete = () => {
    if (deleting || !onDeleteMeals || !selectedIds.length) return;
    const ids = selectedIds;
    const startedOn = date;
    setDeleting(true); setDeleteError(null);
    void onDeleteMeals(ids).catch(() => ids).then((failed) => {
      setConfirmDelete(false);
      // 删除过程中换了日期：多选已随日期退出，不再把失败项带到新日期。
      if (!failed.length || dateRef.current !== startedOn) { setSelection(null); return; }
      setSelection(new Set(failed));
      setDeleteError(`有 ${failed.length} 条记录没有删除，已保持选中，可再次删除重试。`);
    }).finally(() => setDeleting(false));
  };
  const pending = useMemo(() => pendingRows(rows), [rows]);
  const shown = filter === 'pending' ? pending : rows;
  const groups = useMemo(() => {
    const out: Record<ReturnType<typeof periodOf>, typeof rows> = { 早餐: [], 午餐: [], 晚餐: [], 加餐: [] };
    for (const row of shown) out[periodOf(row.mealType, row.time)].push(row);
    return out;
  }, [shown]);
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  const hasRecord = new Set(recordDates);
  // 路由传入的小时让跨小时的根更新通过 memo。筛选等局部更新也读取当下小时。
  const currentSummaryHour = date === today && summaryHour !== null ? new Date().getHours() : null;
  const footer = selection ? <View style={{ gap: 8 }}>
    {deleteError ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[note, { color: colors.error }]}>{deleteError}</Text> : null}
    <View style={s.selectBar}>
      <Text style={[body, s.selectCount]}>已选 {selectedIds.length} 条</Text>
      <PillButton style={s.selectAction} label="取消" onPress={exitSelection} disabled={deleting} />
      <PillButton style={s.selectAction} label="删除" variant="danger" icon="trash" busy={deleting} disabled={!selectedIds.length}
        onPress={() => { setDeleteError(null); setConfirmDelete(true); }} />
    </View>
  </View> : undefined;
  return <PageScaffold title="饮食" rootTitle hideBack onBack={onBack} footer={footer} compactFooter onContentEntered={finishEntrance}
    right={<DateSwitcher date={date} today={today} onSelectDate={onSelectDate} disabled={!!selection} onOpenPicker={() => setPicker(true)} />}>
    {!initialLoading && !error && data ? <ContentFade animateOnMount={entranceFinished}><DietSummary data={data} hour={currentSummaryHour} /></ContentFade> : null}
    <View style={s.chips}>
      <SegmentedControl style={s.segments} value={filter} onChange={setFilter}
        options={[{ key: 'all', label: '全部' }, { key: 'pending', label: `待处理 ${pending.length}` }]} />
      <Pressable accessibilityRole="button" accessibilityLabel="从相册补记" onPress={onLibrary}
        style={({ pressed }) => [s.pill, { backgroundColor: pressed ? colors.pressed : colors.surface }]}>
        <Icon name="library" color={colors.ink} size={18} /><Text style={s.pillText}>从相册补记</Text>
      </Pressable>
    </View>
    {initialLoading ? <MealListSkeleton rows={3} label="正在读取记录" /> : null}
    {error ? <View style={{ gap: 12 }}><Text accessibilityRole="alert" style={body}>本机记录读取失败。</Text><PillButton label="重新读取" onPress={onReload} /></View> : null}
    {!initialLoading && !error && !rows.length ? <View style={s.emptyDay}>
      <View style={s.emptyDayIcon}><Icon name="records" size={21} color={colors.muted} /></View>
      <Text style={s.emptyDayLabel}>这一天还没有记录</Text>
    </View> : null}
    {!initialLoading && !error && rows.length ? <ContentFade animateOnMount={entranceFinished} style={{ gap: 12 }}>
      {PERIODS.map(period => {
        const group = groups[period];
        if (!group.length) return null;
        const meals = group.map(r => mealById.get(r.id));
        const complete = meals.every(m => !!m?.nutrition);
        const kcal = meals.reduce((sum, m) => sum + (m?.nutrition?.kcal ?? 0), 0);
        return <Card key={period} style={s.group}>
          <View style={s.dayHeader}><Text style={s.period}>{period}</Text>{/* 只有一条且已估算时，小计和这一行的热量是同一个数，不重复写。 */}
            {complete && group.length === 1 ? null : <View style={s.periodKcalRow}><Icon name="flame" color={qingshi.calorie} size={14} /><Text style={[note, s.periodKcal]}>{complete ? `${Math.round(kcal)} kcal` : meals.some(m => !!m?.nutrition) ? `已知 ${Math.round(kcal)} kcal · ${meals.filter(m => !m?.nutrition).length} 条未计入` : '— kcal'}</Text></View>}</View>
          {group.map((r,i) => { const meal = meals[i]; const calories = meal?.nutrition ? `${Math.round(meal.nutrition.kcal)} kcal` : '—';
            const checked = !!selection?.has(r.id);
            return <Pressable key={r.id} accessibilityRole={selection ? 'checkbox' : 'button'} accessibilityState={selection ? { checked } : undefined}
              accessibilityLabel={selection ? `${r.time}，${calories}，${checked ? '已选中' : '未选中'}` : `${r.time}，${calories}，查看餐食详情`}
              accessibilityHint={onDeleteMeals && !selection ? '长按进入多选' : undefined}
              onPress={() => selection ? toggle(r.id) : onOpenMeal(r.id)} onLongPress={onDeleteMeals ? () => startSelection(r.id) : undefined}
            style={({ pressed }) => [s.row, { borderColor: colors.rule, borderBottomWidth: i === group.length - 1 ? 0 : StyleSheet.hairlineWidth, opacity: pressed ? 0.65 : 1 }]}>
            {selection ? <View testID={`record-check-${r.id}`} style={[s.check, { borderColor: checked ? colors.ink : colors.rule, backgroundColor: checked ? colors.ink : 'transparent' }]}>
              {checked ? <Icon name="check" color="#FFFFFF" size={16} /> : null}
            </View> : null}
            <View>
              {r.photoPath ? <MealThumbnail uri={toUri(thumbRelativePath(r.photoPath))} fallbackUri={toUri(r.photoPath)} imageStyle={s.thumb} placeholderStyle={s.thumb} accessibilityLabel="餐食缩略图" /> : <MealPhotoPlaceholder style={s.thumb} />}
              <ImageShimmer active={r.status.kind === 'processing'} />
            </View>
            <View style={{ flex: 1 }}><Text numberOfLines={1} ellipsizeMode="tail" style={[body, { fontSize: 15, fontWeight: '600' }]}>{insightTitle(r.status, r.names, meal?.recognition?.quality ?? 'none')}</Text>
              <Text style={[note, { fontSize: 13, lineHeight: 20 }]}>{r.time}</Text>
            </View>
            <Text style={[body, s.rowKcal]}>{meal?.nutrition ? <>{Math.round(meal.nutrition.kcal)}<Text style={s.rowKcalUnit}> kcal</Text></> : calories}</Text>
          </Pressable>; })}
        </Card>;
      })}
      {!shown.length ? <Text style={note}>这一天没有待处理的记录。</Text> : null}
    </ContentFade> : null}
    {/* 每次打开由 DatePickerSheet 按当前选中日期重置；关闭时保持挂载以便完整播放下滑退出动效。 */}
    {date && today ? <DatePickerSheet visible={picker} resetOnOpen selected={date} today={today} recordDates={hasRecord} onClose={() => setPicker(false)}
      onPick={(d) => { setPicker(false); onSelectDate(d); }} /> : null}
    <ConfirmDialog visible={confirmDelete && !!selection} title={`删除选中的 ${selectedIds.length} 条饮食记录？`} busy={deleting} destructive cancelLabel="保留" confirmLabel={`删除 ${selectedIds.length} 条`}
      onCancel={() => setConfirmDelete(false)} onConfirm={runDelete}
      paragraphs={selectedInFlight ? ['有记录正在识别，可能已收费。'] : []} />
  </PageScaffold>;
}

/**
 * 饮食页顶栏右侧的日期胶囊：左右箭头各换一天，也可以在胶囊上左右滑（往左滑看后一天，不能滑过今天）；点中间的日期打开日历。
 * 多选时锁住换日期，避免把选择清掉。
 */
function DateSwitcher({ date, today, onSelectDate, disabled, onOpenPicker }: { date: string; today: string; onSelectDate: (date: string) => void; disabled: boolean; onOpenPicker: () => void }) {
  const { colors, reduceMotion, rememberFocus } = useMoonlight();
  const opener = useRef<ComponentRef<typeof View> | null>(null);
  const [slide] = useState(() => new Animated.Value(0));
  const canNext = !!date && !!today && date < today;
  const pan = useMemo(() => {
    const go = (step: number) => {
      if (!date || disabled) return;
      const next = addDays(date, step);
      if (today && next > today) return;
      void Haptics.selectionAsync().catch(() => undefined);
      onSelectDate(next);
      if (reduceMotion) return;
      slide.setValue(step * 28);
      Animated.timing(slide, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    };
    return { go, responder: PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 16 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderRelease: (_, g) => { if (g.dx <= -40) go(1); else if (g.dx >= 40) go(-1); },
      onPanResponderTerminationRequest: () => true,
    }) };
  }, [date, today, disabled, onSelectDate, reduceMotion, slide]);
  return <View {...pan.responder.panHandlers} style={s.dateRow}>
    <DateArrow icon="chevronBack" label="前一天" disabled={!date || disabled} onPress={() => pan.go(-1)} />
    <Pressable ref={opener} accessibilityRole="button" accessibilityLabel="选择日期" accessibilityValue={date ? { text: formatDayLabel(date) } : undefined}
      onPress={() => { rememberFocus(opener); onOpenPicker(); }} style={({ pressed }) => [s.dateLabel, pressed && { opacity: 0.6 }]}>
      <Animated.Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ textAlign: 'center', color: colors.ink, fontSize: 15, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'],
        opacity: slide.interpolate({ inputRange: [-28, 0, 28], outputRange: [0.2, 1, 0.2] }), transform: [{ translateX: slide }] }}>
        {date ? formatDayLabel(date) : '正在读取统计日'}
      </Animated.Text>
    </Pressable>
    <DateArrow icon="chevron" label="后一天" disabled={!canNext || disabled} onPress={() => pan.go(1)} />
  </View>;
}

function DateArrow({ icon, label, disabled, onPress }: { icon: 'chevron' | 'chevronBack'; label: string; disabled: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
    style={({ pressed }) => [s.dateArrow, pressed && { opacity: 0.5 }]}>
    <Icon name={icon} size={18} color={disabled ? qingshi.disabled : qingshi.text} />
  </Pressable>;
}

/** 固定展示顺序；与 periodOf 的返回值一一对应。 */
const PERIODS = ['早餐', '午餐', '晚餐', '加餐'] as const;


const s = StyleSheet.create({
  emptyDay: { alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 16, backgroundColor: qingshi.surface,
    borderRadius: radius.card, borderWidth: 1, borderColor: qingshi.border },
  emptyDayIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: qingshi.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  emptyDayLabel: { color: qingshi.muted, fontSize: 15, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  segments: { flexGrow: 1, flexBasis: 176, maxWidth: 280 },
  // 日期胶囊：一块白底（控件描边、不带阴影），两端是箭头，中间是日期。
  dateRow: { flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 20, backgroundColor: qingshi.surface, borderWidth: 1, borderColor: qingshi.control },
  dateArrow: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  dateLabel: { minWidth: 104, height: 38, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' },
  // 「从相册补记」与分段控件同高（44），白底 + 控件描边。
  pill: { minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: qingshi.control, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillText: { color: qingshi.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  // 餐次卡：上下留白收紧，行自己带 12 的内边距；餐次名是卡内小标题。
  group: { paddingTop: 16, paddingBottom: 4, paddingHorizontal: 16 },
  period: { color: qingshi.muted, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  dayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowKcalUnit: { color: qingshi.muted, fontSize: 12, fontWeight: '500' },
  // 热量字用墨色（橙字只有 2.7:1），橙色只留在火焰图标上，和首页营养卡同一做法。
  periodKcalRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  periodKcal: { color: qingshi.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
  rowKcal: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  // 多选底栏：一条浮起的白色胶囊，和营养卡同边线同阴影。
  selectBar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, paddingLeft: 18, borderRadius: 28, backgroundColor: qingshi.surface, borderWidth: 1, borderColor: qingshi.cardEdge, boxShadow: shadow },
  selectCount: { flex: 1, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  selectAction: { minWidth: 88, minHeight: 44, paddingHorizontal: 16, paddingVertical: 8 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  thumb: { width: 52, height: 52, borderRadius: 12 },
});
