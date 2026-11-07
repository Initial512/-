/**
 * C2-3-2b.2 原型页：验证 expo-camera 的 PictureRef 直接交给 ExpoPhotoTemp 原生模块，
 * 由 Kotlin 在 <cacheDir>/photo-temp/<sessionId>/ 内受控落盘。
 * 仅在开发构建且 EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE === 'true' 时由 App 挂载；
 * 非该构建由 metro.config.js 别名替换为空桩。
 */
import { CameraView, useCameraPermissions, type PictureRef } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  photoTempModule,
  type PhotoTempDebugWindow,
  type PhotoTempInitializeResult,
  type PhotoTempRecoveryStats,
  type PhotoTempReleaseResult,
  type PhotoTempSaveResult,
} from '../../../modules/photo-temp';
import { isPhotoTempPrototypeEnabled } from './photoTempGate';

type BusyAction = 'capture' | 'release' | 'scan' | 'terminate' | null;

function describeError(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    const code = record.code === undefined ? '' : String(record.code);
    const message = record.message === undefined ? '' : String(record.message);
    if (code || message) return [code, message].filter(Boolean).join(': ');
  }
  return String(error);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function PhotoTempPrototypeScreen() {
  const enabled = isPhotoTempPrototypeEnabled();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [message, setMessage] = useState('');
  const [initialized, setInitialized] = useState<PhotoTempInitializeResult | null>(null);
  const [saved, setSaved] = useState<PhotoTempSaveResult | null>(null);
  const [recovery, setRecovery] = useState<PhotoTempRecoveryStats | null>(null);
  const [releaseResult, setReleaseResult] = useState<PhotoTempReleaseResult | null>(null);

  useEffect(() => {
    if (!enabled || !photoTempModule) return;
    let active = true;
    photoTempModule.initialize()
      .then((result) => {
        if (!active) return;
        setInitialized(result);
        setRecovery(result.recovery);
      })
      .catch((error: unknown) => {
        if (active) setMessage(describeError(error));
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  if (!enabled) return null;

  const moduleAvailable = photoTempModule !== null;
  const cameraGranted = permission?.granted === true;

  const takePhoto = async () => {
    if (!photoTempModule || !cameraRef.current || !cameraReady || busy !== null) return;
    setBusy('capture');
    setMessage('');
    let picture: PictureRef | null = null;
    try {
      picture = await cameraRef.current.takePictureAsync({ pictureRef: true, exif: false, quality: 1 });
      const result = await photoTempModule.savePictureRef(picture, { quality: 1 });
      setSaved(result);
      setMessage('图片已由 Kotlin 保存到专属目录');
    } catch (error) {
      setSaved(null);
      setMessage(describeError(error));
    } finally {
      // PictureRef 持有原生 Bitmap：保存完成或失败后都必须显式释放，避免长时间占用原生内存。
      if (picture) {
        try {
          picture.release();
        } catch {
          // 已释放的引用再次 release 不影响原型结果展示。
        }
      }
      setBusy(null);
    }
  };

  const releaseSaved = async () => {
    if (!photoTempModule || !saved || busy !== null) return;
    setBusy('release');
    setMessage('');
    try {
      const result = await photoTempModule.release(saved.fileId);
      setReleaseResult(result);
      if (result.deleted) setSaved(null);
      setMessage(`release ${result.status}`);
    } catch (error) {
      setMessage(describeError(error));
    } finally {
      setBusy(null);
    }
  };

  const scanStaleSessions = async () => {
    if (!photoTempModule || busy !== null) return;
    setBusy('scan');
    setMessage('');
    try {
      const stats = await photoTempModule.recoverStaleSessions();
      setRecovery(stats);
      setMessage('恢复扫描完成');
    } catch (error) {
      setMessage(describeError(error));
    } finally {
      setBusy(null);
    }
  };

  const terminateInWindow = async (window: PhotoTempDebugWindow) => {
    if (!photoTempModule?.debugTerminateInWindow || busy !== null) return;
    setBusy('terminate');
    setMessage(`窗口 ${window}：即将由原生代码强制终止进程`);
    try {
      await photoTempModule.debugTerminateInWindow(window);
    } catch (error) {
      setMessage(describeError(error));
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>照片临时保存原型</Text>
        <Text style={styles.subtitle}>
          仅开发构建可用。PictureRef 直接进入 Kotlin 保存器，不经过 Expo 默认缓存文件。
        </Text>

        {!moduleAvailable && <Text style={styles.error}>未找到 ExpoPhotoTemp 原生模块（Expo Go 不支持）。</Text>}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. 初始化与恢复</Text>
          {initialized === null && message === '' && <ActivityIndicator color="#7cc4ff" />}
          {initialized && (
            <>
              <Text style={styles.mono}>session: {initialized.sessionId}</Text>
              <Text style={styles.mono}>
                {initialized.created ? '本次进程新建 session' : '复用当前 session'}
              </Text>
            </>
          )}
          {recovery && <RecoveryStatsView stats={recovery} />}
          <ActionButton label="重新扫描过期 session" onPress={scanStaleSessions} disabled={busy !== null} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. 拍摄并保存</Text>
          {!cameraGranted ? (
            <ActionButton label="请求相机权限" onPress={() => { void requestPermission(); }} disabled={busy !== null} />
          ) : (
            <View style={styles.cameraBox}>
              <CameraView
                ref={cameraRef}
                style={styles.camera}
                facing="back"
                onCameraReady={() => setCameraReady(true)}
                onMountError={(event) => setMessage(event.message)}
              />
            </View>
          )}
          <Text style={styles.hint}>{cameraReady ? '相机就绪' : '等待相机就绪'}</Text>
          <ActionButton
            label={busy === 'capture' ? '保存中…' : '拍照并交给 Kotlin 保存'}
            onPress={takePhoto}
            disabled={busy !== null || !cameraGranted || !cameraReady}
          />
        </View>

        {saved && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>3. 保存结果</Text>
            <Image source={{ uri: saved.uri }} style={styles.preview} resizeMode="cover" />
            <Text style={styles.mono}>uri: {saved.uri}</Text>
            <Text style={styles.mono}>尺寸: {saved.width} × {saved.height}</Text>
            <Text style={styles.mono}>大小: {formatBytes(saved.byteSize)}（{saved.byteSize} bytes）</Text>
            <Text style={styles.mono}>fileId: {saved.fileId}</Text>
            <Text style={styles.mono}>格式: {saved.format} / 质量 {saved.qualityPercent}</Text>
            <ActionButton label="释放该文件" onPress={releaseSaved} disabled={busy !== null} />
            {releaseResult && (
              <Text style={styles.mono}>
                release: deleted={String(releaseResult.deleted)} status={releaseResult.status}
              </Text>
            )}
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. 原生进程终止窗口</Text>
          <Text style={styles.hint}>
            以下按钮由 Kotlin 调用 Process.killProcess，真实终止进程；重启后再看恢复扫描结果。
          </Text>
          <ActionButton label="窗口 A：创建文件前终止" onPress={() => { void terminateInWindow('A'); }} disabled={busy !== null} />
          <ActionButton label="窗口 B：.part 写入中终止" onPress={() => { void terminateInWindow('B'); }} disabled={busy !== null} />
          <ActionButton label="窗口 C：rename 后未返回 URI 时终止" onPress={() => { void terminateInWindow('C'); }} disabled={busy !== null} />
        </View>

        {message !== '' && <Text style={styles.message}>{message}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

function RecoveryStatsView({ stats }: { stats: PhotoTempRecoveryStats }) {
  return (
    <View style={styles.stats}>
      <Text style={styles.mono}>扫描 session: {stats.sessionsScanned}</Text>
      <Text style={styles.mono}>清理过期 session: {stats.staleSessionsRemoved}</Text>
      <Text style={styles.mono}>跳过活动 session: {stats.activeSessionsSkipped}</Text>
      <Text style={styles.mono}>跳过未知目录: {stats.unknownEntriesSkipped}</Text>
      <Text style={styles.mono}>清理 .part: {stats.partFilesRemoved}</Text>
      <Text style={styles.mono}>清完整文件: {stats.completeFilesRemoved}</Text>
      <Text style={styles.mono}>清理字节: {formatBytes(stats.bytesRemoved)}</Text>
      <Text style={styles.mono}>失败计数: {stats.failures}</Text>
    </View>
  );
}

function ActionButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, disabled && styles.buttonDisabled, pressed && !disabled && styles.buttonPressed]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0b1520' },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  title: { color: '#f2f7ff', fontSize: 20, fontWeight: '700' },
  subtitle: { color: '#9db2c8', fontSize: 13, lineHeight: 19 },
  section: { backgroundColor: '#132435', borderRadius: 12, padding: 12, gap: 8 },
  sectionTitle: { color: '#eaf3ff', fontSize: 15, fontWeight: '600' },
  cameraBox: { height: 260, borderRadius: 10, overflow: 'hidden', backgroundColor: '#000' },
  camera: { flex: 1 },
  preview: { width: '100%', height: 200, borderRadius: 10, backgroundColor: '#000' },
  mono: { color: '#bcd2e8', fontSize: 12, lineHeight: 17 },
  hint: { color: '#8da3b9', fontSize: 12 },
  message: { color: '#ffd18a', fontSize: 13 },
  error: { color: '#ff9b9b', fontSize: 13 },
  stats: { gap: 2 },
  button: { backgroundColor: '#2b6fb3', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center' },
  buttonDisabled: { backgroundColor: '#3a4c5f' },
  buttonPressed: { backgroundColor: '#3b82cc' },
  buttonText: { color: '#ffffff', fontSize: 13, fontWeight: '600' },
});
