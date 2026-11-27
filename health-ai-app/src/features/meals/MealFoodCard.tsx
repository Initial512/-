import { Pressable, StyleSheet, Text, View } from 'react-native';
import { INTAKE_PORTIONS, type IntakePortion } from '../../domain/meals/intakePortion.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Card, colors } from '../../ui/qingshi/index.tsx';
import { MealThumbnail } from '../../ui/qingshi/MealThumbnail.tsx';
import { displayFoodName } from '../../utils/foodDisplay.ts';

export type MealFood = {
  id?: string;
  existingId?: string;
  display_name: string;
  kcal: number | null;
  intake_ratio?: number;
  portion_note?: string;
};

export type MealCardPhoto = { uri: string; thumbnailUri?: string; openLabel: string; imageLabel: string; onOpen: () => void };

export function MealFoodCard({ label, photo, photoMissing, photoOnly = false, foods, onEdit, onIntake, locked }: {
  label: string; photo?: MealCardPhoto; photoMissing?: boolean; foods: readonly MealFood[];
  photoOnly?: boolean;
  onEdit?: () => void; onIntake?: (ratio: IntakePortion) => void; locked: boolean;
}) {
  const counted = foods.filter(food => food.kcal !== null);
  const firstRatio = counted[0]?.intake_ratio ?? 1;
  const ratio = counted.every(food => (food.intake_ratio ?? 1) === firstRatio)
    && INTAKE_PORTIONS.some(option => option.value === firstRatio) ? firstRatio : null;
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

  const edit = onEdit ? <Pressable accessibilityRole="button" accessibilityLabel={`编辑${label}`} onPress={onEdit}
    style={({ pressed }) => [s.edit, pressed && s.pressed]}>
    <Icon name="more" color={colors.muted} size={20} />
  </Pressable> : null;
  return <Card style={s.card}>
    <View style={s.header}>
      {thumbnail ?? (photoMissing ? <View style={s.thumbnail} accessible accessibilityLabel="照片不可用">{thumbnailPlaceholder}</View> : null)}
      <View style={s.heading}>
        <Text accessibilityRole="header" aria-level={2} style={s.title}>{label}</Text>
        {subtotal !== null ? <Text style={s.subtotal}>{subtotal} kcal</Text> : photoMissing ? <Text style={s.note}>照片不可用</Text> : null}
      </View>
      {edit}
    </View>
    {counted.some(food => !!food.id) ? <View style={s.portion}>
      <View style={s.portionHeading}>
        <Text style={s.note}>摄入比例</Text>
        {ratio === null ? <Text style={s.custom}>自定义</Text> : null}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={`${label}摄入比例`} style={s.options}>
        {INTAKE_PORTIONS.map(option => {
          const selected = ratio === option.value;
          const text = option.value === 1 ? '整份' : option.label;
          return <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={`${label} ${text}`} aria-checked={selected}
            accessibilityState={{ checked: selected, disabled: locked || !onIntake }} disabled={locked || !onIntake}
            onPress={() => { if (!selected) onIntake?.(option.value); }}
            style={({ pressed }) => [s.option, selected && s.selected, pressed && !selected && s.pressed]}>
            <Text style={[s.optionLabel, selected && s.selectedLabel]}>{text}</Text>
          </Pressable>;
        })}
      </View>
    </View> : null}
    {foods.length ? <View style={s.foods}>
      {foods.map((food, index) => <View key={food.id ?? index} style={s.foodRow}>
        <Text style={s.foodName}>{displayFoodName(food.display_name)}</Text>
        <Text style={s.foodKcal}>{food.kcal === null ? '未估算' : `${Math.round(food.kcal)} kcal`}</Text>
      </View>)}
    </View> : <Text style={s.note}>暂无食物明细</Text>}
  </Card>;
}

const s = StyleSheet.create({
  card: { padding: 14, borderRadius: 16, borderColor: colors.border, boxShadow: 'none', gap: 10 },
  header: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  thumbnail: { width: 60, height: 60, borderRadius: 10, backgroundColor: colors.surfaceRaised, overflow: 'hidden',
    flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  preview: { width: '100%', aspectRatio: 16 / 10, height: 'auto' },
  previewMissing: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12,
    borderRadius: 10, backgroundColor: colors.surfaceRaised },
  previewMissingLabel: { flexShrink: 1 },
  heading: { flex: 1, gap: 2 },
  title: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  subtotal: { color: colors.text, fontSize: 15, lineHeight: 21, fontVariant: ['tabular-nums'] },
  edit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.surfaceRaised, opacity: 0.7 },
  note: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  portion: { gap: 5 },
  portionHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  custom: { color: colors.action, fontSize: 13, lineHeight: 19 },
  options: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 10, backgroundColor: colors.background },
  option: { flex: 1, minHeight: 44, padding: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  selected: { backgroundColor: '#DDEBFB' },
  optionLabel: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  selectedLabel: { color: colors.action, fontWeight: '600' },
  foods: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: 4 },
  foodRow: { minHeight: 33, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 5 },
  foodName: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 },
  foodKcal: { color: colors.muted, fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'right' },
});
