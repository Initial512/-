import { useState } from 'react';
import { Image, Platform, StyleSheet, Switch, Text, View } from 'react-native';
import type { AppDeps } from '../../application/deps.ts';
import type { RunSummary } from '../../application/jobRunner.ts';
import { deleteMeal } from '../../application/keyAndMaintenance.ts';
import { isInternalBuild, runInternalOnly } from '../../config/featureFlags.ts';
import { DEEPSEEK_VISION_MODEL } from '../../infrastructure/deepseek/config.ts';
import { getLogEntries, logger } from '../../infrastructure/logging/logger.ts';
import { requeueFailedJob, type MealListRow } from '../../infrastructure/persistence/mealRepository.ts';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

export const TIMEOUT_CHOICES = [60, 30, 2] as const;

/**
 * 内部诊断（W1-14）：原 M0「工具」页里只给开发和 TRAE 用的部分。
 * 只有 EXPO_PUBLIC_INTERNAL_BUILD === "true" 的 development 构建能进入；
 * 危险操作（删除照片文件、并发提交）在执行时再判断一次，正式版里即使被调用也不执行。
 */
export function InternalDiagnosticsScreen(p: {
  deps: AppDeps; meals: MealListRow[]; mealCount: number; online: boolean | null; running: boolean; lastRun: RunSummary | null;
  jsonMode: boolean; setJsonMode: (v: boolean) => void; timeoutSec: number; setTimeoutSec: (v: number) => void;
  pendingUri: string | null; submitting: boolean; submitMsg: string | null;
  onRunQueue: () => void; onCancelRun: () => void; onRefresh: () => void; onBack: () => void; onPick: () => void; onSubmitTimes: (n: number) => void;
}) {
  const t = useTextStyles();
  const { colors } = useMoonlight();
  const [showLogs, setShowLogs] = useState(false);
  const internal = isInternalBuild();
  const blocked = () => logger.warn('internal.blocked');
  const mono = { fontFamily: Platform.select({ android: 'monospace', default: 'Courier' }), fontSize: 11, color: colors.ink };
  if (!internal) return <PageScaffold title="内部诊断" onBack={p.onBack}><Text style={t.body}>正式版没有内部诊断。</Text></PageScaffold>;
  return <PageScaffold title="内部诊断" onBack={p.onBack}>
    <Text style={t.note}>只在内部测试版显示。模型 {DEEPSEEK_VISION_MODEL} · Android API {String(Platform.Version)} · 网络 {p.online === null ? '未知' : p.online ? '在线' : '离线'} · 本地餐食总数（含已删除）{p.mealCount}</Text>
    <View style={s.row}><Text style={[t.body, { flex: 1 }]}>JSON 模式 (response_format)</Text><Switch value={p.jsonMode} onValueChange={p.setJsonMode} accessibilityLabel="切换 JSON 模式" /></View>
    <View style={s.wrap}>{TIMEOUT_CHOICES.map((sec) => <PillButton key={sec} label={`${p.timeoutSec === sec ? '✓ ' : ''}超时 ${sec}s`} onPress={() => p.setTimeoutSec(sec)} />)}</View>
    <View style={s.wrap}>
      <PillButton label={p.running ? '处理中…' : '立即处理队列'} disabled={p.running} onPress={p.onRunQueue} />
      <PillButton variant="danger" label="取消当前请求" disabled={!p.running} onPress={p.onCancelRun} />
    </View>
    {p.lastRun ? <Text style={t.note}>上次运行：{p.lastRun.stopReason}，处理 {p.lastRun.processed}，成功 {p.lastRun.completed}，失败 {p.lastRun.failed}，丢弃 {p.lastRun.discarded}</Text> : null}
    <View style={s.wrap}>
      <PillButton label="从相册选一张（并发测试用）" disabled={p.submitting} onPress={p.onPick} />
      {p.pendingUri ? <PillButton variant="danger" label="并发提交×2（连点测试）" disabled={p.submitting} onPress={() => runInternalOnly(isInternalBuild(), () => p.onSubmitTimes(2), blocked)} /> : null}
    </View>
    {p.pendingUri ? <Image source={{ uri: p.pendingUri }} style={s.preview} accessibilityLabel="待提交的测试照片" /> : null}
    {p.submitMsg ? <Text style={t.note}>{p.submitMsg}</Text> : null}
    {p.meals.map((m) => <View key={m.meal_id} style={[s.card, { borderColor: colors.rule }]}>
      <Text selectable style={mono}>餐食 {m.meal_id.slice(0, 8)} · 统计日 {m.statistics_date} · 状态 {m.meal_status} · rev {m.revision}</Text>
      <Text selectable style={mono}>任务 {m.job_state} · 尝试 {m.attempts} · 照片 {m.photo_status} ({Math.round(m.byte_size / 1024)} KB)</Text>
      {m.last_error_class ? <Text selectable style={[mono, { color: colors.error }]}>错误 {m.last_error_class} · HTTP {m.last_http_status ?? '-'} · {m.last_error_message}</Text> : null}
      {m.total_tokens !== null || m.latency_ms !== null ? <Text selectable style={mono}>model {m.model ?? '-'} · finish {m.finish_reason ?? '-'} · tokens {m.prompt_tokens ?? '-'}/{m.completion_tokens ?? '-'}/{m.total_tokens ?? '-'} · {m.latency_ms ?? '-'} ms</Text> : null}
      {m.raw_content_excerpt ? <Text selectable style={mono}>模型原文（解析失败）：{m.raw_content_excerpt}</Text> : null}
      <View style={s.wrap}>
        {m.job_state === 'failed_final' ? <PillButton label="重新排队" onPress={() => { void requeueFailedJob(p.deps.db, m.job_id, p.deps.now()).then(p.onRefresh); }} /> : null}
        <PillButton variant="danger" label="调试：删除照片文件" onPress={() => runInternalOnly(isInternalBuild(), () => {
          void p.deps.files.remove(m.relative_path).then(() => { logger.warn('debug.photo_file_removed', { mealId: m.meal_id }); p.onRefresh(); });
        }, blocked)} />
        <PillButton variant="danger" label="删除餐食" onPress={() => { void deleteMeal(p.deps, m.meal_id).then(p.onRefresh); }} />
      </View>
    </View>)}
    <PillButton label={showLogs ? '隐藏日志' : '查看日志'} onPress={() => setShowLogs((v) => !v)} />
    {showLogs ? getLogEntries().slice(-80).map((e, i) => <Text key={i} selectable style={mono}>{new Date(e.at).toISOString()} [{e.level}] {e.event} {e.detail ?? ''}</Text>) : null}
  </PageScaffold>;
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 6 }, preview: { width: '100%', height: 200, resizeMode: 'contain' },
});
