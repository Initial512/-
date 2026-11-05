import { Fragment, useEffect, useId, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useMoonlight } from '../../moonlight/theme.tsx';
import { colors, radius } from '../index.tsx';
import { NumberText } from '../Texture.tsx';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING_GAP = 10;

export type RingDatum = {
  key: string;
  /** 图例文案，例如「碳水」。 */
  label: string;
  /** null 表示尚无可靠营养快照：轨道留空并画虚线，不能当成 0。 */
  value: number | null;
  /** null 表示没有目标，无法计算比例。 */
  target: number | null;
  color: string;
  unit?: string;
};

function ratioOf(value: number | null, target: number | null): number | null {
  if (value === null || target === null || !Number.isFinite(value) || !Number.isFinite(target) || target <= 0) return null;
  return Math.max(0, Math.min(1, value / target));
}

/**
 * 三条同心弧表示三大宏量，中心留一个大字。轨道用 #F0F5FA，
 * 未估算时整组环退化为虚线空环——和首页「待估算」规则一致。
 */
export function MacroRings({ data, centerValue, centerLabel, size = 188, strokeWidth = 12, unknown }: {
  data: readonly RingDatum[];
  centerValue: number | null;
  centerLabel: string;
  size?: number;
  strokeWidth?: number;
  /** 显式未知态：即使个别环有值，中心也不显示热量。 */
  unknown?: boolean;
}) {
  const { reduceMotion } = useMoonlight();
  const gid = `rings${useId().replace(/\W/g, '')}`;
  const [progress] = useState(() => new Animated.Value(0));
  const ratios = data.map(item => ratioOf(item.value, item.target));
  const anyKnown = ratios.some(ratio => ratio !== null);
  const blank = !!unknown || !anyKnown;

  useEffect(() => {
    if (!reduceMotion) progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: 1, duration: reduceMotion ? 0 : 760, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [progress, reduceMotion]);

  const center = size / 2;
  return <View style={s.card}>
    <View style={{ width: size, height: size, alignSelf: 'center' }}>
      <Svg width={size} height={size}>
        <Defs>
          {data.map(item => <LinearGradient key={item.key} id={`${gid}${item.key}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={item.color} stopOpacity="0.7" />
            <Stop offset="1" stopColor={item.color} />
          </LinearGradient>)}
        </Defs>
        {data.map((item, index) => {
          const r = center - strokeWidth / 2 - 2 - index * (strokeWidth + RING_GAP);
          if (r <= 0) return null;
          const circumference = 2 * Math.PI * r;
          const ratio = ratios[index] ?? null;
          return <Fragment key={item.key}>
            <Circle cx={center} cy={center} r={r} fill="none" stroke="#F0F5FA" strokeWidth={strokeWidth}
              strokeDasharray={blank ? `${strokeWidth * 0.28} ${strokeWidth * 0.62}` : undefined} strokeLinecap={blank ? 'round' : 'butt'} />
            {ratio !== null && ratio > 0 ? <AnimatedCircle cx={center} cy={center} r={r} fill="none"
              stroke={`url(#${gid}${item.key})`} strokeWidth={strokeWidth} strokeLinecap="round"
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [circumference, circumference * (1 - ratio)] })}
              rotation={-90} origin={`${center}, ${center}`} /> : null}
          </Fragment>;
        })}
      </Svg>
      <View pointerEvents="none" style={s.center}>
        {blank ? <>
          <Text style={s.unknown}>待估算</Text>
          <Text style={s.unknownHint}>识别完成后显示</Text>
        </> : <>
          <NumberText value={centerValue} style={s.big} />
          <Text style={s.small}>{centerLabel}</Text>
        </>}
      </View>
    </View>
    <View style={s.legend}>
      {data.map(item => {
        const ratio = ratioOf(item.value, item.target);
        return <View key={item.key} style={s.legendCell}>
          <View style={s.legendTop}>
            <View style={[s.dot, { backgroundColor: ratio === null ? '#D5DEE9' : item.color }]} />
            <Text style={[s.legendLabel, ratio === null && s.dim]} numberOfLines={1}>{item.label}</Text>
          </View>
          <Text style={[s.legendValue, ratio === null && s.dim]}>
            {item.value === null ? '—' : Math.round(item.value)}
            <Text style={s.legendUnit}>{item.target === null ? '' : ` / ${Math.round(item.target)} ${item.unit ?? 'g'}`}</Text>
          </Text>
          <View style={s.track}><View style={{ height: 3, borderRadius: 2, backgroundColor: item.color, width: `${100 * (ratio ?? 0)}%` }} /></View>
        </View>;
      })}
    </View>
  </View>;
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: 'rgba(23,36,59,0.05)', borderWidth: 1, borderRadius: radius.card, padding: 20 },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  big: { fontSize: 23, lineHeight: 27, color: colors.text },
  small: { fontSize: 10, lineHeight: 14, color: colors.muted, fontWeight: '600', marginTop: 4 },
  unknown: { fontSize: 14, lineHeight: 20, color: colors.muted, fontWeight: '700' },
  unknownHint: { fontSize: 9.5, lineHeight: 14, color: colors.muted, marginTop: 3 },
  legend: { flexDirection: 'row', gap: 14, marginTop: 20 },
  legendCell: { flex: 1, minWidth: 0 },
  legendTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  legendLabel: { fontSize: 12, lineHeight: 16, color: colors.muted, fontWeight: '600', flexShrink: 1 },
  legendValue: { fontSize: 15, lineHeight: 20, color: colors.text, fontWeight: '800', marginTop: 4, fontVariant: ['tabular-nums'] },
  legendUnit: { fontSize: 10, lineHeight: 14, color: colors.muted, fontWeight: '600' },
  dim: { color: colors.muted },
  track: { height: 3, borderRadius: 2, backgroundColor: '#F0F5FA', marginTop: 6, overflow: 'hidden' },
});
