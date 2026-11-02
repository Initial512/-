import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Line, Text as SvgText } from 'react-native-svg';
import { parseHealthNumber } from '../../domain/health/nutritionPlan.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { colors } from '../../ui/oura/index.tsx';
import { ui } from './OnboardingUI.tsx';
import { clampRulerValue, RULER_SPACING, rulerOffsetToValue, rulerValueToOffset } from './rulerMath.ts';

/** The original decimal input stays available: arbitrary accepted precision and missing/invalid drafts survive. */
export function BodyRuler({ label, unit, min, max, value, onChange, disabled = false }: {
  label: string; unit: string; min: number; max: number; value: string; onChange: (text: string) => void; disabled?: boolean;
}) {
  const { colors: theme, numberFontLoaded } = useMoonlight();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = useState(280);
  const parsed = parseHealthNumber(value);
  const current = parsed !== null && Number.isFinite(parsed) ? clampRulerValue(parsed, min, max) : min === 100 ? 170 : 70;
  const interacting = useRef(false);
  const [windowStart, setWindowStart] = useState(0);
  const emitted = useRef<string | null>(null);
  const ready = useRef(false);
  const previousWidth = useRef(width);
  useEffect(() => {
    if (emitted.current === value && previousWidth.current === width) { emitted.current = null; return; }
    previousWidth.current = width;
    ready.current = false;
    const offset = rulerValueToOffset(current, min, max);
    interacting.current = false;
    setWindowStart(Math.max(0, Math.floor(offset / 120) - 2));
    const timer = setTimeout(() => { scroll.current?.scrollTo({ x: offset, animated: false }); ready.current = true; }, 80);
    return () => clearTimeout(timer);
  }, [current, min, max, width, value]);
  const change = (next: number) => { const text = String(next); emitted.current = text; onChange(text); };
  // A whole-unit tick has ten decimal subdivisions; labels never imply a rounded saved value.
  const count = max - min;
  const visibleCount = Math.min(count - windowStart, Math.ceil(width / 120) + 5);
  const gesture = () => { interacting.current = true; };
  const webWheel = Platform.OS === 'web' ? { onWheel: gesture } : {};
  return <View style={ui.card}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>{label}</Text>
      <Text style={{ color: colors.muted, fontSize: 13 }}>{min}–{max} {unit}</Text>
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8 }}>
      <TextInput editable={!disabled} accessibilityLabel={`${label}（${unit}）`} keyboardType="decimal-pad" maxLength={12}
        value={value} onChangeText={text => { emitted.current = null; onChange(text); }} placeholder="—" placeholderTextColor={theme.muted}
        style={{ width: Math.max(100, value.length * 25), maxWidth: '80%', padding: 4, textAlign: 'center', color: colors.text, fontSize: 40, lineHeight: 54, fontWeight: '800', fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined, fontVariant: ['tabular-nums'] }} />
      <Text style={{ color: colors.muted, fontSize: 18, fontWeight: '600' }}>{unit}</Text>
    </View>
    <View {...webWheel} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView ref={scroll} horizontal scrollEnabled={!disabled} showsHorizontalScrollIndicator={false} snapToInterval={RULER_SPACING}
        decelerationRate="fast" scrollEventThrottle={32} onTouchStart={gesture} onScrollBeginDrag={gesture} onPointerDown={gesture} contentContainerStyle={{ paddingHorizontal: width / 2 }}
        accessibilityRole="adjustable" accessibilityLabel={`${label}刻度尺`} accessibilityHint="滑动调整，也可在上方输入数字；留空可稍后补充。"
        accessibilityState={{ disabled }} accessibilityValue={{ min, max, now: parsed !== null && Number.isFinite(parsed) ? current : undefined, text: value ? `${value} ${unit}` : '尚未填写' }}
        accessibilityActions={[{ name: 'increment', label: '增加0.1' }, { name: 'decrement', label: '减少0.1' }]}
        onAccessibilityAction={event => { if (!disabled) onChange(String(rulerOffsetToValue(rulerValueToOffset(current, min, max) + (event.nativeEvent.actionName === 'increment' ? RULER_SPACING : -RULER_SPACING), min, max))); }}
        onScroll={event => {
          const offset = event.nativeEvent.contentOffset.x;
          setWindowStart(Math.max(0, Math.min(count, Math.floor(offset / 120) - 2)));
          if (!ready.current || !interacting.current) return;
          change(rulerOffsetToValue(offset, min, max));
        }}>
        <View style={{width:count * 120 + 1,height:62}}>
        <Svg width={(visibleCount + 1) * 120} height={62} style={{position:'absolute',left:windowStart*120}} accessible={false}>
          {Array.from({ length: visibleCount * 10 + 1 }, (_, i) => <Line key={i} x1={i * RULER_SPACING} x2={i * RULER_SPACING} y1={i % 10 === 0 ? 6 : i % 5 === 0 ? 14 : 21} y2={30} stroke={i % 10 === 0 ? '#9DADBF' : '#CEDAE7'} strokeWidth={i % 10 === 0 ? 1.5 : 1} />)}
          {Array.from({ length: visibleCount + 1 }, (_, i) => <SvgText key={i} x={i * 120} y={54} textAnchor="middle" fill={colors.muted} fontSize={13}>{min + windowStart + i}</SvgText>)}
        </Svg>
        </View>
      </ScrollView>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}><View style={{ width: 3, height: 36, borderRadius: 2, backgroundColor: colors.blue }} /></View>
    </View>
    <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>滑动刻度尺，或点数字直接输入 · 可稍后补充</Text>
  </View>;
}
