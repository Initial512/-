import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { addDays, formatDayLabel, formatMonthDay, monthGrid, parseIsoDate } from '../../domain/time/display.ts';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { ConfirmDialog, EmptyState, PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';
import { useOptionalBackInterceptor } from '../../ui/navigation/BackContext.tsx';
import { MealPhotoPlaceholder } from '../../ui/oura/MealPhotoPlaceholder.tsx';
import { MealThumbnail } from '../../ui/oura/MealThumbnail.tsx';
import { thumbRelativePath } from '../../domain/photos/photoPaths.ts';
import { DietSummary } from './DietSummary.tsx';
import { insightTitle } from '../ai/insightPresentation.ts';
import { colors as orea, Card, shadow } from '../../ui/oura/index.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { BACKFILL_TIMES, clampBackfillDate, type BackfillSlot } from './albumBackfill.ts';
import { buildRecordRows, pendingRows, periodOf } from './recordsModel.ts';
import { ContentFade, ImageShimmer, MealListSkeleton, SegmentedControl } from '../../ui/oura/premium/index.ts';

/**
 * R1 饮食记录整页 + R2 选日期（W1-06）。按统计日列出；以后的日期不能点；相册补记在这里。
 * 长按记录进入多选（传了 onDeleteMeals 才启用）：点击切换勾选，底部动作区显示「已选 N 条 / 取消 / 删除」；
 * 取消、返回键、切换日期都退出多选；离开页面时组件卸载，选择随之清空。
 */
const IN_FLIGHT = new Set(['queued', 'processing', 'retry_wait']);

export function RecordsScreen({ date, today, data, loading, error, recordDates, hasKey, keyPaused, toUri, onSelectDate, onOpenMeal, onLibrary, onBack, onReload, onDeleteMeals }: {
  date: string; today: string; data: DashboardData | null; loading: boolean; error: boolean; recordDates: string[]; hasKey: boolean | null; keyPaused: boolean;
  toUri: (path: string) => string; onSelectDate: (date: string) => void; onOpenMeal: (id: string) => void; onLibrary: () => void; onBack: () => void; onReload: () => void;
  /** 逐条删除选中的记录，返回没删掉的记录 id。 */
  onDeleteMeals?: (ids: string[]) => Promise<string[]>;
}) {
  const { colors } = useMoonlight();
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
  const rows = useMemo(() => buildRecordRows(data?.meals ?? [], { hasKey, keyPaused }), [data, hasKey, keyPaused]);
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
  const footer = selection ? <View style={{ gap: 8 }}>
    {deleteError ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[note, { color: colors.error }]}>{deleteError}</Text> : null}
    <View style={s.selectBar}>
      <Text style={[body, s.selectCount]}>已选 {selectedIds.length} 条</Text>
      <PillButton style={s.selectAction} label="取消" onPress={exitSelection} disabled={deleting} />
      <PillButton style={s.selectAction} label="删除" variant="danger" icon="trash" busy={deleting} disabled={!selectedIds.length}
        onPress={() => { setDeleteError(null); setConfirmDelete(true); }} />
    </View>
  </View> : undefined;
  return <PageScaffold title="饮食" rootTitle hideBack onBack={onBack} footer={footer} compactFooter
    right={<SurfaceIconButton icon="calendar" label="选择日期" opensOverlay onPress={() => setPicker(true)} />}>
    <DateSwitcher date={date} today={today} onSelectDate={onSelectDate} disabled={!!selection} />
    {!loading && !error && data ? <ContentFade><DietSummary data={data} hour={date === today ? new Date().getHours() : null} /></ContentFade> : null}
    <View style={s.chips}>
      <SegmentedControl style={s.segments} value={filter} onChange={setFilter}
        options={[{ key: 'all', label: '全部' }, { key: 'pending', label: `待处理 ${pending.length}` }]} />
      <Pressable accessibilityRole="button" accessibilityLabel="从相册补记" onPress={onLibrary}
        style={({ pressed }) => [s.pill, { backgroundColor: pressed ? colors.pressed : colors.surface }]}>
        <Icon name="library" color={colors.ink} size={18} /><Text style={s.pillText}>从相册补记</Text>
      </Pressable>
    </View>
    {loading ? <MealListSkeleton rows={3} label="正在读取记录" /> : null}
    {error ? <View style={{ gap: 12 }}><Text accessibilityRole="alert" style={body}>本机记录读取失败。</Text><PillButton label="重新读取" onPress={onReload} /></View> : null}
    {!loading && !error && !rows.length ? <EmptyState icon="records" title="这一天还没有记录" body="可以回首页拍照，或从相册补记。" /> : null}
    {!loading && !error && rows.length ? <ContentFade style={{ gap: 12 }}>
      {PERIODS.map(period => {
        const group = groups[period];
        if (!group.length) return null;
        const meals = group.map(r => mealById.get(r.id));
        const complete = meals.every(m => !!m?.nutrition);
        const kcal = meals.reduce((sum, m) => sum + (m?.nutrition?.kcal ?? 0), 0);
        return <Card key={period} style={s.group}>
          <View style={s.dayHeader}><Text style={s.period}>{period}</Text>{/* 只有一条且已估算时，小计和这一行的热量是同一个数，不重复写。 */}
            {complete && group.length === 1 ? null : <View style={s.periodKcalRow}><Icon name="flame" color={orea.calorie} size={14} /><Text style={[note, s.periodKcal]}>{complete ? `${Math.round(kcal)} kcal` : meals.some(m => !!m?.nutrition) ? `已知 ${Math.round(kcal)} kcal · ${meals.filter(m => !m?.nutrition).length} 条未计入` : '— kcal'}</Text></View>}</View>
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
    {/* 每次打开都从当前选中的日期开始（key 变化即重新开始）；关掉不换日期 */}
    {date && today ? <DatePickerSheet key={picker ? `open-${date}` : 'closed'} visible={picker} selected={date} today={today} recordDates={hasRecord} onClose={() => setPicker(false)}
      onPick={(d) => { setPicker(false); onSelectDate(d); }} /> : null}
    <ConfirmDialog visible={confirmDelete && !!selection} title={`删除选中的 ${selectedIds.length} 条饮食记录？`} busy={deleting} destructive cancelLabel="保留" confirmLabel={`删除 ${selectedIds.length} 条`}
      onCancel={() => setConfirmDelete(false)} onConfirm={runDelete}
      paragraphs={selectedInFlight ? ['有记录正在识别，可能已收费。'] : []} />
  </PageScaffold>;
}

/**
 * R2 选日期：关闭 / 返回键回 R1，不换日期；以后的日期不能点。
 * 查看模式（不传 backfill / minDate）：有记录黑色，无记录的过去日期灰色可点，未来日期更淡且不可点。
 * 选择模式（补记 / 修改日期）：只区分能选（黑）和不能选（灰），不按有无记录上色。
 */
export function DatePickerSheet({ visible, selected, today, recordDates, onClose, onPick, backfill, minDate, confirmPrefix = '查看' }: {
  visible: boolean; selected: string; today: string; recordDates: Set<string>; onClose: () => void; onPick: (date: string) => void;
  minDate?: string;
  /** 非补记模式下主按钮的前缀，如修改日期用「确认修改」；默认「查看」。 */
  confirmPrefix?: string;
  backfill?: { minDate: string; onConfirm: (date: string, slot: BackfillSlot) => void };
}) {
  const { colors } = useMoonlight();
  const firstDate = backfill?.minDate ?? minDate;
  const initialDate = firstDate ? clampBackfillDate(selected, firstDate, today) : selected;
  const [month, setMonth] = useState(() => { const p = parseIsoDate(initialDate); return { y: p.y, m: p.m }; });
  const [choice, setChoice] = useState(initialDate);
  const [slot, setSlot] = useState<BackfillSlot>('午餐');
  const min = firstDate ? parseIsoDate(firstDate) : null;
  const canPrevious = !min || month.y > min.y || (month.y === min.y && month.m > min.m);
  const disabledDate = (date: string) => date > today || !!(firstDate && date < firstDate);
  const viewMode = !firstDate;
  // 所有模式的选中日都是墨色实心圆 + 白字（700），不随有无记录变灰；今天未选中时保留蓝色描边圈。
  const dayColor = (date: string) => date === choice ? '#FFFFFF'
    : viewMode ? date > today ? DAY_FUTURE : recordDates.has(date) ? colors.ink : DAY_EMPTY
      : disabledDate(date) ? DAY_FUTURE : colors.ink;
  const t = parseIsoDate(today);
  const canNext = month.y < t.y || (month.y === t.y && month.m < t.m);
  const shift = (n: number) => setMonth(({ y, m }) => { const k = y * 12 + (m - 1) + n; return { y: Math.floor(k / 12), m: (k % 12) + 1 }; });
  const days = monthGrid(month.y, month.m);
  // Explicit seven-cell rows avoid Android percentage rounding wrapping Sunday.
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, column) => days[week * 7 + column] ?? null));
  return <Sheet visible={visible} title={backfill ? '补记日期与餐次' : '选择日期'} onClose={onClose}>
    <View style={s.monthBar}>
      <SurfaceIconButton compact icon="chevronBack" label="上个月" disabled={!canPrevious} onPress={() => shift(-1)} />
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 17, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'], flex: 1, textAlign: 'center' }}>{month.y}年{month.m}月</Text>
      <SurfaceIconButton compact icon="chevron" label="下个月" disabled={!canNext} onPress={() => shift(1)} />
    </View>
    <View testID="date-picker-calendar">
      <View testID="date-picker-weekdays" style={s.calendarRow}>
        {['一', '二', '三', '四', '五', '六', '日'].map((w) => <View key={w} style={[s.cell, s.headCell]}><Text style={s.weekday}>{w}</Text></View>)}
      </View>
      {weeks.map((week, row) => <View key={row} testID={`date-picker-week-${row}`} style={s.calendarRow}>
      {week.map((d, i) => d === null ? <View key={`b${i}`} style={s.cell} /> : <Pressable key={d} disabled={disabledDate(d)}
        onPress={() => setChoice(d)} accessibilityRole="button" accessibilityState={{ selected: d === choice, disabled: disabledDate(d) }}
        accessibilityLabel={`${formatDayLabel(d)}${d === today ? '，今天' : ''}${recordDates.has(d) ? '，有记录' : ''}`} style={s.cell}>
        <View testID={`date-picker-circle-${d}`} style={[s.dayCircle, d === choice ? { backgroundColor: colors.ink, borderRadius: 20 } : d === today ? { borderWidth: 1.5, borderColor: orea.blue, borderRadius: 20 } : null]}>
          <Text testID={`date-picker-day-${d}`} style={{ color: dayColor(d), fontSize: 15, fontWeight: d === choice ? '700' : '600', fontVariant: ['tabular-nums'] }}>{parseIsoDate(d).d}</Text>
        </View>
        <View testID={`date-picker-dot-${d}`} style={[s.dot, { backgroundColor: recordDates.has(d) ? orea.blue : 'transparent' }]} />
      </Pressable>)}
      </View>)}
    </View>
    {backfill ? <View style={{ gap: 10 }}>
      <Text style={{ color: colors.ink, fontSize: 16, fontWeight: '700' }}>餐次</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(Object.keys(BACKFILL_TIMES) as BackfillSlot[]).map((period) => <Pressable key={period} accessibilityRole="button" accessibilityLabel={period}
          accessibilityState={{ selected: period === slot }} onPress={() => setSlot(period)}
          style={[s.chip, period === slot ? { backgroundColor: colors.ink, borderColor: colors.ink } : { backgroundColor: colors.surface, borderColor: orea.control }]}>
          <Text style={{ color: period === slot ? '#FFFFFF' : colors.ink, fontSize: 15, fontWeight: '600' }}>{period}</Text>
        </Pressable>)}
      </View>
    </View> : null}
    <View testID="date-picker-actions" style={{flexDirection: 'row', gap: 12}}>
      <PillButton style={s.calendarSecondary} numberOfLines={1} label="回到今天" onPress={() => {setChoice(today); setMonth({y:t.y,m:t.m});}} />
      <PillButton style={s.calendarPrimary} numberOfLines={1} variant="primary" label={backfill ? `确认补记 ${formatMonthDay(choice)}` : `${confirmPrefix} ${formatMonthDay(choice)}`} onPress={() => backfill ? backfill.onConfirm(clampBackfillDate(choice, backfill.minDate, today), slot) : onPick(choice)} />
    </View>
  </Sheet>;
}

/**
 * 饮食页日期行：左右按钮各换一天，也可以在这一行上左右滑。往左滑看后一天，不能滑过今天。
 * 多选时锁住，避免换日期把选择清掉。
 */
function DateSwitcher({ date, today, onSelectDate, disabled }: { date: string; today: string; onSelectDate: (date: string) => void; disabled: boolean }) {
  const { colors, reduceMotion } = useMoonlight();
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
    <SurfaceIconButton compact icon="chevronBack" label="前一天" disabled={!date || disabled} onPress={() => pan.go(-1)} />
    <Animated.Text accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: 'center', color: colors.ink, fontSize: 16, lineHeight: 24, fontWeight: '700',
      opacity: slide.interpolate({ inputRange: [-28, 0, 28], outputRange: [0.2, 1, 0.2] }), transform: [{ translateX: slide }] }}>
      {date ? formatDayLabel(date) : '正在读取统计日'}
    </Animated.Text>
    <SurfaceIconButton compact icon="chevron" label="后一天" disabled={!canNext || disabled} onPress={() => pan.go(1)} />
  </View>;
}

/** 固定展示顺序；与 periodOf 的返回值一一对应。 */
const PERIODS = ['早餐', '午餐', '晚餐', '加餐'] as const;

/**
 * 无记录的过去日期（查看模式，仍可点）用次文字色，白底上约 4.7:1；
 * 不可选 / 未来日期用不可用灰，不再叠透明度（叠了之后几乎看不见）。
 */
const DAY_EMPTY = orea.muted;
const DAY_FUTURE = orea.disabled;

const s = StyleSheet.create({

  dayCircle: { width: 40, height: 40, aspectRatio: 1, borderRadius: 20, overflow: 'hidden', flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  // 记录点贴单元格底边：40 圆在 52 高单元格里底边在 46，点占 48–52，与圆留 2 的缝，实心选中圆下也不粘连。
  dot: { width: 4, height: 4, borderRadius: 2, position: 'absolute', bottom: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  segments: { flexGrow: 1, flexBasis: 176, maxWidth: 280 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  chip: { minHeight: 44, minWidth: 64, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  // 「从相册补记」与分段控件同高（44），白底 + 控件描边。
  pill: { minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: orea.control, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillText: { color: orea.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  // 餐次卡：上下留白收紧，行自己带 12 的内边距；餐次名是卡内小标题。
  group: { paddingTop: 16, paddingBottom: 4, paddingHorizontal: 16 },
  period: { color: orea.muted, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  dayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowKcalUnit: { color: orea.muted, fontSize: 12, fontWeight: '500' },
  // 热量字用墨色（橙字只有 2.7:1），橙色只留在火焰图标上，和首页营养卡同一做法。
  periodKcalRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  periodKcal: { color: orea.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
  rowKcal: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  // 多选底栏：一条浮起的白色胶囊，和营养卡同边线同阴影。
  selectBar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, paddingLeft: 18, borderRadius: 28, backgroundColor: orea.surface, borderWidth: 1, borderColor: orea.cardEdge, boxShadow: shadow },
  selectCount: { flex: 1, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  selectAction: { minWidth: 88, minHeight: 44, paddingHorizontal: 16, paddingVertical: 8 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  thumb: { width: 52, height: 52, borderRadius: 12 },
  monthBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  calendarRow: { flexDirection: 'row' },
  cell: { flex: 1, minWidth: 0, alignItems: 'center', minHeight: 52, justifyContent: 'center' },
  // 星期表头比日期行矮、字更小，层级与日期数字分开。
  headCell: { minHeight: 32 }, weekday: { color: orea.muted, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  // 底部两按钮同高同圆角；次 : 主 = 1 : 1.5，主按钮放得下完整日期。
  calendarSecondary: { flex: 1, minWidth: 0, height: 52, minHeight: 52, paddingHorizontal: 10 },
  calendarPrimary: { flex: 1.5, minWidth: 0, height: 52, minHeight: 52, paddingHorizontal: 10 },
});
