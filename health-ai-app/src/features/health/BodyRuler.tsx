import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Line, Text as SvgText } from 'react-native-svg';
import { parseHeightInput, parseWeightInput } from '../../domain/health/profileDetails.ts';
import { parseHealthNumber } from '../../domain/health/nutritionPlan.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { colors } from '../../ui/oura/index.tsx';
import { ui } from './OnboardingUI.tsx';
import { clampRulerValue, formatBodyMeasurement, RULER_SPACING, rulerOffsetToValue, rulerValueToOffset } from './rulerMath.ts';

/** Height uses whole cm; weight uses 0.5 kg steps. */
export function BodyRuler({ label, unit, min, max, value, onChange, step = 0.5, disabled = false }: {
  label: string; unit: string; min: number; max: number; value: string; onChange: (text: string) => void; step?: 1 | 0.5; disabled?: boolean;
}) {
  const { colors: theme, numberFontLoaded } = useMoonlight();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [editing, setEditing] = useState(false);
  const edited = useRef(false);
  const [measurementDraft, setMeasurementDraft] = useState('');
  const displayValue = editing ? measurementDraft : formatBodyMeasurement(value, step === 1 ? 0 : 1);
  const group = 5;
  const subdivisions = group / step;
  const groupWidth = subdivisions * RULER_SPACING;
  const [width, setWidth] = useState(280);
  const parsed = parseHealthNumber(value);
  const current = parsed !== null && Number.isFinite(parsed) ? clampRulerValue(Math.round(parsed / step) * step, min, max) : min === 100 ? 170 : 70;
  const interacting = useRef(false);
  const [windowStart, setWindowStart] = useState(0);
  const emitted = useRef<string | null>(null);
  const ready = useRef(false);
  const previousWidth = useRef(width);
  useEffect(() => {
    if (emitted.current === value && previousWidth.current === width) { emitted.current = null; return; }
    previousWidth.current = width;
    ready.current = false;
    const offset = rulerValueToOffset(current, min, max, step);
    interacting.current = false;
    setWindowStart(Math.max(0, Math.floor(offset / groupWidth) - 2));
    const timer = setTimeout(() => { scroll.current?.scrollTo({ x: offset, animated: false }); ready.current = true; }, 80);
    return () => clearTimeout(timer);
  }, [current, min, max, width, value, step, groupWidth]);
  const change = (next: number) => { const text = String(next); emitted.current = text; onChange(text); };
  // Each minor tick is exactly one step; height labels appear every 5 cm.
  const count = (max - min) / group;
  const visibleCount = Math.min(count - windowStart, Math.ceil(width / groupWidth) + 5);
  const gesture = () => { interacting.current = true; };
  const webWheel = Platform.OS === 'web' ? { onWheel: gesture } : {};
  return <View style={ui.card}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>{label}</Text>
      <Text style={{ color: colors.muted, fontSize: 13 }}>{min}–{max} {unit}</Text>
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8 }}>
      <TextInput editable={!disabled} accessibilityLabel={`${label}（${unit}）`} keyboardType="decimal-pad" maxLength={12}
        value={displayValue} onFocus={() => { edited.current = false; setMeasurementDraft(formatBodyMeasurement(value, step === 1 ? 0 : 1)); setEditing(true); }} onBlur={() => {
          setEditing(false);
          if (edited.current) {
            const rounded = step === 1 ? parseHeightInput(measurementDraft) : parseWeightInput(measurementDraft);
            if (rounded !== null && Number.isFinite(rounded)) onChange(String(rounded));
          }
        }} onChangeText={text => { edited.current = true; setMeasurementDraft(text); emitted.current = null; onChange(text); }} placeholder="—" placeholderTextColor={theme.muted}
        style={{ width: Math.max(100, displayValue.length * 25), maxWidth: '80%', padding: 4, textAlign: 'center', color: colors.text, fontSize: 40, lineHeight: 54, fontWeight: '800', fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined, fontVariant: ['tabular-nums'] }} />
      <Text style={{ color: colors.muted, fontSize: 18, fontWeight: '600' }}>{unit}</Text>
    </View>
    <View {...webWheel} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView ref={scroll} horizontal scrollEnabled={!disabled} showsHorizontalScrollIndicator={false} snapToInterval={RULER_SPACING}
        decelerationRate="fast" scrollEventThrottle={32} onTouchStart={gesture} onScrollBeginDrag={gesture} onPointerDown={gesture} contentContainerStyle={{ paddingHorizontal: width / 2 }}
        accessibilityRole="adjustable" accessibilityLabel={`${label}刻度尺`} accessibilityHint="滑动调整，也可在上方输入数字；留空可稍后补充。"
        accessibilityState={{ disabled }} accessibilityValue={{ min, max, now: parsed !== null && Number.isFinite(parsed) ? current : undefined, text: value ? `${formatBodyMeasurement(value, step === 1 ? 0 : 1)} ${unit}` : '尚未填写' }}
        accessibilityActions={[{ name: 'increment', label: `增加${step}` }, { name: 'decrement', label: `减少${step}` }]}
        onAccessibilityAction={event => { if (!disabled) onChange(String(rulerOffsetToValue(rulerValueToOffset(current, min, max, step) + (event.nativeEvent.actionName === 'increment' ? RULER_SPACING : -RULER_SPACING), min, max, step))); }}
        onScroll={event => {
          const offset = event.nativeEvent.contentOffset.x;
          setWindowStart(Math.max(0, Math.min(count, Math.floor(offset / groupWidth) - 2)));
          if (!ready.current || !interacting.current) return;
          change(rulerOffsetToValue(offset, min, max, step));
        }}>
        <View style={{width:count * groupWidth + 1,height:62}}>
        <Svg width={(visibleCount + 1) * groupWidth} height={62} style={{position:'absolute',left:windowStart*groupWidth}} accessible={false}>
          {Array.from({ length: visibleCount * subdivisions + 1 }, (_, i) => <Line key={i} x1={i * RULER_SPACING} x2={i * RULER_SPACING} y1={i % subdivisions === 0 ? 6 : i % 5 === 0 ? 14 : 21} y2={30} stroke={i % subdivisions === 0 ? '#9DADBF' : '#CEDAE7'} strokeWidth={i % subdivisions === 0 ? 1.5 : 1} />)}
          {Array.from({ length: visibleCount + 1 }, (_, i) => <SvgText key={i} x={i * groupWidth} y={54} textAnchor="middle" fill="#697588" fontFamily="Nunito_600SemiBold" fontWeight="600" fontSize={13}>{step === 1 ? min + (windowStart + i) * group : (min + (windowStart + i) * group).toFixed(1)}</SvgText>)}
        </Svg>
        </View>
      </ScrollView>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}><View style={{ width: 3, height: 36, borderRadius: 2, backgroundColor: colors.blue }} /></View>
    </View>
    <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>滑动刻度尺，或点数字直接输入 · 可稍后补充</Text>
  </View>;
}
