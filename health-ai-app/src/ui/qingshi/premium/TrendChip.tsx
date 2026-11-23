import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../index.tsx';

export type TrendTone = 'good' | 'warn' | 'flat';

const tones: Record<TrendTone, { bg: string; fg: string }> = {
  good: { bg: '#E7F7F0', fg: '#1F8F63' },
  warn: { bg: '#FDF2E4', fg: '#9A6417' },
  flat: { bg: '#EFF3F8', fg: '#697588' },
};

/**
 * 趋势胶囊。颜色只按 tone 取，不按数值正负——增重计划里「变重」是好事，
 * 判定必须由调用方给出（见 weightSeriesStats 的 delta 与目标方向）。
 */
export function TrendChip({ delta, unit = 'kg', decimals = 1, note, tone = 'flat', accessibilityLabel }: {
  delta: number | null;
  unit?: string;
  decimals?: number;
  note?: string;
  tone?: TrendTone;
  accessibilityLabel?: string;
}) {
  const palette = tones[tone];
  const value = delta === null || !Number.isFinite(delta) ? null : delta;
  const flat = value === null || Math.abs(value) < 0.05;
  const up = !flat && (value as number) > 0;
  const text = value === null ? '暂无对比' : `${Math.abs(value).toFixed(decimals)} ${unit}`;
  return <View accessible accessibilityLabel={accessibilityLabel ?? `${flat ? '持平' : up ? '上升' : '下降'} ${text}${note ? `，${note}` : ''}`}
    style={[s.chip, { backgroundColor: value === null ? tones.flat.bg : palette.bg }]}>
    <Svg width={11} height={11} viewBox="0 0 12 12" fill="none" accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
      {flat
        ? <Path d="M2 6h8" stroke={value === null ? tones.flat.fg : palette.fg} strokeWidth={1.8} strokeLinecap="round" />
        : up
          ? <Path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" stroke={palette.fg} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
          : <Path d="M6 2v8M2.5 6.5 6 10l3.5-3.5" stroke={palette.fg} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />}
    </Svg>
    <Text style={[s.value, { color: value === null ? tones.flat.fg : palette.fg }]}>{text}</Text>
    {note ? <Text style={[s.note, { color: value === null ? tones.flat.fg : palette.fg }]}>{note}</Text> : null}
  </View>;
}

const s = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 999 },
  value: { fontSize: 12.5, lineHeight: 17, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.1, color: colors.text },
  note: { fontSize: 11.5, lineHeight: 16, fontWeight: '500', opacity: 0.82 },
});
