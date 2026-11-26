import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors as qingshi } from '../../ui/qingshi/index.tsx';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { displayFoodName } from '../../utils/foodDisplay.ts';

/**
 * 「告诉 AI 这是什么」补充说明。输入状态留在本组件里：每敲一个字只重渲染这张 Sheet，
 * 不再带着整个餐食详情页（照片、食物列表和其余 Sheet）一起重建。
 */
export function CorrectionSheet({ visible, busy, running, initialDescription, foods, photoCount, selectedIndex, onSelectPhoto, availableIndices, onClose, onSubmit }: {
  visible: boolean; busy: boolean; running: boolean;
  /** 单张照片的记录沿用上次的补充说明；用户动过输入框后不再覆盖。 */
  initialDescription: string | null;
  foods: readonly { display_name: string }[] | undefined;
  photoCount: number; selectedIndex: number; onSelectPhoto: (index: number) => void;
  availableIndices: readonly number[];
  onClose: () => void;
  /** 失败时 reject，错误文案显示在输入框下方。 */
  onSubmit: (hint: string) => Promise<void>;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const touched = useRef(false);
  const input = useRef<ComponentRef<typeof TextInput> | null>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (focusTimer.current) clearTimeout(focusTimer.current); }, []);
  useEffect(() => {
    if (!touched.current && initialDescription) setDescription(initialDescription);
  }, [initialDescription]);
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  const submit = () => {
    const hint = description.trim();
    if (busy || !hint || !availableIndices.includes(selectedIndex)) return;
    setError(null);
    void onSubmit(hint).catch((e: unknown) => setError(e instanceof Error ? e.message : '重新识别没有完成，请重试。'));
  };
  return <Sheet visible={visible} title="告诉 AI 这是什么" onClose={() => { if (!busy) { setError(null); onClose(); } }} opaque keyboardAware footer={<PillButton variant="primary" label="重新识别" disabled={!description.trim() || running || !availableIndices.includes(selectedIndex)} disabledOpacity={0.82} busy={busy || running}
      onPress={submit} />}>
    <View style={s.body}>
      {photoCount > 1 ? <View style={s.chips}>{Array.from({ length: photoCount }, (_, i) => <PillButton key={i}
        label={`照片 ${i + 1}${i === selectedIndex ? '（已选）' : ''}`} disabled={!availableIndices.includes(i) || busy || running}
        onPress={() => onSelectPhoto(i)} />)}<Text style={note}>只发送选中的这一张照片，预览后确认局部更新。</Text></View> : null}
      <View style={s.chips}>
        {foods?.map((food, index) => <Pressable key={`${food.display_name}-${index}`} accessibilityRole="button"
          accessibilityLabel={`把${displayFoodName(food.display_name)}带入补充说明`} onPress={() => {
            touched.current = true; setDescription(food.display_name);
            if (focusTimer.current) clearTimeout(focusTimer.current);
            focusTimer.current = setTimeout(() => { focusTimer.current = null; input.current?.focus(); }, reduceMotion ? 0 : 120);
          }} style={({ pressed }) => [s.foodChip, { backgroundColor: pressed ? qingshi.surfaceRaised : '#FFFFFF', borderColor: qingshi.control }]}>
          <Text style={{ color: colors.ink, fontSize: 14 }}>{displayFoodName(food.display_name)}</Text>
        </Pressable>)}
      </View>
      <TextInput ref={input} testID="correction-input" value={description} onChangeText={(value) => {
        touched.current = true; setDescription(value); setError(null);
      }} multiline maxLength={1000} textAlignVertical="top" placeholder="例如：一碗螺蛳粉，一碗冰豆花"
        placeholderTextColor="#8491A4" accessibilityLabel="补充食物说明"
        style={[s.input, { color: colors.ink, borderColor: colors.rule }]} />
      {error ? <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{error}</Text> : null}
    </View>
  </Sheet>;
}

const s = StyleSheet.create({
  body: { gap: 16 }, chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  foodChip: { minHeight: 36, justifyContent: 'center', borderWidth: 1, borderRadius: 18, paddingHorizontal: 14 },
  input: { minHeight: 96, maxHeight: 160, borderWidth: 1, borderRadius: 16, backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, lineHeight: 24 },
});
