import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import type { AccountState } from '../../application/accounts/session.ts';
import type { CloudSyncController } from '../../application/cloudSync.ts';
import { APP_VERSION, ANDROID_VERSION_CODE } from '../../config/appMetadata.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { SettingsGroup, SettingsItem, SettingsLayout, SettingsNote } from './SettingsList.tsx';
import { useSyncStatus } from './SyncSettingsScreen.tsx';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function GeneralSettingsScreen({ onBack, onClearCache, onCacheSize, onOpenSync, sync, accountPhase, online, active = true }: {
  onBack: () => void; onClearCache: () => Promise<void>; onCacheSize?: () => Promise<number>;
  onOpenSync?: () => void; sync?: CloudSyncController; accountPhase?: AccountState['phase']; online?: boolean | null; active?: boolean;
}) {
  const syncStatus = useSyncStatus(onOpenSync ? sync : undefined, accountPhase, online, active);
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clearLock = useRef(false);
  const [size, setSize] = useState<string>();
  const [measurement, refreshMeasurement] = useState(0);
  useEffect(() => {
    if (!onCacheSize || clearing) return;
    let current = true;
    void onCacheSize().then(bytes => { if (current) setSize(formatBytes(bytes)); },
      () => { if (current) setSize('读取失败'); });
    return () => { current = false; };
  }, [onCacheSize, clearing, measurement]);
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
      refreshMeasurement(value => value + 1);
    }
  };
  return <SettingsLayout title="通用设置" onBack={onBack}>
    <SettingsGroup>
      {onOpenSync ? <SettingsItem label="云同步" icon="retry" value={syncStatus.label} onPress={onOpenSync} divider /> : null}
      <SettingsItem label="清除缓存" icon="storage" value={onCacheSize ? size ?? '计算中' : undefined} busy={clearing} onPress={() => {
        setSucceeded(false);
        setError(null);
        setConfirming(true);
      }} />
    </SettingsGroup>
    {succeeded ? <SettingsNote live={Platform.OS === 'web'}>缓存已清除</SettingsNote> : null}
    <ConfirmDialog visible={confirming} title="清除缓存？"
      paragraphs={['将清理可重新下载的食谱、临时文件和已验证可从云端恢复的照片副本。账号、饮食记录、识别结果、健康档案、待同步操作与未备份照片都会保留。']}
      cancelLabel="取消" confirmLabel="清除" busy={clearing} error={error} onCancel={() => setConfirming(false)}
      onConfirm={() => { void clear(); }} />
  </SettingsLayout>;
}
export function AboutScreen({ onBack, onTerms, onPrivacy }: { onBack: () => void; onTerms: () => void; onPrivacy?: () => void }) {
  return <SettingsLayout title="关于轻食记" onBack={onBack}>
    <SettingsGroup>
      <SettingsItem label="当前版本" icon="details" value={APP_VERSION} divider={Platform.OS === 'android'} />
      {Platform.OS === 'android' ? <SettingsItem label="Android 构建号" icon="document" value={String(ANDROID_VERSION_CODE)} /> : null}
    </SettingsGroup>
    <SettingsGroup title="协议与政策">
      <SettingsItem label="用户协议" icon="document" onPress={onTerms} divider={!!onPrivacy} />
      {onPrivacy ? <SettingsItem label="隐私政策" icon="shield" onPress={onPrivacy} /> : null}
    </SettingsGroup>
  </SettingsLayout>;
}
