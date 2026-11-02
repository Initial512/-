import { useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { formatDayLabel, formatMonthDay, monthGrid, parseIsoDate } from '../../domain/time/display.ts';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { EmptyState, PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';
import { MealPhotoPlaceholder } from '../../ui/oura/MealPhotoPlaceholder.tsx';
import { DietSummary } from './DietSummary.tsx';
import { insightTitle } from '../ai/insightPresentation.ts';
import { colors as orea, Card } from '../../ui/oura/index.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { buildRecordRows, pendingRows, mealPeriod } from './recordsModel.ts';

/** R1 饮食记录整页 + R2 选日期（W1-06）。按统计日列出；以后的日期不能点；相册补记在这里。 */
export function RecordsScreen({ date, today, data, loading, error, recordDates, hasKey, keyPaused, toUri, onSelectDate, onOpenMeal, onLibrary, onBack, onReload, onAiKey }: {
  date: string; today: string; data: DashboardData | null; loading: boolean; error: boolean; recordDates: string[]; hasKey: boolean | null; keyPaused: boolean;
  toUri: (path: string) => string; onSelectDate: (date: string) => void; onOpenMeal: (id: string) => void; onLibrary: () => void; onBack: () => void; onReload: () => void; onAiKey?: () => void;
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
  return <PageScaffold title="饮食" rootTitle hideBack onBack={onBack}
    right={<SurfaceIconButton icon="calendar" label="选择日期" opensOverlay onPress={() => setPicker(true)} />}>
    <Text style={[body, { textAlign: 'center', fontWeight: '600' }]}>{date ? formatDayLabel(date) : '正在读取统计日'}</Text>
    {!loading && !error && data ? <DietSummary data={data} hour={date === today ? new Date().getHours() : null} /> : null}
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
    {!loading && !error && rows.length ? <View style={{ gap: 12 }}>
      {(['早餐', '午餐', '晚餐', '加餐'] as const).map(period => {
        const group = shown.filter(r => mealPeriod(r.time) === period);
        if (!group.length) return null;
        const meals = group.map(r => data?.meals.find(m => m.id === r.id));
        const complete = meals.every(m => !!m?.nutrition);
        const kcal = meals.reduce((sum, m) => sum + (m?.nutrition?.kcal ?? 0), 0);
        return <Card key={period} style={{ padding: 20 }}>
          <View style={s.dayHeader}><Text style={[body, { fontWeight: '700' }]}>{period}</Text><Text style={[note, { color: orea.calorie }]}>{complete ? `${Math.round(kcal)} kcal` : '待完善'}</Text></View>
          {group.map((r,i) => <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={`${r.time}，${r.status.line}，查看餐食详情`} onPress={() => onOpenMeal(r.id)}
            style={({ pressed }) => [s.row, { borderColor: colors.rule, borderBottomWidth: i === group.length - 1 ? 0 : StyleSheet.hairlineWidth, opacity: pressed ? 0.65 : 1 }]}>
            {r.photoPath ? <MealImage uri={toUri(r.photoPath)} /> : <MealPhotoPlaceholder />}
            <View style={{ flex: 1 }}><Text numberOfLines={2} style={[body, { fontSize: 15, fontWeight: '600' }]}>{insightTitle(r.status, r.names, data?.meals.find(m => m.id === r.id)?.recognition?.quality ?? 'none')}</Text>
              <Text style={[note, { fontSize: 12 }]}>{r.time}{r.timeSource.warn ? ` · ${r.timeSource.label}` : ''}{!r.status.counted ? ` · ${r.status.line}` : ''}</Text>
            </View>
            <Text style={[body, { fontSize: 14, fontWeight: '700' }]}>{meals[i]?.nutrition ? `${Math.round(meals[i]!.nutrition!.kcal)} kcal` : '待估算'}</Text>
          </Pressable>)}
        </Card>;
      })}
      {!shown.length ? <Text style={note}>这一天没有待处理的记录。</Text> : null}
    </View> : null}
    {onAiKey ? <PillButton label="AI 与 Key 设置" onPress={onAiKey} /> : null}
    {pending.length ? <Text style={note}>正在识别和需要确认的，不算进今日估算</Text> : null}
    {/* 每次打开都从当前选中的日期开始（key 变化即重新开始）；关掉不换日期 */}
    {date && today ? <DatePickerSheet key={picker ? `open-${date}` : 'closed'} visible={picker} selected={date} today={today} recordDates={hasRecord} onClose={() => setPicker(false)}
      onPick={(d) => { setPicker(false); onSelectDate(d); }} /> : null}
  </PageScaffold>;
}

function MealImage({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <MealPhotoPlaceholder /> : <Image source={{ uri }} style={s.thumb} onError={() => setFailed(true)} accessibilityLabel="餐食缩略图" />;
}

/** R2 选日期：关闭 / 返回键回 R1，不换日期；以后的日期不能点。 */
export function DatePickerSheet({ visible, selected, today, recordDates, onClose, onPick }: {
  visible: boolean; selected: string; today: string; recordDates: Set<string>; onClose: () => void; onPick: (date: string) => void;
}) {
  const { colors, numberFontLoaded } = useMoonlight();
  const [month, setMonth] = useState(() => { const p = parseIsoDate(selected); return { y: p.y, m: p.m }; });
  const [choice, setChoice] = useState(selected);
  const t = parseIsoDate(today);
  const canNext = month.y < t.y || (month.y === t.y && month.m < t.m);
  const shift = (n: number) => setMonth(({ y, m }) => { const k = y * 12 + (m - 1) + n; return { y: Math.floor(k / 12), m: (k % 12) + 1 }; });
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22 };
  return <Sheet visible={visible} title="选择日期" onClose={onClose}>
    <View style={s.monthBar}>
      <SurfaceIconButton compact icon="back" label="上个月" onPress={() => shift(-1)} />
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 18, fontWeight: '800', fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined, flex: 1, textAlign: 'center' }}>{month.y}年{month.m}月</Text>
      <SurfaceIconButton compact icon="chevron" label="下个月" disabled={!canNext} onPress={() => shift(1)} />
    </View>
    <View style={s.grid}>
      {['一', '二', '三', '四', '五', '六', '日'].map((w) => <Text key={w} style={[note, s.cell, { textAlign: 'center' }]}>{w}</Text>)}
      {monthGrid(month.y, month.m).map((d, i) => d === null ? <View key={`b${i}`} style={s.cell} /> : <Pressable key={d} disabled={d > today}
        onPress={() => setChoice(d)} accessibilityRole="button" accessibilityState={{ selected: d === choice, disabled: d > today }}
        accessibilityLabel={`${formatDayLabel(d)}${d === today ? '，今天' : ''}${recordDates.has(d) ? '，有记录' : ''}`} style={s.cell}>
        <View style={[s.dayCircle, d === choice ? { borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.ink } : d === today ? { borderWidth: 1.5, borderColor: orea.blue } : null]}>
          <Text style={{ color: d === choice ? '#FFFFFF' : d > today ? '#B5BFCD' : colors.ink, fontSize: 15, fontWeight: '600' }}>{parseIsoDate(d).d}</Text>
        </View>
        <View style={[s.dot, { backgroundColor: recordDates.has(d) ? orea.blue : 'transparent' }]} />
      </Pressable>)}
    </View>
    <View style={{flexDirection: 'row', gap: 12}}>
      <View style={{flex: 1}}><PillButton label="回到今天" onPress={() => {setChoice(today); setMonth({y:t.y,m:t.m});}} /></View>
      <View style={{flex: 1.35}}><PillButton variant="primary" label={`查看 ${formatMonthDay(choice)}`} onPress={() => onPick(choice)} /></View>
    </View>
  </Sheet>;
}

const s = StyleSheet.create({

  dayCircle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, position: 'absolute', bottom: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { minHeight: 36, minWidth: 48, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center' },
  pill: { minHeight: 40, borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dayHeader: { paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  thumb: { width: 56, height: 56, borderRadius: 14, boxShadow: '0px 2px 6px rgba(16,24,40,0.08)' },
  monthBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, alignItems: 'center', minHeight: 52, justifyContent: 'center' },
});
