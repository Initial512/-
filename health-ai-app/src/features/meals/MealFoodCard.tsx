import { Pressable, StyleSheet, Text, View } from 'react-native';
import { INTAKE_PORTIONS, type IntakePortion } from '../../domain/meals/intakePortion.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Card, colors, quietCardShadow } from '../../ui/qingshi/index.tsx';
import { MealThumbnail } from '../../ui/qingshi/MealThumbnail.tsx';
import { displayFoodName } from '../../utils/foodDisplay.ts';

export type MealFood = {
  id?: string;
  existingId?: string;
  display_name: string;
  kcal: number | null;
  intake_ratio?: number;
  portion_note?: string;
  estimated_portion_g?: number | null;
  visible_count?: [number, number] | null;
};

export type MealCardPhoto = { uri: string; thumbnailUri?: string; openLabel: string; imageLabel: string; onOpen: () => void };

export function MealFoodCard({ label, photo, photoMissing, photoOnly = false, foods, onIntake, locked }: {
  label: string; photo?: MealCardPhoto; photoMissing?: boolean; foods: readonly MealFood[];
  photoOnly?: boolean;
  onIntake?: (ratio: IntakePortion) => void; locked: boolean;
}) {
  const counted = foods.filter(food => food.kcal !== null);
  const subtotal = counted.length ? Math.round(counted.reduce((sum, item) => sum + (item.kcal ?? 0), 0)) : null;
  const thumbnailPlaceholder = <Icon name="photo" color={colors.muted} size={22} />;
  const thumbnail = photo ? <Pressable accessibilityRole="button" accessibilityLabel={photo.openLabel}
    onPress={photo.onOpen} style={({ pressed }) => [s.thumbnail, photoOnly && s.preview, pressed && s.pressed]}>
    <MealThumbnail key={`${photo.thumbnailUri ?? ''}:${photo.uri}`} uri={photo.thumbnailUri ?? photo.uri}
      fallbackUri={photo.uri} imageStyle={StyleSheet.absoluteFill} placeholder={thumbnailPlaceholder}
      accessibilityLabel={photo.imageLabel} />
  </Pressable> : null;
  if (photoOnly) return <View>
    {thumbnail ?? <View style={s.previewMissing}>
      {thumbnailPlaceholder}<Text style={[s.note, s.previewMissingLabel]}>照片不可用</Text>
    </View>}
  </View>;

  return <Card style={s.card}>
    <View style={s.header}>
      {thumbnail ?? (photoMissing ? <View style={s.thumbnail} accessible accessibilityLabel="照片不可用">{thumbnailPlaceholder}</View> : null)}
      <View style={s.heading}>
        <Text accessibilityRole="header" aria-level={2} style={s.title}>{label}</Text>
        {subtotal !== null ? <Text style={s.subtotal}>{subtotal} kcal</Text> : photoMissing ? <Text style={s.note}>照片不可用</Text> : null}
      </View>
    </View>
    {foods.length ? <View style={s.foods}>
      {foods.map((food, index) => <View key={food.id ?? index}
        style={[s.foodRow, index < foods.length - 1 && s.foodRowBorder]}>
        <View style={s.foodMain}>
          <Text style={s.foodName}>{displayFoodName(food.display_name)}</Text>
          {typeof food.estimated_portion_g === 'number' ? <Text style={s.foodMeta}>约 {Math.round(food.estimated_portion_g)} g</Text> : null}
        </View>
        {food.kcal === null ? <Text style={s.foodUnestimated}>未估算</Text>
          : <Text style={s.foodKcal}>{Math.round(food.kcal)}<Text style={s.foodUnit}> kcal</Text></Text>}
      </View>)}
    </View> : <Text style={[s.note, s.emptyFoods]}>暂无食物明细</Text>}
    <MealPhotoIntake label={label} foods={foods} locked={locked} onIntake={onIntake} />
  </Card>;
}

/** Portion control used by historical cards and the standalone portion card. */
export function MealPhotoIntake({ label, foods, onIntake, locked, embedded = true }: {
  label: string; foods: readonly MealFood[]; onIntake?: (ratio: IntakePortion) => void; locked: boolean; embedded?: boolean;
}) {
  const counted = foods.filter(food => food.kcal !== null);
  if (!counted.some(food => !!food.id)) return null;
  const firstRatio = counted[0]?.intake_ratio ?? 1;
  const ratio = counted.every(food => (food.intake_ratio ?? 1) === firstRatio)
    && INTAKE_PORTIONS.some(option => option.value === firstRatio) ? firstRatio : null;
  return <View style={[s.portion, !embedded && s.portionStandalone]}>
    <View style={s.portionHeading}>
      <Text style={embedded ? s.portionLabel : s.portionTitle}>摄入比例</Text>
      {ratio === null ? <View style={s.customBadge}><Text style={s.custom}>自定义</Text></View> : null}
    </View>
    <View accessibilityRole="radiogroup" accessibilityLabel={`${label}摄入比例`} style={s.options}>
      {INTAKE_PORTIONS.map(option => {
        const selected = ratio === option.value;
        const text = option.value === 1 ? '整份' : option.label;
        return <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={`${label} ${text}`} aria-checked={selected}
          accessibilityState={{ checked: selected, disabled: locked || !onIntake }} disabled={locked || !onIntake}
          onPress={() => { if (!selected) onIntake?.(option.value); }}
          style={({ pressed }) => [s.option, selected && s.selected, pressed && !selected && s.optionPressed]}>
          <Text style={[s.optionLabel, selected && s.selectedLabel]}>{text}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

const s = StyleSheet.create({
  card: { padding: 18, borderRadius: 22, borderColor: colors.cardEdge, boxShadow: quietCardShadow, gap: 0 },
  header: { flexDirection: 'row', gap: 14, alignItems: 'center', paddingBottom: 14 },
  thumbnail: {
    width: 64,
    height: 64,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(23,36,59,0.06)',
  },
  preview: { width: '100%', aspectRatio: 16 / 10, height: 'auto' },
  previewMissing: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12,
    borderRadius: 14, backgroundColor: colors.surfaceRaised },
  previewMissingLabel: { flexShrink: 1 },
  heading: { flex: 1, gap: 3 },
  title: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  subtotal: { color: colors.muted, fontSize: 14, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.78 },
  note: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  emptyFoods: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EDF2F7', paddingTop: 12 },
  foods: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EDF2F7' },
  foodRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  foodRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#EFF4F9' },
  foodMain: { flex: 1, gap: 2 },
  foodName: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  foodMeta: { color: '#637085', fontSize: 12.5, lineHeight: 17, fontVariant: ['tabular-nums'] },
  foodKcal: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'right' },
  foodUnit: { color: '#637085', fontSize: 12, fontWeight: '500' },
  foodUnestimated: { color: colors.muted, fontSize: 13, lineHeight: 19 },

  portion: { marginTop: 8, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EDF2F7', gap: 8 },
  portionStandalone: { marginTop: 0, paddingTop: 0, borderTopWidth: 0, gap: 11 },
  portionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  portionLabel: { color: colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  portionTitle: { color: colors.text, fontSize: 15.5, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2 },
  customBadge: { backgroundColor: '#EBF3FD', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  custom: { color: colors.action, fontSize: 11.5, lineHeight: 16, fontWeight: '600' },
  options: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 14, backgroundColor: '#EEF3F9' },
  option: { flex: 1, minHeight: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: 'transparent' },
  optionPressed: { backgroundColor: 'rgba(255,255,255,0.5)' },
  selected: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(23,36,59,0.06)',
    boxShadow: '0px 2px 6px rgba(23,36,59,0.08), 0px 1px 2px rgba(23,36,59,0.04)',
  },
  optionLabel: { color: '#5A677B', fontSize: 13.5, fontWeight: '500', textAlign: 'center' },
  selectedLabel: { color: colors.action, fontWeight: '700' },
});
