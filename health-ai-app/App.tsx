/**
 * M0 技术验证界面（非正式产品 UI）：
 * 1. BYOK Key 输入/替换/删除  2. 拍照或选图 → 落盘 → 入队  3. 真实 DeepSeek 视觉调用与结果
 * 4. 队列状态、取消、重试、删除  5. 日志与 Key 泄露自检
 */
import * as ImagePicker from 'expo-image-picker';
import * as Network from 'expo-network';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  useColorScheme,
  AppState,
  BackHandler,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { AppDeps } from './src/application/deps.ts';
import { runPendingJobs, type RunSummary } from './src/application/jobRunner.ts';
import {
  deleteApiKey,
  deleteMeal,
  saveApiKey,
  scanForKeyLeak,
  startupRecovery,
  type LeakScanResult,
} from './src/application/keyAndMaintenance.ts';
import { submitPhoto, type SubmitPhotoInput } from './src/application/submitPhoto.ts';
import { createAppDeps } from './src/bootstrap/composition.ts';
import { DEEPSEEK_VISION_MODEL } from './src/infrastructure/deepseek/config.ts';
import type { FoodRecognition } from './src/infrastructure/deepseek/foodRecognition.ts';
import { getLogEntries, logger } from './src/infrastructure/logging/logger.ts';
import {
  countMeals,
  getKeyPauseReason,
  listActiveMeals,
  requeueFailedJob,
  type MealListRow,
} from './src/infrastructure/persistence/mealRepository.ts';

import type { DashboardState } from './src/features/dashboard/HomeDashboard.tsx';
import { MoonlightHome } from './src/features/dashboard/MoonlightHome.tsx';
import { MealResultScreen } from './src/features/meals/MealResultScreen.tsx';
import { PhotoDraftSheet } from './src/features/meals/PhotoDraftSheet.tsx';
import { MoonlightProvider } from './src/ui/moonlight/theme.tsx';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadDashboard } from './src/infrastructure/persistence/dashboardRepository.ts';

import { HealthProfileScreen } from './src/features/health/HealthProfileScreen.tsx';
import { loadPlanningState, type PlanningState } from './src/infrastructure/persistence/healthRepository.ts';

const TIMEOUT_CHOICES = [60, 30, 2] as const;

function Button(props: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.button,
        props.danger && styles.buttonDanger,
        (pressed || props.disabled) && styles.buttonDim,
      ]}
    >
      <Text style={styles.buttonText}>{props.label}</Text>
    </Pressable>
  );
}

function fmtTime(ms: number | null): string {
  return ms ? new Date(ms).toLocaleString() : '-';
}

function parseResult(json: string | null): FoodRecognition | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as FoodRecognition;
  } catch {
    return null;
  }
}

export default function App() {
  return <SafeAreaProvider><MoonlightProvider><AppContent /></MoonlightProvider></SafeAreaProvider>;
}

function AppContent() {
  const dark = useColorScheme() === 'dark';
  const [screen, setScreen] = useState<'home' | 'tools' | 'profile' | 'result'>('home');
  const [selectedMealId, setSelectedMealId] = useState<string | null>(null);
  const [planning, setPlanning] = useState<PlanningState | null>(null);
  const [dashboard, setDashboard] = useState<DashboardState>({ kind: 'loading' });
  const refreshVersion = useRef(0);
  const [initAttempt, setInitAttempt] = useState(0);
  const [deps, setDeps] = useState<AppDeps | null>(null);
  const [initError, setInitError] = useState<string | null>(null);

  const [keyInput, setKeyInput] = useState('');
  const [keyStatus, setKeyStatus] = useState<{ hasKey: boolean; masked: string | null }>({ hasKey: false, masked: null });
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  const [pauseReason, setPauseReason] = useState<string | null>(null);

  const [pending, setPending] = useState<SubmitPhotoInput | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);
  const [permMsg, setPermMsg] = useState<string | null>(null);

  const [meals, setMeals] = useState<MealListRow[]>([]);
  const [mealCount, setMealCount] = useState(0);
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<RunSummary | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [jsonMode, setJsonMode] = useState(false);
  const [timeoutSec, setTimeoutSec] = useState<number>(60);
  const [leak, setLeak] = useState<LeakScanResult | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const optsRef = useRef({ jsonMode, timeoutSec });
  useEffect(() => {
    optsRef.current = { jsonMode, timeoutSec };
  }, [jsonMode, timeoutSec]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'tools') { setScreen('home'); return true; }
      if (screen === 'home' && pending && !submitting) { setPending(null); return true; }
      return false; // Profile and result own their nested Back behavior.
    });
    return () => back.remove();
  }, [screen, pending, submitting]);

  const refresh = useCallback(async (d: AppDeps) => {
    const version = ++refreshVersion.current;
    try {
      const planState = await loadPlanningState(d.db, d.now()).catch(() => null);
      const data = await loadDashboard(d.db, d.now(), d.tzOffsetMin());
      const records = await listActiveMeals(d.db);
      const count = await countMeals(d.db);
      const key = await d.keys.status();
      const pause = await getKeyPauseReason(d.db);
      if (version !== refreshVersion.current) return;
      setPlanning(planState);
      setDashboard({ kind: 'ready', data });
      setMeals(records);
      setMealCount(count);
      setKeyStatus(key);
      setPauseReason(pause);
    } catch {
      if (version === refreshVersion.current) { setDashboard({ kind: 'error' }); setPlanning(null); }
      logger.error('dashboard.load_failed', {});
    }
  }, []);

  const runQueue = useCallback(
    async (d: AppDeps, trigger: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      logger.info('queue.run', { trigger });
      try {
        const summary = await runPendingJobs(d, {
          signal: controller.signal,
          jsonMode: optsRef.current.jsonMode,
          timeoutMs: optsRef.current.timeoutSec * 1000,
        });
        setLastRun(summary);
      } catch (e) {
        logger.error('queue.run_crashed', { message: e instanceof Error ? e.message : 'unknown' });
      } finally {
        abortRef.current = null;
        setRunning(false);
        await refresh(d);
      }
    },
    [refresh],
  );

  // 启动：打开数据库 → 迁移 → 一致性修复 → 补做队列
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await createAppDeps();
        if (cancelled) return;
        await startupRecovery(d);
        setDeps(d);
        await refresh(d);
        const planState = await loadPlanningState(d.db, d.now()).catch(() => null);
        if (planState && !planState.profile && !planState.onboardingSeen) setScreen('profile');
        void runQueue(d, 'app_start');
      } catch (e) {
        setInitError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh, runQueue, initAttempt]);

  // 回到前台 / 网络恢复时补做（不依赖后台精确定时）
  useEffect(() => {
    if (!deps) return;
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void runQueue(deps, 'app_resume');
    });
    let wasOnline: boolean | null = null;
    const netSub = Network.addNetworkStateListener((s) => {
      const nowOnline = s.isConnected === true && s.isInternetReachable !== false;
      setOnline(nowOnline);
      if (nowOnline && wasOnline === false) void runQueue(deps, 'network_restored');
      wasOnline = nowOnline;
    });
    Network.getNetworkStateAsync()
      .then((s) => {
        wasOnline = s.isConnected === true && s.isInternetReachable !== false;
        setOnline(wasOnline);
      })
      .catch(() => undefined);
    return () => {
      appSub.remove();
      netSub.remove();
    };
  }, [deps, runQueue]);

  // Observe persisted task transitions/edits and the 04:00 rollover while the home is open.
  useEffect(() => {
    if (!deps) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh(deps);
    }, running ? 2_000 : 30_000);
    return () => clearInterval(timer);
  }, [deps, refresh, running]);

  if (initError) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>本地数据库初始化失败，请重试。</Text>
        <Button label="重试初始化" onPress={() => { setInitError(null); setInitAttempt((n) => n + 1); }} />
      </View>
    );
  }
  if (!deps) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text>正在打开本地数据库…</Text>
      </View>
    );
  }

  const onSaveKey = async () => {
    const r = await saveApiKey(deps, keyInput);
    setKeyInput(''); // 无论成功与否都立即清空输入框
    setKeyMsg(r.ok ? `已保存到系统安全存储（${r.value}）` : r.reason);
    await refresh(deps);
    if (r.ok) void runQueue(deps, 'key_saved');
  };

  const onDeleteKey = async () => {
    await deleteApiKey(deps);
    setKeyMsg('已删除 Key');
    await refresh(deps);
  };

  const pick = async (source: 'camera' | 'library') => {
    setSubmitMsg(null);
    setPermMsg(null);
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        setPermMsg(perm.granted ? null : `未允许使用相机${perm.canAskAgain ? '，可重试授权或从相册选择。' : '，请到系统设置开启，或从相册选择。'}`);
        if (!perm.granted) return;
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
      const res =
        source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = res.canceled ? undefined : res.assets[0];
      if (!asset) { setPermMsg(null); return; }
      // 一次拍照/选图 = 一个 clientOpId；之后无论点多少次“保存”都只会生成一条餐食
      setPending({
        clientOpId: deps.newId(),
        sourceUri: asset.uri,
        captureSource: source,
        width: asset.width ?? null,
        height: asset.height ?? null,
        capturedAtUtc: null,
      });
    } catch (e) {
      setPermMsg(`选择照片失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const onSubmit = async (times: number) => {
    if (!pending) return;
    setSubmitting(true);
    try {
      const results = await Promise.all(Array.from({ length: times }, () => submitPhoto(deps, pending)));
      const created = results.filter((r) => r.created).length;
      setSubmitMsg(screen === 'home' ? (created ? '照片已保存在本机，识别完成后自动更新。' : '这张照片已经保存。')
        : `提交 ${times} 次 → 新建 ${created} 条，其余判为重复（mealId ${results[0]?.mealId.slice(0, 8)}）`);
      if (screen === 'home') setPending(null);
      await refresh(deps);
      if (screen === 'home' && results[0]?.mealId) {
        setSelectedMealId(results[0].mealId);
        setScreen('result');
        setPermMsg(null);
        setSubmitMsg(null);
      }
      void runQueue(deps, 'submitted');
    } catch (e) {
      setSubmitMsg(`保存失败：${e instanceof Error ? e.message : String(e)}`);
    } finally { setSubmitting(false); }
  };

  const onLeakScan = async () => {
    setLeak(await scanForKeyLeak(deps));
  };

  const onDeleteFromHome = (id: string) => {
    Alert.alert('删除这条饮食记录？', '记录及关联照片将被删除。', [
      { text: '保留', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => {
        void (async () => {
          try { await deleteMeal(deps, id); await refresh(deps); if (selectedMealId === id) { setSelectedMealId(null); setScreen('home'); } }
          catch { Alert.alert('删除失败', '请重试，或在 AI 与诊断中检查记录状态。'); await refresh(deps); }
        })();
      } },
    ]);
  };

  const photoComposer = <View style={{ gap: 10 }}>
    {screen === 'home' && permMsg ? <Text style={styles.notice}>{permMsg}</Text> : null}
    {pending ? <View style={{ gap: 10 }}>
      <Image source={{ uri: pending.sourceUri }} style={styles.preview} accessibilityLabel="待保存的照片预览" />
      <View style={styles.row}>
        <Button label={submitting ? '正在保存…' : '保存并识别'} onPress={() => { void onSubmit(1); }} disabled={submitting} />
        {screen === 'tools' ? <Button label="并发提交×2（连点测试）" onPress={() => { void onSubmit(2); }} disabled={submitting} /> : null}
        <Button label="取消选图" onPress={() => setPending(null)} disabled={submitting} />
      </View>
    </View> : null}
    {submitMsg ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{submitMsg}</Text> : null}
  </View>;

  const openMeal = (id: string) => { setSelectedMealId(id); setScreen('result'); };
  if (screen === 'home') return <>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <MoonlightHome state={dashboard} online={online} hasKey={keyStatus.hasKey} pauseReason={pauseReason}
      toUri={deps.files.toUri} planning={planning} onCamera={() => { void pick('camera'); }} onLibrary={() => { void pick('library'); }}
      onProfile={() => setScreen('profile')} onTools={() => setScreen('tools')} onRefresh={() => { void refresh(deps); }}
      onOpenMeal={openMeal} composer={null} hasComposer={false} />
    <PhotoDraftSheet uri={pending?.sourceUri ?? null} permissionMessage={permMsg} message={submitMsg} saving={submitting}
      onSave={() => { void onSubmit(1); }} onLibrary={() => { void pick('library'); }}
      onClose={() => { setPending(null); setPermMsg(null); setSubmitMsg(null); }} />
  </>;

  if (screen === 'result' && selectedMealId) {
    const meal = dashboard.kind === 'ready' ? dashboard.data.meals.find(m => m.id === selectedMealId) ?? null : null;
    const record = meals.find(m => m.meal_id === selectedMealId) ?? null;
    const path = meal?.photoPath ?? (record?.photo_status === 'local_saved' ? record.relative_path : null);
    return <><StatusBar style={dark ? 'light' : 'dark'} />
      <MealResultScreen key={selectedMealId} meal={meal} record={record} refreshingError={dashboard.kind === 'error'}
        hasKey={keyStatus.hasKey} pauseReason={pauseReason} running={running} photoUri={path ? deps.files.toUri(path) : null}
        onBack={() => { setScreen('home'); void refresh(deps); }} onRefresh={() => { void refresh(deps); }}
        onTools={() => setScreen('tools')} onRetake={() => { setScreen('home'); void pick('camera'); }}
        onDelete={() => onDeleteFromHome(selectedMealId)}
        onRetry={async () => {
          if (!record || running) return;
          const requeued = await requeueFailedJob(deps.db, record.job_id, deps.now());
          await refresh(deps);
          if (requeued) void runQueue(deps, 'manual');
        }} />
    </>;
  }

  return (
    <ScrollView style={{ backgroundColor: screen !== 'tools' ? (dark ? '#142A23' : '#F3F7F2') : '#FFFFFF' }}
      contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <StatusBar style={screen !== 'tools' && dark ? 'light' : 'dark'} />
      {screen === 'profile' ? <HealthProfileScreen db={deps.db} now={deps.now} newId={deps.newId}
        onExit={async () => { await refresh(deps); setScreen('home'); }} /> : null}
      {screen === 'tools' ? <>
      <Button label="返回首页" onPress={() => { setScreen('home'); void refresh(deps); }} />
      <Text style={styles.title}>AI 与诊断 · M0 工具</Text>
      <Text style={styles.muted}>
        模型 {DEEPSEEK_VISION_MODEL} · Android API {String(Platform.Version)} · 网络{' '}
        {online === null ? '未知' : online ? '在线' : '离线'} · 本地餐食总数（含已删除）{mealCount}
      </Text>
      <Text style={styles.notice}>
        拍照识别时，照片会由本机直接发送到 DeepSeek，产生的调用费用由你的 DeepSeek 账户承担。本 App 不设自有服务器。
      </Text>

      <Text style={styles.h2}>1. DeepSeek API Key</Text>
      <Text>{keyStatus.hasKey ? `已保存 ${keyStatus.masked}` : '尚未保存 Key'}</Text>
      {pauseReason ? <Text style={styles.error}>自动识别已暂停：{pauseReason}（请替换 Key 或充值后重新保存）</Text> : null}
      <TextInput
        style={styles.input}
        value={keyInput}
        onChangeText={setKeyInput}
        placeholder={keyStatus.hasKey ? '输入新 Key 以替换' : '粘贴你的 DeepSeek API Key'}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        textContentType="password"
        accessibilityLabel="DeepSeek API Key 输入框"
      />
      <View style={styles.row}>
        <Button label={keyStatus.hasKey ? '替换 Key' : '保存 Key'} onPress={onSaveKey} disabled={!keyInput} />
        <Button label="删除 Key" onPress={onDeleteKey} disabled={!keyStatus.hasKey} danger />
      </View>
      {keyMsg ? <Text style={styles.muted}>{keyMsg}</Text> : null}

      <Text style={styles.h2}>2. 选择一张非敏感的餐食照片</Text>
      <View style={styles.row}>
        <Button label="拍照" onPress={() => pick('camera')} />
        <Button label="从相册选择" onPress={() => pick('library')} />
      </View>
      {permMsg ? <Text style={styles.muted}>{permMsg}</Text> : null}
      </> : null}
      {screen === 'tools' ? photoComposer : null}

      {screen === 'tools' ? <>
      <Text style={styles.h2}>3. 识别队列</Text>
      <View style={styles.rowCenter}>
        <Text>JSON 模式 (response_format)</Text>
        <Switch value={jsonMode} onValueChange={setJsonMode} accessibilityLabel="切换 JSON 模式" />
      </View>
      <View style={styles.row}>
        {TIMEOUT_CHOICES.map((t) => (
          <Button key={t} label={`${timeoutSec === t ? '✓ ' : ''}超时 ${t}s`} onPress={() => setTimeoutSec(t)} />
        ))}
      </View>
      <View style={styles.row}>
        <Button label={running ? '处理中…' : '立即处理队列'} onPress={() => runQueue(deps, 'manual')} disabled={running} />
        <Button label="取消当前请求" onPress={() => abortRef.current?.abort()} disabled={!running} danger />
      </View>
      {lastRun ? (
        <Text style={styles.muted}>
          上次运行：{lastRun.stopReason}，处理 {lastRun.processed}，成功 {lastRun.completed}，失败 {lastRun.failed}，丢弃{' '}
          {lastRun.discarded}
        </Text>
      ) : null}

      {meals.map((m) => {
        const result = parseResult(m.result_json);
        return (
          <View key={m.meal_id} style={styles.card}>
            <Image source={{ uri: deps.files.toUri(m.relative_path) }} style={styles.thumb} accessibilityLabel="餐食照片" />
            <Text selectable>
              餐食 {m.meal_id.slice(0, 8)} · 统计日 {m.statistics_date} · 状态 {m.meal_status} · rev {m.revision}
            </Text>
            <Text selectable>
              任务 {m.job_state} · 尝试 {m.attempts} · 下次 {fmtTime(m.next_attempt_at)} · 照片 {m.photo_status} (
              {Math.round(m.byte_size / 1024)} KB)
            </Text>
            {m.last_error_class ? (
              <Text selectable style={styles.error}>
                错误 {m.last_error_class} · HTTP {m.last_http_status ?? '-'} · {m.last_error_message}
              </Text>
            ) : null}
            {m.total_tokens !== null || m.latency_ms !== null ? (
              <Text selectable style={styles.muted}>
                model {m.model ?? '-'} · finish {m.finish_reason ?? '-'} · tokens {m.prompt_tokens ?? '-'}/
                {m.completion_tokens ?? '-'}/{m.total_tokens ?? '-'} · {m.latency_ms ?? '-'} ms
              </Text>
            ) : null}
            {result ? (
              <View>
                <Text style={styles.ok}>
                  真实模型识别结果（仅食物与份量线索，未计算热量）{result.unreliable_image ? ' · 模型判定图片不可靠' : ''}
                </Text>
                {result.food_items.map((f, i) => (
                  <Text key={i} selectable>
                    · {f.display_name} 约 {f.estimated_portion_g}g（{f.portion_lower_g}–{f.portion_upper_g}g）
                    {f.needs_user_confirmation ? ' [需确认]' : ''}
                  </Text>
                ))}
                {result.uncertainty_notes.length ? (
                  <Text style={styles.muted}>不确定性：{result.uncertainty_notes.join('；')}</Text>
                ) : null}
              </View>
            ) : null}
            {m.raw_content_excerpt ? (
              <Text selectable style={styles.mono}>
                模型原文（解析失败）：{m.raw_content_excerpt}
              </Text>
            ) : null}
            <View style={styles.row}>
              {m.job_state === 'failed_final' ? (
                <Button
                  label="重新排队"
                  onPress={async () => {
                    await requeueFailedJob(deps.db, m.job_id, deps.now());
                    await refresh(deps);
                  }}
                />
              ) : null}
              <Button
                label="删除餐食"
                danger
                onPress={async () => {
                  await deleteMeal(deps, m.meal_id);
                  await refresh(deps);
                }}
              />
              {__DEV__ ? (
                <Button
                  label="调试：删除照片文件"
                  danger
                  onPress={async () => {
                    await deps.files.remove(m.relative_path);
                    logger.warn('debug.photo_file_removed', { mealId: m.meal_id });
                    await refresh(deps);
                  }}
                />
              ) : null}
            </View>
          </View>
        );
      })}

      <Text style={styles.h2}>4. 安全自检与日志</Text>
      <View style={styles.row}>
        <Button label="Key 泄露自检" onPress={onLeakScan} disabled={!keyStatus.hasKey} />
        <Button label={showLogs ? '隐藏日志' : '查看日志'} onPress={() => setShowLogs((v) => !v)} />
      </View>
      {leak ? (
        <Text selectable style={leak.hits.length ? styles.error : styles.ok}>
          扫描 {leak.scannedTables} 张表、{leak.scannedLogEntries} 条日志：
          {leak.hits.length ? `发现 Key 原文于 ${leak.hits.join(', ')}` : '未发现 Key 原文'}
        </Text>
      ) : null}
      {showLogs
        ? getLogEntries()
            .slice(-80)
            .map((e, i) => (
              <Text key={i} selectable style={styles.mono}>
                {new Date(e.at).toISOString()} [{e.level}] {e.event} {e.detail ?? ''}
              </Text>
            ))
        : null}
      </> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, paddingTop: 56, paddingBottom: 48, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 22, fontWeight: '700' },
  h2: { fontSize: 17, fontWeight: '600', marginTop: 16 },
  muted: { color: '#555' },
  notice: { color: '#7a4b00', backgroundColor: '#fff4e0', padding: 8, borderRadius: 6 },
  error: { color: '#b00020' },
  ok: { color: '#1b5e20' },
  mono: { fontFamily: Platform.select({ android: 'monospace', default: 'Courier' }), fontSize: 11 },
  input: { borderWidth: 1, borderColor: '#888', borderRadius: 6, padding: 10, minHeight: 48 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: {
    backgroundColor: '#1565c0',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 6,
    minHeight: 48,
    justifyContent: 'center',
  },
  buttonDanger: { backgroundColor: '#b00020' },
  buttonDim: { opacity: 0.5 },
  buttonText: { color: '#fff', fontWeight: '600' },
  preview: { width: '100%', height: 220, resizeMode: 'contain', backgroundColor: '#eee' },
  thumb: { width: 96, height: 96, borderRadius: 6, backgroundColor: '#eee' },
  card: { borderWidth: 1, borderColor: '#ddd', borderRadius: 8, padding: 10, gap: 4 },
});
