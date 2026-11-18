import { useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { FoodCorrection } from '../../domain/meals/manualNutrition.ts';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

export function ManualFoodSheet({ food, onClose, onSave }: {
  food: { foodId: string | null; existingId?: string; name: string; portion: string };
  onClose: () => void;
  onSave: (edit: FoodCorrection) => Promise<void>;
}) {
  const { colors } = useMoonlight();
  const [name, setName] = useState(food.name);
  const [portion, setPortion] = useState(food.portion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const lock = useRef(false);
  const submit = async (remove: boolean) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    try {
      await onSave({ foodId: food.foodId, existingId: food.existingId, name: remove ? null : name, portion: remove ? '' : portion });
      onClose();
    } catch {
      setError(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return <Sheet visible title={food.foodId || food.existingId ? '更正食物' : '补录食物'} closeDisabled={busy} onClose={onClose} keyboardAware
    footer={<PillButton variant="primary" label="保存食物" busy={busy}
      disabled={!name.trim() || ((!!food.foodId || !!food.existingId) && name.trim() === food.name && portion.trim() === food.portion)} onPress={() => void submit(false)} />}>
    <View style={styles.fields}>
      <Text style={{ color: colors.muted }}>更正或补录后，有参考依据的食物会自动估算营养。</Text>
      <Text style={{ color: colors.ink }}>食物名称</Text>
      <TextInput accessibilityLabel="食物名称" value={name} onChangeText={setName} maxLength={80} editable={!busy}
        style={[styles.input, { color: colors.ink, borderColor: colors.rule }]} />
      <Text style={{ color: colors.ink }}>数量或份量（选填）</Text>
      <TextInput accessibilityLabel="数量或份量" placeholder="例如 1 碗，约 150 g" placeholderTextColor={colors.muted}
        value={portion} onChangeText={setPortion} maxLength={60} editable={!busy}
        style={[styles.input, { color: colors.ink, borderColor: colors.rule }]} />
      {food.foodId || food.existingId ? <PillButton label="从本餐移除" disabled={busy} onPress={() => void submit(true)} /> : null}
      {error ? <Text accessibilityRole="alert" style={{ color: colors.error }}>保存未完成，请刷新这餐后重试。</Text> : null}
    </View>
  </Sheet>;
}

const styles = StyleSheet.create({
  fields: { gap: 10 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 16 },
});
