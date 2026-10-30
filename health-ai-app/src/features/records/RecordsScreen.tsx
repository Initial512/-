import { useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { formatDayLabel, formatMonthDay, monthGrid, parseIsoDate, weekOf, weekdayOf } from '../../domain/time/display.ts';
import { GlassIconButton } from '../../ui/moonlight/Glass.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { EmptyState, PageScaffold, Panel, PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { buildRecordRows, daySummary, pendingRows } from './recordsModel.ts';

/** R1 饮食记录整页 + R2 选日期（W1-06）。按统计日列出；以后的日期不能点；相册补记在这里。 */
export function RecordsScreen({ date, today, data, loading, error, recordDates, hasKey, keyPaused, toUri, onSelectDate, onOpenMeal, onLibrary, onBack, onReload }: {
  date: string; today: string; data: DashboardData | null; loading: boolean; error: boolean; recordDates: string[]; hasKey: boolean | null; keyPaused: boolean;
  toUri: (path: string) => string; onSelectDate: (date: string) => void; onOpenMeal: (id: string) => void; onLibrary: () => void; onBack: () => void; onReload: () => void;
}) {
  const { colors } = useMoonlight();
  const [filter, setFilter] = useState<'all' | 'pending'>('all');
  const [picker, setPicker] = useState(false);
  const rows = useMemo(() => buildRecordRows(data?.meals ?? [], { hasKey, keyPaused }), [data, hasKey, keyPaused]);
  const pending = pendingRows(rows);
  const shown = filter === 'pending' ? pending : rows;
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  const hasRecord = new Set(recordDates);
  const chip = (label: string, selected: boolean, onPress: () => void) => <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
    onPress={onPress} style={[s.chip, { borderColor: selected ? colors.ink : colors.rule, borderWidth: selected ? 1.5 : 1, backgroundColor: colors.tint }]}>
    <Text style={[note, { color: colors.ink }]}>{label}</Text>
  </Pressable>;
  return <PageScaffold title="饮食记录" onBack={onBack}
    right={<GlassIconButton icon="calendar" label="选择日期" opensOverlay onPress={() => setPicker(true)} />}>
    <View style={s.week} accessibilityRole="tablist">
      {weekOf(date).map((d) => {
        const future = d > today; const selected = d === date; const isToday = d === today;
        return <Pressable key={d} disabled={future} onPress={() => onSelectDate(d)} accessibilityRole="tab"
          accessibilityLabel={`${formatDayLabel(d)}${isToday ? '，今天' : ''}${hasRecord.has(d) ? '，有记录' : ''}${future ? '，以后的日期不能选' : ''}`}
          accessibilityState={{ selected, disabled: future }} style={[s.day, { opacity: future ? 0.35 : 1 }]}>
          <Text style={[note, { fontSize: 13, lineHeight: 18 }]}>{weekdayOf(d)}</Text>
          <View style={[s.dayCircle, selected ? { borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.tint } : isToday ? { borderWidth: 1, borderColor: colors.outline } : null]}>
            <Text style={[body, { fontVariant: ['tabular-nums'] }]}>{parseIsoDate(d).d}</Text>
          </View>
          <View style={[s.dot, { backgroundColor: hasRecord.has(d) ? colors.outline : 'transparent' }]} />
        </Pressable>;
      })}
    </View>
    <View style={s.chips}>
      {chip('全部', filter === 'all', () => setFilter('all'))}
      {chip(`待处理 ${pending.length}`, filter === 'pending', () => setFilter('pending'))}
      <View style={{ flex: 1 }} />
      <Pressable accessibilityRole="button" accessibilityLabel="从相册补记" onPress={onLibrary}
        style={({ pressed }) => [s.pill, { borderColor: colors.rule, backgroundColor: pressed ? colors.pressed : colors.tint }]}>
        <Icon name="library" color={colors.ink} size={20} /><Text style={[note, { color: colors.ink }]}>从相册补记</Text>
      </Pressable>
    </View>
    {loading ? <ActivityIndicator color={colors.ink} accessibilityLabel="正在读取记录" /> : null}
    {error ? <View style={{ gap: 12 }}><Text accessibilityRole="alert" style={body}>本机记录读取失败。</Text><PillButton label="重新读取" onPress={onReload} /></View> : null}
    {!loading && !error && !rows.length ? <EmptyState icon="records" title="这一天还没有记录" body="可以回首页拍照，或从相册补记。" /> : null}
    {!error && rows.length ? <Panel>
      <View style={[s.dayHeader, { borderColor: colors.rule }]}>
        <Text accessibilityRole="header" style={body}>{formatDayLabel(date)}</Text><Text style={note}>{daySummary(data)}</Text>
      </View>
      {shown.length ? shown.map((r, i) => <Pressable key={r.id} accessibilityRole="button"
        accessibilityLabel={`${r.time}，${r.timeSource.warn ? `${r.timeSource.label}，` : ''}${r.status.line}`} onPress={() => onOpenMeal(r.id)}
        style={({ pressed }) => [s.row, { borderColor: colors.rule, borderBottomWidth: i === shown.length - 1 ? 0 : StyleSheet.hairlineWidth, backgroundColor: pressed ? colors.pressed : 'transparent' }]}>
        {r.photoPath ? <Image source={{ uri: toUri(r.photoPath) }} style={s.thumb} accessible={false} /> : <View style={[s.thumb, s.noThumb, { borderColor: colors.rule }]}><Icon name="camera" color={colors.muted} size={22} /></View>}
        <View style={{ flex: 1 }}>
          <Text style={body}>{r.time}{r.timeSource.warn ? <Text style={{ color: colors.warning, fontSize: 13 }}>  {r.timeSource.label}</Text> : null}</Text>
          <Text style={[note, r.status.kind === 'needs_confirmation' && { color: colors.warning }]}>{r.status.line}</Text>
        </View>
        <Icon name="chevron" color={colors.ink} size={20} />
      </Pressable>) : <Text style={[note, { paddingVertical: 16 }]}>这一天没有待处理的记录。</Text>}
    </Panel> : null}
    {pending.length ? <Text style={note}>正在识别和需要确认的，不算进今日估算</Text> : null}
    {/* 每次打开都从当前选中的日期开始（key 变化即重新开始）；关掉不换日期 */}
    <DatePickerSheet key={picker ? `open-${date}` : 'closed'} visible={picker} selected={date} today={today} recordDates={hasRecord} onClose={() => setPicker(false)}
      onPick={(d) => { setPicker(false); onSelectDate(d); }} />
  </PageScaffold>;
}

/** R2 选日期：关闭 / 返回键回 R1，不换日期；以后的日期不能点。 */
function DatePickerSheet({ visible, selected, today, recordDates, onClose, onPick }: {
  visible: boolean; selected: string; today: string; recordDates: Set<string>; onClose: () => void; onPick: (date: string) => void;
}) {
  const { colors } = useMoonlight();
  const [month, setMonth] = useState(() => { const p = parseIsoDate(selected); return { y: p.y, m: p.m }; });
  const [choice, setChoice] = useState(selected);
  const t = parseIsoDate(today);
  const canNext = month.y < t.y || (month.y === t.y && month.m < t.m);
  const shift = (n: number) => setMonth(({ y, m }) => { const k = y * 12 + (m - 1) + n; return { y: Math.floor(k / 12), m: (k % 12) + 1 }; });
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22 };
  return <Sheet visible={visible} title="选择日期" onClose={onClose}>
    <View style={s.monthBar}>
      <GlassIconButton icon="back" label="上个月" onPress={() => shift(-1)} />
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 16, flex: 1, textAlign: 'center' }}>{month.y}年{month.m}月</Text>
      <GlassIconButton icon="chevron" label="下个月" disabled={!canNext} onPress={() => shift(1)} />
    </View>
    <View style={s.grid}>
      {['一', '二', '三', '四', '五', '六', '日'].map((w) => <Text key={w} style={[note, s.cell, { textAlign: 'center' }]}>{w}</Text>)}
      {monthGrid(month.y, month.m).map((d, i) => d === null ? <View key={`b${i}`} style={s.cell} /> : <Pressable key={d} disabled={d > today}
        onPress={() => setChoice(d)} accessibilityRole="button" accessibilityState={{ selected: d === choice, disabled: d > today }}
        accessibilityLabel={`${formatDayLabel(d)}${d === today ? '，今天' : ''}${recordDates.has(d) ? '，有记录' : ''}`} style={[s.cell, { opacity: d > today ? 0.35 : 1 }]}>
        <View style={[s.dayCircle, d === choice ? { borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.tint } : d === today ? { borderWidth: 1, borderColor: colors.outline } : null]}>
          <Text style={{ color: colors.ink, fontSize: 15 }}>{parseIsoDate(d).d}</Text>
        </View>
        <View style={[s.dot, { backgroundColor: recordDates.has(d) ? colors.outline : 'transparent' }]} />
      </Pressable>)}
    </View>
    <Text style={note}>有圆点的日子有记录（按统计日）。</Text>
    <PillButton label="回到今天" onPress={() => onPick(today)} />
    <PillButton variant="primary" label={`查看 ${formatMonthDay(choice)}`} onPress={() => onPick(choice)} />
  </Sheet>;
}

const s = StyleSheet.create({
  week: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: 4, minWidth: 44, minHeight: 48 },
  dayCircle: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { minHeight: 36, minWidth: 48, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center' },
  pill: { minHeight: 40, borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dayHeader: { paddingVertical: 12, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  thumb: { width: 56, height: 56, borderRadius: 14 }, noThumb: { borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  monthBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, alignItems: 'center', minHeight: 52, justifyContent: 'center' },
});
