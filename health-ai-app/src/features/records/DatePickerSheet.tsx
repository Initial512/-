import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDayLabel, formatMonthDay, monthGrid, parseIsoDate } from '../../domain/time/display.ts';
import { MealDateEditError } from '../../domain/time/mealDateEdit.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { colors as qingshi } from '../../ui/qingshi/index.tsx';
import { BACKFILL_TIMES, clampBackfillDate, type BackfillSlot } from './albumBackfill.ts';

/**
 * 无记录的过去日期（查看模式，仍可点）用次文字色，白底上约 4.7:1；
 * 不可选 / 未来日期用不可用灰，不再叠透明度（叠了之后几乎看不见）。
 */
const DAY_EMPTY = qingshi.muted;
const DAY_FUTURE = qingshi.disabled;

/**
 * R2 选日期：关闭 / 返回键回 R1，不换日期；以后的日期不能点。
 * 查看模式（不传 backfill / minDate）：有记录黑色，无记录的过去日期灰色可点，未来日期更淡且不可点。
 * 选择模式（补记 / 修改日期）：只区分能选（黑）和不能选（灰），不按有无记录上色。
 */
export function DatePickerSheet({ visible, selected, today, recordDates, onClose, onPick, backfill, minDate, confirmPrefix = '查看', resetOnOpen = false }: {
  visible: boolean; selected: string; today: string; recordDates: Set<string>; onClose: () => void; onPick: (date: string) => void;
  minDate?: string;
  /** 非补记模式下主按钮的前缀，如修改日期用「确认修改」；默认「查看」。 */
  confirmPrefix?: string;
  /** 常驻挂载的入口在每次重新打开时按最新 selected 重置；关闭动画期间保持原画面。 */
  resetOnOpen?: boolean;
  backfill?: { minDate: string; onConfirm: (date: string, slot: BackfillSlot) => void };
}) {
  const { colors } = useMoonlight();
  const text = useTextStyles();
  const firstDate = backfill?.minDate ?? minDate;
  const initialDate = firstDate ? clampBackfillDate(selected, firstDate, today) : selected;
  const [month, setMonth] = useState(() => { const p = parseIsoDate(initialDate); return { y: p.y, m: p.m }; });
  const [choice, setChoice] = useState(initialDate);
  const [slot, setSlot] = useState<BackfillSlot>('午餐');
  const [backfillError, setBackfillError] = useState<string | null>(null);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible && resetOnOpen) {
      const p = parseIsoDate(initialDate);
      setMonth({ y: p.y, m: p.m });
      setChoice(initialDate);
      setSlot('午餐');
      setBackfillError(null);
    }
  }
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
  const choose = (date: string) => { setChoice(date); setBackfillError(null); };
  const confirm = () => {
    if (!backfill) { onPick(choice); return; }
    try {
      backfill.onConfirm(clampBackfillDate(choice, backfill.minDate, today), slot);
      setBackfillError(null);
    } catch (error) {
      if (!(error instanceof MealDateEditError) || error.code !== 'future_time') throw error;
      setBackfillError(error.message);
    }
  };
  const days = monthGrid(month.y, month.m);
  // Explicit seven-cell rows avoid Android percentage rounding wrapping Sunday.
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, column) => days[week * 7 + column] ?? null));
  return <Sheet visible={visible} title={backfill ? '补记日期与餐次' : '选择日期'} onClose={onClose}>
    {/* 月份靠左写成小标题，翻月箭头并排放右侧、不描边：和标题栏的关闭钮分开层级，三个圆钮不再挤在一起。 */}
    <View style={s.monthBar}>
      <Text accessibilityRole="header" style={[s.month, { color: colors.ink }]}>{month.y}年{month.m}月</Text>
      <MonthArrow icon="chevronBack" label="上个月" disabled={!canPrevious} onPress={() => shift(-1)} />
      <MonthArrow icon="chevron" label="下个月" disabled={!canNext} onPress={() => shift(1)} />
    </View>
    <View testID="date-picker-calendar">
      <View testID="date-picker-weekdays" style={s.calendarRow}>
        {['一', '二', '三', '四', '五', '六', '日'].map((w) => <View key={w} style={[s.cell, s.headCell]}><Text style={s.weekday}>{w}</Text></View>)}
      </View>
      {weeks.map((week, row) => <View key={row} testID={`date-picker-week-${row}`} style={s.calendarRow}>
      {week.map((d, i) => d === null ? <View key={`b${i}`} style={s.cell} /> : <Pressable key={d} disabled={disabledDate(d)}
        onPress={() => choose(d)} accessibilityRole="button" accessibilityState={{ selected: d === choice, disabled: disabledDate(d) }}
        accessibilityLabel={`${formatDayLabel(d)}${d === today ? '，今天' : ''}${recordDates.has(d) ? '，有记录' : ''}`} style={s.cell}>
        <View testID={`date-picker-circle-${d}`} style={[s.dayCircle, d === choice ? { backgroundColor: colors.ink, borderRadius: 20 } : d === today ? { borderWidth: 1.5, borderColor: qingshi.blue, borderRadius: 20 } : null]}>
          <Text testID={`date-picker-day-${d}`} style={{ color: dayColor(d), fontSize: 16, fontWeight: d === choice ? '700' : '600', fontVariant: ['tabular-nums'] }}>{parseIsoDate(d).d}</Text>
        </View>
        <View testID={`date-picker-dot-${d}`} style={[s.dot, { backgroundColor: recordDates.has(d) ? qingshi.blue : 'transparent' }]} />
      </Pressable>)}
      </View>)}
    </View>
    {backfill ? <View style={{ gap: 10 }}>
      <Text style={s.label}>餐次</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(Object.keys(BACKFILL_TIMES) as BackfillSlot[]).map((period) => <Pressable key={period} accessibilityRole="button" accessibilityLabel={period}
          accessibilityState={{ selected: period === slot }} onPress={() => { setSlot(period); setBackfillError(null); }}
          style={[s.chip, period === slot ? { backgroundColor: colors.ink, borderColor: colors.ink } : { backgroundColor: colors.surface, borderColor: qingshi.control }]}>
          <Text style={{ color: period === slot ? '#FFFFFF' : colors.ink, fontSize: 15, fontWeight: '600' }}>{period}</Text>
        </Pressable>)}
      </View>
    </View> : null}
    {backfill && backfillError ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[text.body, { color: colors.error }]}>{backfillError}</Text> : null}
    <View testID="date-picker-actions" style={{flexDirection: 'row', gap: 12}}>
      <PillButton style={s.calendarSecondary} numberOfLines={1} label="回到今天" onPress={() => {choose(today); setMonth({y:t.y,m:t.m});}} />
      <PillButton style={s.calendarPrimary} numberOfLines={1} variant="primary" label={backfill ? `确认补记 ${formatMonthDay(choice)}` : `${confirmPrefix} ${formatMonthDay(choice)}`} onPress={confirm} />
    </View>
  </Sheet>;
}

/** 翻月箭头：44 触控、无描边，按下才有浅底；不可用时变灰并报「不可用」。 */
function MonthArrow({ icon, label, disabled, onPress }: { icon: 'chevron' | 'chevronBack'; label: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useMoonlight();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.arrow, pressed && { backgroundColor: colors.pressed }]}>
    <Icon name={icon} color={disabled ? qingshi.disabled : colors.ink} size={22} />
  </Pressable>;
}

const s = StyleSheet.create({
  month: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  label: { color: qingshi.muted, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  dayCircle: { width: 40, height: 40, aspectRatio: 1, borderRadius: 20, overflow: 'hidden', flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  // 记录点贴单元格底边：40 圆在 52 高单元格里底边在 46，点占 48–52，与圆留 2 的缝，实心选中圆下也不粘连。
  dot: { width: 4, height: 4, borderRadius: 2, position: 'absolute', bottom: 0 },
  chip: { minHeight: 44, minWidth: 64, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  monthBar: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -4 },
  calendarRow: { flexDirection: 'row' },
  cell: { flex: 1, minWidth: 0, alignItems: 'center', minHeight: 52, justifyContent: 'center' },
  // 星期表头比日期行矮、字更小，层级与日期数字分开。
  headCell: { minHeight: 32 }, weekday: { color: qingshi.muted, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  // 底部两按钮同高同圆角；次 : 主 = 1 : 1.5，主按钮放得下完整日期。
  calendarSecondary: { flex: 1, minWidth: 0, height: 52, minHeight: 52, paddingHorizontal: 10 },
  calendarPrimary: { flex: 1.5, minWidth: 0, height: 52, minHeight: 52, paddingHorizontal: 10 },
});
