import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { GlassIconButton } from '../../ui/moonlight/Glass.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

export function PhotoDraftSheet({ uri, permissionMessage, message, saving, onSave, onClose, onLibrary }: {
  uri: string | null; permissionMessage: string | null; message: string | null; saving: boolean;
  onSave: () => void; onClose: () => void; onLibrary: () => void;
}) {
  const { colors } = useMoonlight();
  return <Sheet visible={!!uri || !!permissionMessage} title={uri ? '记录这一餐' : '照片访问'} closeDisabled={saving} onClose={onClose}>
    {uri ? <Image source={{ uri }} resizeMode="contain" style={s.preview} accessibilityLabel="待保存的完整餐食照片预览" /> : null}
    {permissionMessage && !uri ? <Text accessibilityRole="alert" style={[s.text, { color: colors.ink }]}>{permissionMessage}</Text> : null}
    <Text style={[s.text, { color: colors.muted }]}>照片先保存到本机，再发送给DeepSeek识别。调用费用由你的DeepSeek账户承担。</Text>
    {message ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.text, { color: colors.ink }]}>{message}</Text> : null}
    {saving ? <ActivityIndicator color={colors.ink} accessibilityLabel="正在保存照片" /> : null}
    <View style={s.actions}>
      <GlassIconButton icon="close" label="取消选图" disabled={saving} onPress={onClose} />
      <GlassIconButton icon="library" label="从相册选择餐食照片" disabled={saving} onPress={onLibrary} />
      {uri ? <GlassIconButton icon="check" label={saving ? '正在保存照片' : '保存照片并识别'} disabled={saving} onPress={onSave} /> : null}
    </View>
  </Sheet>;
}
const s = StyleSheet.create({ preview: { width: '100%', height: 260 }, text: { fontSize: 14, lineHeight: 22 }, actions: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 } });
