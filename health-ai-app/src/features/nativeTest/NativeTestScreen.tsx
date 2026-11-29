import { useEffect, useRef, useState } from 'react';
import { AppState, Button, ScrollView, Text, View } from 'react-native';
import { createAppDeps } from '../../bootstrap/composition.ts';
import type { AppDeps } from '../../application/deps.ts';
import { runPendingJobs } from '../../application/jobRunner.ts';
import { claimNextJob, createMealWithPhotoAndJob, reserveRequest, startReservedMealRequest } from '../../infrastructure/persistence/mealRepository.ts';
import { createVisionGateway } from '../../application/accounts/visionGateway.ts';
import { nativeApplicationId, readNativeConfiguration } from '../../../modules/native-config/index.ts';

/** Isolated APK only: synthetic task metadata, local gateway mock and synthetic task metadata. */
export function NativeTestScreen() {
  const [status, setStatus] = useState('正在初始化隔离测试');
  const [snapshot, setSnapshot] = useState('');
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const deps = useRef<AppDeps | null>(null);
  const online = useRef(true);
  const alive = useRef(true);
  const requests = useRef(0);
  const run = async (trigger: string) => {
    const d = deps.current; if (!d) return;
    try {
      const result = await runPendingJobs(d, { trigger });
      if (alive.current) { setStatus(`${trigger}: ${JSON.stringify(result)}`); setSnapshot(JSON.stringify(await readNativeConfiguration(), null, 2)); setCount(requests.current); }
    } catch { if (alive.current) setStatus('测试操作失败；真实网络仍被阻断'); }
  };
  useEffect(() => {
    alive.current = true;
    void createAppDeps().then((d) => {
      if (!alive.current) return;
      deps.current = { ...d, isOnline: async () => online.current,
        visionGateway: createVisionGateway(() => 'synthetic-account', async (_path, _body, method) => {
          if (method !== 'GET') throw new Error('隔离诊断只查询既有任务');
          requests.current++;
          return { state: 'succeeded', result: { content: '{"food_items":[],"shared_plate_or_portion_ambiguous":false,"unreliable_image":true,"uncertainty_notes":[]}' } };
        }),
        files: { ...d.files, exists: async () => true },
        prepareImage: async () => ({ base64: 'QUJDRA==', sha256: '0'.repeat(64), width: 1, height: 1 }) };
      void run('app_start');
    }).catch(() => setStatus('初始化失败'));
    let previous = AppState.currentState;
    const sub = AppState.addEventListener('change', (state) => {
      if (previous === 'background' && state === 'active') void run('app_resume');
      previous = state;
    });
    return () => { alive.current = false; sub.remove(); };
  }, []);
  const seed = async (authorized: boolean) => {
    if (!deps.current || busy) return;
    setBusy(true);
    try {
      const d = deps.current; const id = d.newId(); const jobId = `j-${id}`;
      await createMealWithPhotoAndJob(d.db, { clientOpId: id, mealId: id, photoId: `p-${id}`, jobId,
        relativePath: `photos/synthetic-${id}.jpg`, sha256: 'a'.repeat(64), byteSize: 1, width: 1, height: 1,
        captureSource: 'camera', capturedAtUtc: d.now(), tzOffsetMin: 0, statisticsDate: '2026-10-30', promptVersion: 'native-test', now: d.now(),
        consent: authorized ? { keyInstanceId: 'synthetic-account', source: 'new_photo', allowedRequests: 1 } : undefined });
      if (authorized) {
        const job = await claimNextJob(d.db, d.now(), 'synthetic-account', true, undefined, undefined, jobId);
        if (!job || !await reserveRequest(d.db, jobId, 'synthetic-account', d.now(), true, undefined, true, true)
          || await startReservedMealRequest(d.db, jobId, d.now, () => true) !== 'started') throw new Error('模拟提交失败');
      }
      setStatus(`已创建 1 项${authorized ? '合成已授权' : '未知授权'}任务，无真实照片。`);
    } catch { setStatus('创建合成任务失败'); } finally { setBusy(false); }
  };
  return <ScrollView contentContainerStyle={{ padding: 28, paddingTop: 64, gap: 16 }}>
    <Text style={{ fontSize: 24 }}>原生配置隔离测试</Text>
    <Text selectable>{nativeApplicationId}</Text>
    <Text>真实 AI 网络已禁止；仅使用合成任务和内置 Mock。模拟网络状态独立于系统网络。</Text>
    <Text>本次 JS 运行期模拟请求次数：{count}</Text><Text selectable>{status}</Text><Text selectable>{snapshot}</Text>
    <Button title="创建一项合成已授权任务" disabled={busy} onPress={() => { void seed(true); }} />
    <Button title="创建一项未知授权任务" disabled={busy} onPress={() => { void seed(false); }} />
    <Button title="仅读取原生快照" onPress={() => { void readNativeConfiguration().then((s) => setSnapshot(JSON.stringify(s, null, 2))); }} />
    <Button title="检查到期任务（自动门禁）" onPress={() => { void run('due_check'); }} />
    <Button title="模拟断网→恢复（自动门禁）" onPress={() => { online.current = false; online.current = true; void run('network_restored'); }} />
    <View><Text>测试步骤：创建合成任务后由本人调整字体并返回，观察本次模拟请求增量；下一次正常前台恢复再观察。</Text></View>
  </ScrollView>;
}
