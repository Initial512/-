import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { AppDeps } from '../../application/deps.ts';
import { confirmKeySetup, keyFailureText, prepareKeySetup, prepareRetest, readKeyStatus, resolveAuthorizedQueueResume, retestSavedKey, type KeyStatusKind, type ResumableAuthorizedJobs } from '../../application/keySetup.ts';
import { deleteApiKey, scanForKeyLeak } from '../../application/keyAndMaintenance.ts';
import type { ErrorClass } from '../../domain/jobs/jobPolicy.ts';
import { AnimatedCheck } from '../../ui/qingshi/premium/index.ts';
import { Callout, ConfirmDialog, PageScaffold, Panel, PillButton, SectionTitle, SettingsRow, StatusTag, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { colors as qingshi } from '../../ui/qingshi/index.tsx';
import { keyOutcomeNotice, shouldShowKeyStatusCallout } from './keyNotice.ts';

type KeyState = Awaited<ReturnType<typeof readKeyStatus>>;
type Dialog = { kind: 'test'; input: string; pending: number; replacing: boolean }
  | { kind: 'retest'; pending: number; resumable: ResumableAuthorizedJobs }
  | { kind: 'resume'; resumable: ResumableAuthorizedJobs }
  | { kind: 'delete' } | null;

/**
 * M2 AI 与 Key（W1-11）。Key 费用安全是 P0：
 * 确认前不发请求、不启动队列；取消什么都不发；测试失败不算已验证；替换失败保留原 Key；连点只测一次。
 */
export function AiKeyScreen({ deps, failedCount, onBack, onPrivacy, onChanged }: {
  deps: AppDeps; failedCount: number; onBack: () => void; onPrivacy: () => void; onStartQueue?: () => void; onChanged: () => void;
}) {
  const t = useTextStyles();
  const { colors } = useMoonlight();
  const [status, setStatus] = useState<KeyState | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [pending, setPending] = useState(0);
  const [resumable, setResumable] = useState<ResumableAuthorizedJobs>({ taskCount: 0, remainingRequests: 0 });
  const [input, setInput] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'normal' | 'warn' | 'error' } | null>(null);
  const [lastFailure, setLastFailure] = useState<ErrorClass | null>(null);
  const [leak, setLeak] = useState<string | null>(null);
  const tapLock = useRef(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => { setStatus(null); setStatusError(false); setTick((n) => n + 1); }, []);
  useEffect(() => {
    let active = true;
    void Promise.all([readKeyStatus(deps), prepareRetest(deps)])
      .then(([s, p]) => { if (active) { setStatus(s); setPending(p.pending); setResumable(p.resumable); } })
      .catch(() => { if (active) setStatusError(true); });
    return () => { active = false; };
  }, [deps, tick]);

  // 第一步：本地校验 + 查真实排队数量，然后弹确认框。不发请求。
  const askTest = async () => {
    if (tapLock.current || busy) return;
    tapLock.current = true;
    try {
      setMessage(null);
      const p = await prepareKeySetup(deps, input);
      if (!p.ok) { setMessage({ text: p.reason, tone: 'error' }); return; }
      setDialog({ kind: 'test', input, pending: p.pending, replacing: p.replacing });
    } catch { setMessage({ text: '无法读取 AI 状态，请重试。', tone: 'error' }); } finally { tapLock.current = false; }
  };
  const askRetest = async () => {
    if (tapLock.current || busy) return;
    tapLock.current = true;
    try { setMessage(null); const p = await prepareRetest(deps); setDialog({ kind: 'retest', pending: p.pending, resumable: p.resumable }); }
    catch { setMessage({ text: '无法读取 AI 状态，请重试。', tone: 'error' }); } finally { tapLock.current = false; }
  };
  // 第二步：用户点了「同意并测试」
  const agree = async () => {
    if (!dialog || busy || (dialog.kind !== 'test' && dialog.kind !== 'retest')) return;
    setBusy(true);
    let followUp: Dialog = null;
    try {
      const n = dialog.pending;
      const outcome = dialog.kind === 'test' ? await confirmKeySetup(deps, dialog.input, { agreed: true }) : await retestSavedKey(deps, { agreed: true });
      const operation = dialog.kind === 'retest' ? 'retest' : dialog.replacing ? 'replace' : 'test';
      if (outcome.kind !== 'busy') { setInput(''); setReplacing(false); }
      setLastFailure('errorClass' in outcome ? outcome.errorClass : null);
      setMessage(keyOutcomeNotice(outcome, n, operation));
      reload();
      onChanged();
      if (outcome.kind === 'verified' && outcome.resumable) {
        followUp = { kind: 'resume', resumable: outcome.resumable };
        setMessage({ text: 'Key 测试成功。请解除识别暂停。已有照片可从餐食记录手动启动。', tone: 'warn' });
      }
    } catch {
      setMessage({ text: '测试没有完成，请重试。', tone: 'error' });
    } finally { setBusy(false); setDialog(followUp); }
  };
  const deferResume = () => {
    void resolveAuthorizedQueueResume(deps, 'later').then((r) => { if (r.kind === 'deferred') setDialog(null); }).catch(() => { setDialog(null); setMessage({ text: '无法保持任务暂停，请重新读取状态后重试。', tone: 'error' }); });
  };
  const continueAuthorizedQueue = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await resolveAuthorizedQueueResume(deps, 'continue');
      if (result.kind === 'resumed') {
        setMessage({ text: result.resumable.taskCount
          ? `已解除识别暂停。请打开餐食手动启动。`
          : '没有仍可处理的已授权任务。', tone: 'normal' });
        reload(); onChanged();
      } else {
        setMessage({ text: '当前没有可恢复的已授权任务，请重新读取状态。', tone: 'warn' });
        reload();
      }
    } catch { setMessage({ text: '无法恢复已授权任务，请重试。', tone: 'error' }); }
    finally { setBusy(false); setDialog(null); }
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try { await deleteApiKey(deps); setMessage({ text: '已删除 Key。已有记录都保留。', tone: 'normal' }); reload(); onChanged(); }
    catch { setMessage({ text: '删除 Key 失败，请重试。', tone: 'error' }); }
    finally { setBusy(false); setDialog(null); }
  };
  const kind: KeyStatusKind = status?.kind ?? 'none';
  const showInput = kind === 'none' || replacing;
  const tag = kind === 'verified' ? <StatusTag tone="ok" label="已验证" /> : kind === 'awaiting_resume' ? <StatusTag tone="warn" label="已验证，等待确认" /> : kind === 'none' ? null
    : <StatusTag tone="warn" label={kind === 'paused' ? '已暂停' : kind === 'legacy' ? '未测试' : '未验证'} />;
  const testDialog = dialog?.kind === 'test' || dialog?.kind === 'retest' ? dialog : null;
  if (!status) return <PageScaffold title="AI 与 Key" onBack={onBack}>
    <Text style={t.note}>{statusError ? 'AI 状态读取失败。' : '正在读取 AI 状态…'}</Text>
    {statusError ? <PillButton label="重新读取" onPress={reload} /> : null}
  </PageScaffold>;
  return <PageScaffold title="AI 与 Key" onBack={onBack}>
    <SectionTitle>DeepSeek API Key</SectionTitle>
    {kind !== 'none' && status ? <Panel>
      {/* 状态行：左侧圆标（验证通过画勾，否则钥匙），中间脱敏 Key 与验证时间，右侧状态标签。 */}
      <View style={k.status} accessible accessibilityLabel={`当前 Key ${status.masked ?? ''}，${kind === 'verified' || kind === 'awaiting_resume' ? '已验证' : '未验证'}`}>
        <View style={k.badge}>{kind === 'verified' ? <AnimatedCheck size={22} play={kind === 'verified'} /> : <Icon name="key" color={colors.ink} size={20} />}</View>
        <View style={k.flex}>
          <Text style={k.masked}>{status.masked}</Text>
          {(kind === 'verified' || kind === 'awaiting_resume') && status.verifiedAt ? <Text style={k.meta}>{new Date(status.verifiedAt).toLocaleString()} 测试成功</Text> : null}
        </View>
        {tag}
      </View>
      {/* 替换 / 删除是对这把 Key 的操作，收进同一张卡；破坏性的删除放最后、只用错误色。 */}
      {!replacing ? <>
        <SettingsRow label="替换 Key" icon="pencil" disabled={busy} onPress={() => { setMessage(null); setReplacing(true); }} />
        <SettingsRow label="删除 Key" icon="trash" danger last disabled={busy} onPress={() => setDialog({ kind: 'delete' })} />
      </> : null}
    </Panel> : null}
    {shouldShowKeyStatusCallout(message !== null) && kind === 'unverified' ? <Callout tone="warn" title={`测试没有成功${lastFailure ? `：${keyFailureText(lastFailure)}` : ''}。`}
      body={`Key 已保存，但还没用真实请求验证。${pending ? `排队的 ${pending} 张照片不会开始识别。` : ''}`} /> : null}
    {shouldShowKeyStatusCallout(message !== null) && kind === 'paused' ? <Callout tone="warn" title="识别已暂停。" body={`原因：${keyFailureText((status?.pauseReason ?? 'unknown') as ErrorClass)}。请重新测试，或替换 Key。`} /> : null}
    {kind === 'awaiting_resume' ? <Callout tone="warn" title="Key 已验证，请解除识别暂停。"
      body={`有 ${resumable.taskCount} 条旧任务仍保存在本机。`} /> : null}
    {message ? <View accessibilityLiveRegion="polite"><Callout tone={message.tone} body={message.text} /></View> : null}
    {showInput ? <View style={{ gap: 10 }}>
      {replacing ? <Text style={t.note}>新的 API Key</Text> : null}
      <TextInput value={input} onChangeText={setInput} placeholder="粘贴你的 API Key" placeholderTextColor={colors.muted}
        secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" textContentType="password"
        accessibilityLabel="DeepSeek API Key 输入框" editable={!busy} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={[k.input, { borderColor: focused ? colors.focus : qingshi.control, color: colors.ink }]} />
      {pending ? <Text style={[t.note, { color: colors.warning }]}>有 {pending} 张照片待识别。测试 Key 不会授权这些照片。</Text> : null}
      <PillButton variant="primary" label="测试并保存" disabled={!input.trim()} busy={busy} onPress={() => { void askTest(); }} />
      {replacing ? <PillButton variant="text" label="取消替换" disabled={busy} onPress={() => { setReplacing(false); setInput(''); }} /> : null}
    </View> : kind !== 'verified' ? <View style={{ gap: 12 }}>
      <PillButton variant="primary" label={kind === 'legacy' ? '测试 Key' : '重新测试'} busy={busy} onPress={() => { void askRetest(); }} />
      {kind === 'awaiting_resume' ? <PillButton variant="primary" label={resumable.taskCount ? `解除识别暂停` : '解除识别等待'} busy={busy}
        onPress={() => setDialog({ kind: 'resume', resumable })} /> : null}
    </View> : null}
    <View style={{ height: 8 }} />
    <SectionTitle>调用与任务</SectionTitle>
    <Panel>
      <SettingsRow label={`识别未完成 ${failedCount} 条`} detail={failedCount ? '在饮食记录里打开那一餐，可以重试或重拍' : null} />
      <SettingsRow label="Key 安全自检" detail={leak} onPress={kind === 'none' ? undefined : () => { void scanForKeyLeak(deps).then((r) => setLeak(!r ? '还没有保存 Key' : r.hits.length ? `发现 Key 原文：${r.hits.length} 处，请删除 Key 后重新保存` : `已检查 ${r.scannedTables} 张表和 ${r.scannedLogEntries} 条日志，没有发现 Key 原文`)).catch(() => { setLeak('安全自检失败，请重试。'); setMessage({ text: 'Key 安全自检失败，请重试。', tone: 'error' }); }); }} />
      <SettingsRow label="隐私说明" onPress={onPrivacy} last />
    </Panel>
    <ConfirmDialog visible={!!testDialog} busy={busy}
      title="测试这个 Key？"
      paragraphs={[
        '先用一张内置测试图调用一次 DeepSeek。这次测试也可能产生费用。',
        'Key 验证后，主动选图、拍照或点击识别将发送照片，可能产生费用。',
        testDialog?.pending ? `${testDialog.pending} 张待识别照片不会因此获得费用授权；请在各餐食详情中确认。` : null,
        testDialog?.kind === 'retest' && testDialog.resumable.taskCount > 0
          ? `另外有 ${testDialog.resumable.taskCount} 条此前已授权的任务，剩余授权最多 ${testDialog.resumable.remainingRequests} 次请求。Key 测试本身不会启动它们；测试成功后会再次单独询问是否继续，继续后可能产生额外费用。` : null,
        testDialog?.kind === 'test' ? `选「取消」不会发出任何请求，${testDialog.replacing ? '原来的 Key 不变' : 'Key 不保存'}，照片继续排队。` : '选「取消」不会发出任何请求，照片继续排队。',
      ]}
      cancelLabel="取消" confirmLabel="同意并测试" onCancel={() => setDialog(null)} onConfirm={() => { void agree(); }} />
    <ConfirmDialog visible={dialog?.kind === 'resume'} busy={busy}
      title="解除识别暂停？"
      paragraphs={[
        `Key 测试成功。你之前单独授权的 ${dialog?.kind === 'resume' ? dialog.resumable.taskCount : 0} 条任务仍暂停。`,
        dialog?.kind === 'resume' ? `解除暂停后，已有照片仍需从餐食记录手动启动。` : null,
        '稍后会保持队列暂停；你可以回到此页再单独确认。',
      ]}
      cancelLabel="稍后" confirmLabel="解除暂停" onCancel={deferResume} onConfirm={() => { void continueAuthorizedQueue(); }} />
    <ConfirmDialog visible={dialog?.kind === 'delete'} busy={busy} destructive title="删除这个 Key？"
      paragraphs={['删除后不再识别新照片，排队的照片继续留在本机。已有记录都保留。', '选「保留」什么都不会改变。']}
      cancelLabel="保留" confirmLabel="删除" onCancel={() => setDialog(null)} onConfirm={() => { void remove(); }} />
  </PageScaffold>;
}

const k = StyleSheet.create({
  flex: { flex: 1 },
  status: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: qingshi.border },
  badge: { width: 40, height: 40, borderRadius: 20, backgroundColor: qingshi.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  masked: { color: qingshi.text, fontSize: 16, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: 0.3 },
  meta: { color: qingshi.muted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  // 输入框白底 + 控件描边，聚焦时换成焦点色；不再是浅蓝底（看起来像不可编辑）。
  input: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, backgroundColor: '#FFFFFF', paddingHorizontal: 16, fontSize: 16 },
});
