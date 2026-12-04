import type { ComponentRef, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import type { Nutrients } from '../../domain/dashboard/dashboard.ts';
import type { IntakePortion } from '../../domain/meals/intakePortion.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { Card, colors as qingshi, quietCardShadow } from '../../ui/qingshi/index.tsx';
import { MealThumbnail } from '../../ui/qingshi/MealThumbnail.tsx';
import { NumberText } from '../../ui/qingshi/Texture.tsx';
import { MealPhotoIntake, type MealFood } from './MealFoodCard.tsx';

type Photo = { id: string; uri: string; thumbnailUri?: string; available: boolean };
export type PortionGroup = { key: string; label: string; showLabel: boolean; foods: readonly MealFood[]; onIntake?: (ratio: IntakePortion) => void };

const MACROS = [
  { key: 'protein', label: '蛋白质', color: qingshi.protein, factor: 4 },
  { key: 'fat', label: '脂肪', color: qingshi.fat, factor: 9 },
  { key: 'carbs', label: '碳水', color: qingshi.carbs, factor: 4 },
] as const;

function macroShares(energies: readonly number[]) {
  const total = energies.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return null;
  const exact = energies.map(e => (e / total) * 100);
  const floors = exact.map(Math.floor);
  const remainder = 100 - floors.reduce((sum, v) => sum + v, 0);
  const order = exact.map((v, i) => ({ i, frac: v - floors[i]! })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < remainder && k < order.length; k++) floors[order[k]!.i]! += 1;
  return floors;
}

/** Segmented macro energy bar + recessed 3-column macro tray shared by result and detail views. */
export function MacroEnergyStrip({ nutrition }: { nutrition: Nutrients }) {
  const { colors } = useMoonlight();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale > 1.3;
  const energies = MACROS.map(m => Math.max(0, nutrition[m.key] * m.factor));
  const totalEnergy = energies.reduce((sum, v) => sum + v, 0);
  const shares = macroShares(energies);

  return <View style={s.macroSection}>
    <View accessible={false} style={s.ratioBar}>
      {totalEnergy > 0 ? MACROS.map((macro, i) => energies[i]! > 0 ? (
        <View key={macro.key} style={[s.ratioSegment, { flex: energies[i], backgroundColor: macro.color }]} />
      ) : null) : <View style={s.ratioTrackEmpty} />}
    </View>
    <View style={[s.macroTray, stacked && s.macroTrayStacked]}>
      {MACROS.map((macro, i) => <View key={macro.key}
        style={[s.nutrient, i > 0 && (stacked ? s.nutrientDividerHorizontal : s.nutrientDivider)]}>
        <View style={s.nutrientLabel}>
          <View style={[s.nutrientDot, { backgroundColor: macro.color }]} />
          <Text numberOfLines={1} style={s.nutrientName}>{macro.label}</Text>
        </View>
        <NumberText value={nutrition[macro.key]} decimals={1} animate={false} style={[s.nutrientValue, { color: colors.ink }]}>
          <Text style={s.nutrientUnit}> g</Text>
        </NumberText>
        {shares ? <Text numberOfLines={1} style={s.nutrientShare}>供能 {shares[i]}%</Text> : null}
      </View>)}
    </View>
  </View>;
}

export function RecognitionResultPhotos({ photos, index, broken, onBroken, onSelect, onOpen }: {
  photos: Photo[]; index: number; broken: Record<string, boolean>;
  onBroken: (id: string) => void; onSelect: (index: number) => void; onOpen: (index: number) => void;
}) {
  const { colors } = useMoonlight();
  const { height } = useWindowDimensions();
  const photoHeight = Math.min(236, Math.max(198, Math.round(height * 0.275)));
  const photo = photos[index];
  const usable = !!photo?.available && !!photo.uri && !broken[photo.id];
  const note = { color: colors.muted, fontSize: 13, lineHeight: 19 };
  const hint = <View pointerEvents="none" style={s.photoHint}>
    <View style={s.photoHintPill}>
      <Icon name="photo" color="#FFFFFF" size={14} />
      <Text style={s.photoHintText}>查看大图</Text>
      <Icon name="chevron" color="rgba(255,255,255,0.82)" size={13} />
    </View>
  </View>;

  if (photos.length <= 1) return <Pressable accessibilityRole="button" accessibilityLabel={usable ? '查看完整餐食照片' : '照片不可用'}
    disabled={!usable} onPress={() => onOpen(index)} style={[s.photo, { backgroundColor: qingshi.surfaceRaised, height: photoHeight }]}>
    {usable ? <>
      <Image source={{ uri: photo.uri }} onError={() => onBroken(photo.id)} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityLabel="本机餐食照片" />
      {hint}
    </> : <><View style={s.photoPlaceholderIcon}><Icon name="photo" color={qingshi.blue} size={28} /></View><Text style={note}>照片不可用</Text></>}
  </Pressable>;

  return <>
    <PhotoPager photos={photos} index={index} onIndex={onSelect} broken={broken} onBroken={onBroken}
      onOpen={onOpen} photoHeight={photoHeight} hint={usable ? hint : null} />
    <View style={s.thumbStripWrap}>
      <View style={s.thumbHeader}>
        <Text style={s.thumbCount}>第 {index + 1}/{photos.length} 张</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.thumbStrip}>
        {photos.map((item, i) => {
          const available = item.available && !broken[item.id];
          const active = i === index;
          return <Pressable key={item.id} accessibilityRole={available ? 'button' : undefined}
            accessibilityLabel={available ? `切换到第 ${i + 1} 张照片` : `第 ${i + 1} 张照片不可用`}
            accessibilityState={{ selected: active, disabled: !available }} disabled={!available} onPress={() => onSelect(i)}
            style={[s.thumbItem, { borderColor: active ? qingshi.blue : 'rgba(23,36,59,0.08)' }]}>
            {available ? <MealThumbnail key={`${item.thumbnailUri ?? item.uri}:${item.uri}`} uri={item.thumbnailUri ?? item.uri} fallbackUri={item.uri}
              imageStyle={StyleSheet.absoluteFill} placeholder={<Text style={note}>不可用</Text>} accessibilityLabel={`第 ${i + 1} 张照片缩略图`} /> : <Text style={note}>不可用</Text>}
          </Pressable>;
        })}
      </ScrollView>
    </View>
  </>;
}

export function RecognitionResultSummary({ nutrition, headline, value, unit, eyebrow, dateText, status, title }: {
  nutrition?: Nutrients | null; headline: string | null; value: string; unit: string;
  eyebrow?: string; dateText?: string;
  status?: { ai: string; photo: string; counted: boolean }; title?: string;
}) {
  const { colors } = useMoonlight();
  const { fontScale } = useWindowDimensions();
  const stackEnergy = fontScale > 1.3;
  const label = eyebrow ?? (nutrition ? '估算热量' : '识别状态');
  const hasEstimate = headline === null && !!nutrition;

  return <Card style={s.panel}>
    <View style={s.heroBlock}>
      {status ? <View accessible accessibilityLabel={`${status.photo}，${status.ai}`} style={s.statusRow}>
        <View style={[s.statusBadge, { backgroundColor: status.counted ? '#EAF8F0' : qingshi.surfaceRaised }]}>
          <View style={[s.statusDot, { backgroundColor: status.counted ? qingshi.sage : qingshi.blue }]} />
          <Text style={[s.statusBadgeText, { color: status.counted ? '#1E7447' : colors.muted }]}>{status.ai}</Text>
        </View>
        <Text style={s.statusPhoto}>{status.photo}</Text>
      </View> : null}

      {title ? <View style={s.titleHeaderRow}>
        <Text testID="meal-main-title" accessibilityRole="header" style={[s.mealTitle, { color: colors.ink }]}>{title}</Text>
        {!status && dateText ? <View style={s.datePill}><Text style={s.dateText}>{dateText}</Text></View> : null}
      </View> : !status && dateText ? <View style={[s.eyebrowRow, hasEstimate && { justifyContent: 'flex-end' }]}>
        {!hasEstimate ? <Text style={s.eyebrowText}>{label}</Text> : null}
        <View style={s.datePill}><Text style={s.dateText}>{dateText}</Text></View>
      </View> : !hasEstimate ? <Text style={s.eyebrowText}>{label}</Text> : null}

      {hasEstimate ? <View style={[s.energyBand, !!title && s.energyBandDivided, stackEnergy && s.energyBandStacked]}>
        <View style={s.energyLabel}>
          <View style={s.flameBadge}>
            <Icon name="flame" color={qingshi.calorie} size={15} />
          </View>
          <Text style={s.energyLabelText}>{label}</Text>
        </View>
        <View style={s.energyValue}>
          {/* 单独测量不同字号，避免 Android 用小字的行高裁切数字。 */}
          <View accessible accessibilityRole="header" accessibilityLiveRegion="polite" accessibilityLabel={value} style={s.heroReadout}>
            <Text style={s.approx}>约 </Text>
            <NumberText value={nutrition.kcal} style={[s.value, { color: colors.ink }]} />
          </View>
          <Text style={s.unit}>{unit}</Text>
        </View>
      </View> : <Text accessibilityRole="header" accessibilityLiveRegion="polite" accessibilityLabel={headline ?? value}
        style={[headline === null ? s.value : s.unknown, { color: colors.ink, marginTop: title ? 4 : 2 }]}>
        {headline ?? value}
      </Text>}
    </View>

    {nutrition ? <View style={s.nutritionBlock}>
      <MacroEnergyStrip nutrition={nutrition} />
      <Text style={s.disclaimer}>AI 估算，实际摄入可能随份量和做法变化。</Text>
    </View> : null}
  </Card>;
}

/** Standalone Dishes card for central-meal records: shows dish/staple tags only, hidden when dishes is empty. */
export function MealDishesCard({ dishes }: { dishes?: readonly string[] }) {
  const { colors } = useMoonlight();
  const items = dishes ?? [];
  if (!items.length) return null;
  return <Card style={s.moduleCard}>
    <View testID="meal-dishes-card" style={s.dishesBody}>
      <View style={s.moduleHeader}>
        <View style={s.moduleTitleGroup}>
          <View style={s.moduleIconBadge}>
            <Icon name="meal" color={qingshi.action} size={14} />
          </View>
          <Text accessibilityRole="header" style={[s.moduleTitle, { color: colors.ink }]}>菜品</Text>
        </View>
      </View>
      <View testID="meal-dishes-list" style={s.dishCloud}>
        {items.map((dish, index) => <View key={`${dish}-${index}`} style={s.dishChip}>
          <View style={s.dishDot} />
          <Text style={s.dishName}>{dish}</Text>
        </View>)}
      </View>
    </View>
  </Card>;
}

/** Standalone intake-portion card placed below the AI Analysis card. */
export function MealPortionCard({ groups, locked }: { groups: readonly PortionGroup[]; locked: boolean }) {
  const activeGroups = groups.filter(group => group.foods.some(food => food.kcal !== null && !!food.id));
  if (!activeGroups.length) return null;
  return <Card style={s.moduleCard}>
    <View testID="meal-portion-card" style={s.portionCardBody}>
      {activeGroups.map((group, index) => <View key={group.key} style={index > 0 ? s.portionGroupSplit : undefined}>
        {group.showLabel ? <View style={s.portionGroupTagRow}>
          <View style={s.photoTag}><Text style={s.photoTagText}>{group.label}</Text></View>
        </View> : null}
        <MealPhotoIntake label={group.label} foods={group.foods} locked={locked} onIntake={group.onIntake} embedded={false} />
      </View>)}
    </View>
  </Card>;
}

export function usePhotoPagerSelection(index: number, count: number, width: number, onSelect: (index: number) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, [index, count, width]);
  const selectAtOffset = (offset: number) => {
    const next = Math.max(0, Math.min(count - 1, Math.round(offset / Math.max(1, width))));
    if (next !== index) onSelect(next);
  };
  const onMomentumScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => selectAtOffset(event.nativeEvent.contentOffset.x);
  const onScroll = Platform.OS === 'web' ? (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    // React Native Web reports scroll offsets without a momentum-end callback.
    const offset = event.nativeEvent.contentOffset.x;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; selectAtOffset(offset); }, 120);
  } : undefined;
  return { onScroll, onMomentumScrollEnd };
}

function PhotoPager({ photos, index, onIndex, broken, onBroken, onOpen, photoHeight, hint }: {
  photos: { id: string; uri: string; available: boolean }[]; index: number; onIndex: (index: number) => void;
  broken: Record<string, boolean>; onBroken: (id: string) => void; onOpen: (index: number) => void; photoHeight: number; hint: ReactNode;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const { width: windowWidth } = useWindowDimensions();
  // 先按屏宽减左右边距估一个宽度，布局量到真实宽度后再换。
  const [width, setWidth] = useState(() => Math.max(1, windowWidth - 40));
  const [scrollX] = useState(() => new Animated.Value(0));
  const scroller = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const selection = usePhotoPagerSelection(index, photos.length, width, onIndex);
  useEffect(() => { if (width > 0) scroller.current?.scrollTo({ x: index * width, animated: !reduceMotion }); }, [index, width, reduceMotion]);
  return <View onLayout={e => { const w = e.nativeEvent.layout.width; if (w > 0 && Math.abs(w - width) > 0.5) setWidth(w); }} style={[s.photo, { backgroundColor: qingshi.surfaceRaised, height: photoHeight }]}>
    {width > 0 ? <Animated.ScrollView testID="meal-photo-pager" ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={StyleSheet.absoluteFill}
      contentOffset={{ x: index * width, y: 0 }} scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true, listener: selection.onScroll })}
      onMomentumScrollEnd={selection.onMomentumScrollEnd}>
      {photos.map((photo, i) => { const usable = photo.available && !!photo.uri && !broken[photo.id]; const current = i === index;
        return <Pressable key={photo.id} accessibilityRole="button" importantForAccessibility={current ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!current}
          accessibilityLabel={current ? usable ? '查看完整餐食照片' : '照片不可用' : usable ? `查看餐食照片 ${i + 1}` : `第 ${i + 1} 张照片不可用`}
          disabled={!usable} onPress={() => onOpen(i)} style={{ width, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          {usable ? <Image source={{ uri: photo.uri }} onError={() => onBroken(photo.id)} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityLabel={current ? '本机餐食照片' : `第 ${i + 1} 张餐食照片`} />
            : <><View style={s.photoPlaceholderIcon}><Icon name="photo" color={qingshi.blue} size={28} /></View><Text style={{ color: colors.muted, fontSize: 13 }}>照片不可用</Text></>}
        </Pressable>; })}
    </Animated.ScrollView> : null}
    {width > 0 ? <View pointerEvents="none" style={s.dots}>
      {photos.map((photo, i) => <Animated.View key={photo.id} style={[s.dot, {
        opacity: scrollX.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [0.5, 1, 0.5], extrapolate: 'clamp' }),
        transform: [{ scaleX: scrollX.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [1, 2.4, 1], extrapolate: 'clamp' }) }],
      }]} />)}
    </View> : null}
    {hint}
  </View>;
}

const s = StyleSheet.create({
  photo: {
    marginHorizontal: 20,
    borderRadius: 24,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(23,36,59,0.06)',
    boxShadow: '0px 8px 24px rgba(23,36,59,0.08)',
  },
  dots: { position: 'absolute', bottom: 14, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', boxShadow: '0px 1px 3px rgba(23,36,59,0.25)' },
  photoPlaceholderIcon: { width: 58, height: 58, borderRadius: 20, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  photoHint: { position: 'absolute', right: 12, bottom: 12 },
  photoHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(23,36,59,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  photoHintText: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.1 },
  thumbStripWrap: { paddingHorizontal: 20, gap: 8, marginTop: 12 },
  thumbHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  thumbCount: { color: qingshi.muted, fontSize: 12, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
  thumbStrip: { gap: 10 },
  thumbItem: { width: 58, height: 58, borderRadius: 14, overflow: 'hidden', borderWidth: 2, justifyContent: 'center', alignItems: 'center', backgroundColor: qingshi.surfaceRaised },

  panel: { padding: 20, marginHorizontal: 20, marginTop: 14, borderRadius: 24, gap: 14 },
  heroBlock: { gap: 10 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  eyebrowText: { color: qingshi.muted, fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.2 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 9.5, paddingVertical: 3.5 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusBadgeText: { fontSize: 11.5, lineHeight: 16, fontWeight: '600' },
  statusPhoto: { color: '#647287', fontSize: 12, lineHeight: 16, fontWeight: '500' },
  titleHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  mealTitle: { fontSize: 24, lineHeight: 32, fontWeight: '700', letterSpacing: -0.45, flexShrink: 1 },
  datePill: { backgroundColor: '#F2F6FB', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  dateText: { color: qingshi.muted, fontSize: 12, lineHeight: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },

  energyBand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  energyBandDivided: { paddingTop: 13, marginTop: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EDF2F7' },
  energyBandStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 6 },
  energyLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flameBadge: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#FFF2EF', alignItems: 'center', justifyContent: 'center' },
  energyLabelText: { color: '#42526B', fontSize: 14, lineHeight: 20, fontWeight: '600', letterSpacing: 0.1 },
  energyValue: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 3 },
  heroReadout: { flexDirection: 'row', alignItems: 'baseline' },
  approx: { color: '#647287', fontSize: 15.5, lineHeight: 22, fontWeight: '600' },
  value: { fontSize: 40, lineHeight: 46, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -1.4 },
  unit: { color: '#647287', fontSize: 14.5, lineHeight: 20, fontWeight: '600', marginLeft: 1 },
  unknown: { fontSize: 24, lineHeight: 32, fontWeight: '700', letterSpacing: -0.3 },

  nutritionBlock: { gap: 10 },
  macroSection: { gap: 12 },
  ratioBar: { flexDirection: 'row', height: 6, gap: 3, borderRadius: 999, overflow: 'hidden' },
  ratioSegment: { height: 6, borderRadius: 999 },
  ratioTrackEmpty: { flex: 1, height: 6, borderRadius: 999, backgroundColor: qingshi.track },
  macroTray: {
    flexDirection: 'row',
    backgroundColor: '#F7FAFD',
    borderRadius: 16,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(23,36,59,0.045)',
    gap: 10,
  },
  macroTrayStacked: { flexDirection: 'column', gap: 10 },
  nutrient: { flex: 1, gap: 4 },
  nutrientDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: 'rgba(23,36,59,0.08)', paddingLeft: 12 },
  nutrientDividerHorizontal: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(23,36,59,0.08)', paddingTop: 10 },
  nutrientLabel: { flexDirection: 'row', gap: 5, alignItems: 'center' },
  nutrientDot: { width: 7, height: 7, borderRadius: 3.5 },
  nutrientName: { color: qingshi.muted, fontSize: 12, lineHeight: 16, fontWeight: '600', flexShrink: 1 },
  nutrientShare: { color: '#637085', fontSize: 11, lineHeight: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
  nutrientValue: { fontSize: 20, lineHeight: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  nutrientUnit: { fontSize: 12, fontWeight: '600', fontFamily: 'System', color: '#637085', letterSpacing: 0 },
  disclaimer: { color: '#637085', fontSize: 12, lineHeight: 18 },

  moduleCard: { padding: 18, marginHorizontal: 20, marginTop: 12, borderRadius: 22, boxShadow: quietCardShadow },
  dishesBody: { gap: 12 },
  moduleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  moduleTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  moduleIconBadge: { width: 26, height: 26, borderRadius: 9, backgroundColor: '#EDF4FD', alignItems: 'center', justifyContent: 'center' },
  moduleTitle: { fontSize: 15.5, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2 },
  dishCloud: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dishChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6.5,
    backgroundColor: '#F3F7FC',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(36,95,175,0.11)',
  },
  dishDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: qingshi.blue, opacity: 0.72 },
  dishName: { color: '#1D2E47', fontSize: 14, lineHeight: 20, fontWeight: '600' },

  portionCardBody: { gap: 12 },
  portionGroupSplit: { paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EDF2F7' },
  portionGroupTagRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  photoTag: { backgroundColor: '#EFF5FB', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  photoTagText: { color: qingshi.muted, fontSize: 12, lineHeight: 16, fontWeight: '600' },
});
