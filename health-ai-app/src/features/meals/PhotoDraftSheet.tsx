import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { GlassSurface } from '../../ui/moonlight/Glass.tsx';
import { Icon, type IconName } from '../../ui/moonlight/Icon.tsx';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

/**
 * C2 拍照预览·保存（W1-08）。保存和识别分两步写；没有 Key / 识别暂停时写清照片只排队、不发请求；
 * 相机权限被拒时给去系统设置。相册键已去掉（相册入口在记录页）。
 * 从记录页补记（第一波过渡，决定 1）：时间按导入这一刻，写「可能是导入时间」。
 */
export function PhotoDraftSheet({ uri, source, permissionDenied, hasKey, keyPaused, message, saving, onSave, onSaveAndRecognize, onRetake, onClose, onOpenSettings }: {
  uri: string | null; source: 'camera' | 'library'; permissionDenied: boolean; hasKey: boolean | null; keyPaused: boolean; message: string | null; saving: boolean;
  onSave: () => void; onSaveAndRecognize: () => void; onRetake: () => void; onClose: () => void; onOpenSettings: () => void;
}) {
  const { colors } = useMoonlight();
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  const canRecognize = hasKey && !keyPaused;
  const step = (n: number, icon: IconName, title: string, detail: string, last = false) => <View style={[s.step, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.rule }]}
    accessible accessibilityLabel={`第 ${n} 步，${title}，${detail}`}>
    <GlassSurface live={false} radius={18} style={s.stepIcon}><Icon name={icon} color={colors.ink} size={18} /></GlassSurface>
    <View style={{ flex: 1 }}><Text style={[body, { fontWeight: '600' }]}>{title}</Text><Text style={note}>{detail}</Text></View>
  </View>;
  if (permissionDenied && !uri) return <Sheet visible title="需要使用相机" onClose={onClose}>
    <Text style={body}>你没有允许使用相机，所以现在打不开。</Text>
    <Text style={note}>相机只用来拍餐食。照片先存在这台手机里，识别时才发给 DeepSeek。</Text>
    <PillButton variant="primary" label="去系统设置" onPress={onOpenSettings} />
    <PillButton label="以后再说" onPress={onClose} />
  </Sheet>;
  return <Sheet visible={!!uri} title="记录这一餐" closeDisabled={saving} onClose={onClose}>
    {uri ? <Image source={{ uri }} resizeMode="contain" style={s.preview} accessibilityLabel="待保存的完整餐食照片预览" /> : null}
    <Text style={note}>还没保存。关掉就不会留下这张照片。</Text>
    {source === 'library' ? <Text style={[note, { color: colors.warning }]}>时间：按导入这一刻记录，可能是导入时间，不一定是吃饭的时间。</Text> : null}
    <View>
      {step(1, 'photo', '保存到这台手机', canRecognize ? '不需要网络，保存后才显示「照片已保存」' : '不需要网络，也不需要 Key')}
      {hasKey === null ? step(2, 'key', 'AI 状态暂不可用', '照片只存本机，之后需单独确认才能发送。', true)
        : canRecognize ? step(2, 'retry', '发给 DeepSeek 识别', '仅这一张照片。首次请求可能收费，最多自动重试两次，每次重试也可能收费。', true)
        : step(2, 'key', keyPaused ? '识别：已暂停' : '识别：还没设置 AI Key', '照片先存本机，不会自动发出去。请在餐食详情确认后继续识别。', true)}
    </View>
    {message ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={body}>{message}</Text> : null}
    {saving ? <ActivityIndicator color={colors.ink} accessibilityLabel="正在保存照片" /> : null}
    {canRecognize ? <PillButton variant="primary" label="同意费用并保存识别" busy={saving} onPress={onSaveAndRecognize} /> : null}
    <PillButton label="仅保存到本机" busy={saving} onPress={onSave} />
    <PillButton label={source === 'library' ? '重新选择' : '重拍'} disabled={saving} onPress={onRetake} />
  </Sheet>;
}
const s = StyleSheet.create({
  preview: { width: '100%', height: 260 },
  step: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10 },
  stepIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
