import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_VERSION, ANDROID_VERSION_CODE } from '../../config/appMetadata.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { colors, shadowFloat } from '../../ui/qingshi/index.tsx';
import { SettingsGroup, SettingsItem, SettingsLayout } from './SettingsList.tsx';

export function GeneralSettingsScreen({ onBack, onClearCache }: { onBack: () => void; onClearCache: () => Promise<void> }) {
  const { bottom } = useSafeAreaInsets();
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clearLock = useRef(false);
  useEffect(() => {
    if (!succeeded) return;
    const timer = setTimeout(() => setSucceeded(false), 2_500);
    return () => clearTimeout(timer);
  }, [succeeded]);
  const clear = async () => {
    if (clearLock.current) return;
    clearLock.current = true;
    setClearing(true);
    setError(null);
    try {
      await onClearCache();
      setConfirming(false);
      setSucceeded(true);
      if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility('缓存已清除');
    } catch {
      setError('缓存清理未完成，请重试');
    } finally {
      clearLock.current = false;
      setClearing(false);
    }
  };
  return <SettingsLayout title="通用" onBack={onBack} overlay={succeeded ? (
    <View pointerEvents="none" style={[s.toast, { bottom: bottom + 24 }]}>
      <Icon name="check" color={colors.surface} size={17} />
      <Text accessibilityLiveRegion={Platform.OS === 'web' ? 'polite' : 'none'} style={s.toastText}>缓存已清除</Text>
    </View>
  ) : null}>
    <SettingsGroup>
      <SettingsItem label="清除缓存" icon="storage" busy={clearing} onPress={() => {
        setSucceeded(false);
        setError(null);
        setConfirming(true);
      }} />
    </SettingsGroup>
    <ConfirmDialog visible={confirming} title="清除缓存？"
      paragraphs={['将清理可重新下载的食谱缓存、可重新生成的图片处理缓存和已失效的临时文件。账号、饮食记录、健康档案、原始照片和云同步数据都会保留。']}
      cancelLabel="取消" confirmLabel="清除" busy={clearing} error={error} onCancel={() => setConfirming(false)}
      onConfirm={() => { void clear(); }} />
  </SettingsLayout>;
}

export function AboutScreen({ onBack, onTerms, onPrivacy }: { onBack: () => void; onTerms: () => void; onPrivacy: () => void }) {
  return <SettingsLayout title="关于轻食记" onBack={onBack}>
    <SettingsGroup>
      <SettingsItem label="当前版本" icon="details" value={APP_VERSION} divider={Platform.OS === 'android'} />
      {Platform.OS === 'android' ? <SettingsItem label="Android 构建号" icon="document" value={String(ANDROID_VERSION_CODE)} /> : null}
    </SettingsGroup>
    <SettingsGroup title="协议与政策">
      <SettingsItem label="用户协议" icon="document" onPress={onTerms} divider />
      <SettingsItem label="隐私政策" icon="shield" onPress={onPrivacy} />
    </SettingsGroup>
  </SettingsLayout>;
}

const s = StyleSheet.create({
  toast: { position: 'absolute', zIndex: 1, alignSelf: 'center', maxWidth: '88%', alignItems: 'center',
    flexDirection: 'row', gap: 8, backgroundColor: colors.text, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: 12, boxShadow: shadowFloat },
  toastText: { flexShrink: 1, color: colors.surface, fontSize: 14, lineHeight: 21, fontWeight: '600' },
});
