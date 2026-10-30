import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { AppDeps } from '../../application/deps.ts';
import { confirmKeySetup, keyFailureText, prepareKeySetup, prepareRetest, readKeyStatus, retestSavedKey, type KeySetupOutcome, type KeyStatusKind } from '../../application/keySetup.ts';
import { deleteApiKey, scanForKeyLeak } from '../../application/keyAndMaintenance.ts';
import type { ErrorClass } from '../../domain/jobs/jobPolicy.ts';
import { Callout, ConfirmDialog, PageScaffold, Panel, PillButton, SectionTitle, SettingsRow, StatusTag, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

type KeyState = Awaited<ReturnType<typeof readKeyStatus>>;
type Dialog = { kind: 'test'; input: string; pending: number; replacing: boolean } | { kind: 'retest'; pending: number } | { kind: 'delete' } | null;

/**
 * M2 AI 与 Key（W1-11）。Key 费用安全是 P0：
 * 确认前不发请求、不启动队列；取消什么都不发；测试失败不算已验证；替换失败保留原 Key；连点只测一次。
 */
export function AiKeyScreen({ deps, failedCount, onBack, onPrivacy, onStartQueue, onChanged }: {
  deps: AppDeps; failedCount: number; onBack: () => void; onPrivacy: () => void; onStartQueue: () => void; onChanged: () => void;
}) {
  const t = useTextStyles();
  const { colors } = useMoonlight();
  const [status, setStatus] = useState<KeyState | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [pending, setPending] = useState(0);
  const [input, setInput] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'normal' | 'warn' | 'error' } | null>(null);
  const [lastFailure, setLastFailure] = useState<ErrorClass | null>(null);
  const [leak, setLeak] = useState<string | null>(null);
  const tapLock = useRef(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => { setStatus(null); setStatusError(false); setTick((n) => n + 1); }, []);
  useEffect(() => {
    let active = true;
    void Promise.all([readKeyStatus(deps), prepareRetest(deps)])
      .then(([s, p]) => { if (active) { setStatus(s); setPending(p.pending); } })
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
    try { setMessage(null); const p = await prepareRetest(deps); setDialog({ kind: 'retest', pending: p.pending }); }
    catch { setMessage({ text: '无法读取 AI 状态，请重试。', tone: 'error' }); } finally { tapLock.current = false; }
  };
  const describe = (o: KeySetupOutcome, n: number): { text: string; tone: 'normal' | 'warn' | 'error' } => {
    switch (o.kind) {
      case 'verified': return { text: n ? `测试成功，Key 已保存。未授权照片需单独确认；已授权任务可在条件满足时继续。` : '测试成功，Key 已保存。', tone: 'normal' };
      case 'rejected': return { text: `测试没有成功：${keyFailureText(o.errorClass)}。${o.keptExisting ? '原来的 Key 没有改变。' : 'Key 没有保存。'}`, tone: 'error' };
      case 'kept_existing': return { text: `测试没有成功：${keyFailureText(o.errorClass)}。原来的 Key 没有改变，新 Key 没有保存。`, tone: 'warn' };
      case 'saved_unverified': return { text: `测试没有成功：${keyFailureText(o.errorClass)}。`, tone: 'warn' };
      case 'invalid_format': return { text: o.reason, tone: 'error' };
      case 'busy': return { text: '正在测试，请稍候。', tone: 'normal' };
    }
  };
  // 第二步：用户点了「同意并测试」
  const agree = async () => {
    if (!dialog || busy || (dialog.kind !== 'test' && dialog.kind !== 'retest')) return;
    setBusy(true);
    try {
      const n = dialog.pending;
      const outcome = dialog.kind === 'test' ? await confirmKeySetup(deps, dialog.input, { agreed: true }) : await retestSavedKey(deps, { agreed: true });
      if (outcome.kind !== 'busy') { setInput(''); setReplacing(false); }
      setLastFailure('errorClass' in outcome ? outcome.errorClass : null);
      setMessage(describe(outcome, n));
      reload();
      onChanged();
      if (outcome.kind === 'verified') onStartQueue();
    } catch {
      setMessage({ text: '测试没有完成，请重试。', tone: 'error' });
    } finally { setBusy(false); setDialog(null); }
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try { await deleteApiKey(deps); setMessage({ text: '已删除 Key。已有记录都保留。', tone: 'normal' }); reload(); onChanged(); }
    finally { setBusy(false); setDialog(null); }
  };
  const kind: KeyStatusKind = status?.kind ?? 'none';
  const showInput = kind === 'none' || replacing;
  const tag = kind === 'verified' ? <StatusTag tone="ok" label="已验证" /> : kind === 'none' ? null
    : <StatusTag tone="warn" label={kind === 'paused' ? '已暂停' : kind === 'legacy' ? '未测试' : '未验证'} />;
  const testDialog = dialog?.kind === 'test' || dialog?.kind === 'retest' ? dialog : null;
  if (!status) return <PageScaffold title="AI 与 Key" onBack={onBack}>
    <Text style={t.note}>{statusError ? 'AI 状态读取失败。' : '正在读取 AI 状态…'}</Text>
    {statusError ? <PillButton label="重新读取" onPress={reload} /> : null}
  </PageScaffold>;
  return <PageScaffold title="AI 与 Key" onBack={onBack}>
    <Text style={t.note}>拍照识别时，照片会直接发给 DeepSeek。费用由你的 DeepSeek 账户承担。</Text>
    <SectionTitle>DeepSeek API Key</SectionTitle>
    {kind !== 'none' && status ? <Panel>
      <View style={{ paddingVertical: 14, gap: 8 }} accessible accessibilityLabel={`当前 Key ${status.masked ?? ''}，${kind === 'verified' ? '已验证' : '未验证'}`}>
        <Text style={t.body}>当前 Key {status.masked}</Text>
        {tag}
        {kind === 'verified' && status.verifiedAt ? <Text style={t.note}>{new Date(status.verifiedAt).toLocaleString()} 测试成功</Text> : null}
      </View>
    </Panel> : null}
    {kind === 'unverified' ? <Callout tone="warn" title={`测试没有成功${lastFailure ? `：${keyFailureText(lastFailure)}` : ''}。`}
      body={`Key 已保存，但还没用真实请求验证。${pending ? `排队的 ${pending} 张照片不会开始识别。` : ''}`} /> : null}
    {kind === 'paused' ? <Callout tone="warn" title="识别已暂停。" body={`原因：${keyFailureText((status?.pauseReason ?? 'unknown') as ErrorClass)}。请重新测试，或替换 Key。`} /> : null}
    {kind === 'legacy' ? <Callout body="这个 Key 是旧版本保存的，需要重新测试后才能识别。旧照片需单独确认费用。" /> : null}
    {message ? <View accessibilityLiveRegion="polite"><Callout tone={message.tone} body={message.text} /></View> : null}
    {showInput ? <View style={{ gap: 8 }}>
      <Text style={t.note}>{replacing ? '新的 API Key' : 'API Key'}</Text>
      <TextInput value={input} onChangeText={setInput} placeholder="粘贴你的 API Key" placeholderTextColor={colors.muted}
        secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" textContentType="password"
        accessibilityLabel="DeepSeek API Key 输入框" editable={!busy}
        style={{ minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor: colors.rule, backgroundColor: colors.tint, color: colors.ink, paddingHorizontal: 16, fontSize: 16 }} />
      <Text style={t.note}>Key 存在系统安全存储里，不进数据库、日志和备份。</Text>
      {pending ? <Text style={[t.note, { color: colors.warning }]}>有 {pending} 张照片待识别。测试 Key 不会授权这些照片。</Text> : null}
      <PillButton variant="primary" label="测试并保存" disabled={!input.trim()} busy={busy} onPress={() => { void askTest(); }} />
      <Text style={t.note}>测试会调用一次 DeepSeek，可能产生费用。点了会先问你。</Text>
      {replacing ? <PillButton label="取消替换" disabled={busy} onPress={() => { setReplacing(false); setInput(''); }} /> : null}
    </View> : <View style={{ gap: 12 }}>
      {kind !== 'verified' ? <PillButton variant="primary" label={kind === 'legacy' ? '测试 Key' : '重新测试'} busy={busy} onPress={() => { void askRetest(); }} /> : null}
      {kind !== 'verified' ? <Text style={t.note}>测试会调用一次 DeepSeek，可能产生费用，会先弹出确认。</Text> : null}
      <PillButton label="替换 Key" disabled={busy} onPress={() => { setMessage(null); setReplacing(true); }} />
      <PillButton variant="danger" label="删除 Key" disabled={busy} onPress={() => setDialog({ kind: 'delete' })} />
      <Text style={t.note}>删除后不再识别新照片，已有记录都保留。备份里不含 Key。</Text>
    </View>}
    <SectionTitle>调用与任务</SectionTitle>
    <Panel>
      <SettingsRow label={`识别未完成 ${failedCount} 条`} detail={failedCount ? '在饮食记录里打开那一餐，可以重试或重拍' : null} />
      <SettingsRow label="Key 安全自检" detail={leak} onPress={kind === 'none' ? undefined : () => { void scanForKeyLeak(deps).then((r) => setLeak(!r ? '还没有保存 Key' : r.hits.length ? `发现 Key 原文：${r.hits.length} 处，请删除 Key 后重新保存` : `已检查 ${r.scannedTables} 张表和 ${r.scannedLogEntries} 条日志，没有发现 Key 原文`)); }} />
      <SettingsRow label="隐私说明" onPress={onPrivacy} last />
    </Panel>
    <Text style={t.note}>Key 无效或余额不足时，会暂停所有识别，首页也会提示。</Text>
    <ConfirmDialog visible={!!testDialog} busy={busy}
      title="测试这个 Key？"
      paragraphs={[
        '先用一张内置测试图调用一次 DeepSeek。这次测试也可能产生费用。',
        testDialog?.pending ? `${testDialog.pending} 张待识别照片不会因此获得费用授权；请在各餐食详情中确认。` : null,
        testDialog?.kind === 'test' ? `选「取消」不会发出任何请求，${testDialog.replacing ? '原来的 Key 不变' : 'Key 不保存'}，照片继续排队。` : '选「取消」不会发出任何请求，照片继续排队。',
      ]}
      cancelLabel="取消" confirmLabel="同意并测试" onCancel={() => setDialog(null)} onConfirm={() => { void agree(); }} />
    <ConfirmDialog visible={dialog?.kind === 'delete'} busy={busy} destructive title="删除这个 Key？"
      paragraphs={['删除后不再识别新照片，排队的照片继续留在本机。已有记录都保留。', '选「保留」什么都不会改变。']}
      cancelLabel="保留" confirmLabel="删除" onCancel={() => setDialog(null)} onConfirm={() => { void remove(); }} />
  </PageScaffold>;
}
