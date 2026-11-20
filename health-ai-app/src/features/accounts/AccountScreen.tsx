import { useCallback, useEffect, useState } from 'react';
import { Text, TextInput, StyleSheet, View, Keyboard, KeyboardAvoidingView, Platform, useWindowDimensions } from 'react-native';
import { PageScaffold, PillButton, Panel, SettingsRow, useTextStyles, ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import type { AccountState } from '../../application/accounts/session.ts';
import type { AccountEntryMode } from '../../application/accounts/context.tsx';
import { SettingsGroup, SettingsItem, SettingsLayout } from '../me/SettingsScreen.tsx';
export interface AccountActions {
  login(email: string, password: string): Promise<void>;
  register(email: string, password: string): Promise<void>;
  change(current: string, password: string): Promise<void>;
  logout(all: boolean): Promise<void>;
  remove(password: string): Promise<void>;
  refresh(): Promise<void>;
}
type Mode = 'account' | 'login' | 'register' | 'change' | 'delete';
const titles: Record<Mode, string> = { account: '账号', login: '登录轻食记', register: '创建账号', change: '修改密码', delete: '注销账号' };
export function AccountScreen({ state, actions, onBack, synthetic, initialMode, managed = false, inline = false, externalMessage = '', registerBack }: {
  initialMode?: AccountEntryMode; managed?: boolean; inline?: boolean; registerBack?: (handler: (() => void) | null) => void;
  externalMessage?: string; state: AccountState; actions: AccountActions; onBack: () => void; synthetic: boolean;
}) {
  const t = useTextStyles();
  const { fontScale } = useWindowDimensions();
  const inputHeight = Math.max(44, Math.ceil(32 * fontScale));
  const [mode, setMode] = useState<Mode>(initialMode ?? (state.user ? 'account' : 'login'));
  const [email, setEmail] = useState(state.user?.email ?? '');
  const [password, setPassword] = useState('');
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'logout' | 'all' | 'delete' | null>(null);
  const go = useCallback((next: Mode) => { setMode(next); setMessage(''); setPassword(''); setCurrent(''); }, []);
  const run = async (work: () => Promise<void>, success = '') => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await work(); setMessage(success); setPassword(''); setCurrent(''); }
    catch (e) { setMessage(e instanceof Error ? e.message : '操作未完成，请重试'); }
    finally { setBusy(false); }
  };
  const field = (label: string, value: string, change: (s: string) => void, secure = false) => <View style={s.field}>
    <Text style={t.body}>{label}</Text>
    <View style={s.inputFrame}>
      <TextInput accessibilityLabel={label} value={value} onChangeText={change} editable={!busy} secureTextEntry={secure}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" keyboardType={label === '邮箱' ? 'email-address' : 'default'}
        underlineColorAndroid="transparent" textAlignVertical="center" style={[s.input, { height: inputHeight }]} />
    </View>
  </View>;
  const back = useCallback(() => {
    if (busy) return;
    if (inline) { Keyboard.dismiss(); onBack(); return; }
    if (mode === 'account' || mode === 'login' || (managed && mode === 'register')) onBack();
    else go(state.user ? 'account' : 'login');
  }, [busy, go, inline, managed, mode, onBack, state.user]);
  useEffect(() => {
    registerBack?.(back);
    return () => registerBack?.(null);
  }, [back, registerBack]);
  const submit = () => {
    Keyboard.dismiss();
    // Keep the entered password until the destructive confirmation actually submits.
    if (mode === 'delete') { setConfirm('delete'); return Promise.resolve(); }
    return run(async () => {
    if (mode === 'login') await actions.login(email.trim(), password);
    else if (mode === 'register') await actions.register(email.trim(), password);
    else if (mode === 'change') { await actions.change(current, password); go('login'); }
    });
  };
  const settings = managed && mode === 'account';
  const notice = message || externalMessage ? <Text accessibilityRole="alert" style={t.body}>{message || externalMessage}</Text> : null;
  const confirmDialog = <ConfirmDialog destructive={confirm === 'delete'} visible={!!confirm} title={confirm === 'delete' ? '确认注销账号？' : confirm === 'all' ? '退出所有设备？' : '退出登录？'} paragraphs={['本机记录会保留。切换账号后仅显示该账号的数据。']} confirmLabel="确认" cancelLabel="取消" onCancel={() => setConfirm(null)} onConfirm={() => { const choice = confirm; setConfirm(null); void run(async () => { if (choice === 'delete') await actions.remove(password); else await actions.logout(choice === 'all'); }); }} />;
  if (settings) return <>
    <SettingsLayout onBack={back} dialogOpen={!!confirm}>
      <SettingsGroup>
        <SettingsItem label="邮箱" icon="mail" value={state.user?.email ?? '—'} divider />
        <SettingsItem label="退出登录" icon="logout" busy={busy} onPress={() => setConfirm('logout')} />
      </SettingsGroup>
      <SettingsGroup><SettingsItem label="注销账号" icon="trash" danger busy={busy} onPress={() => go('delete')} /></SettingsGroup>
      {notice}
    </SettingsLayout>
    {confirmDialog}
  </>;
  const content = <>
    {synthetic ? <Text style={t.note}>账号开发测试 · 请仅使用合成邮箱和密码。</Text> : null}
    {mode === 'account' ? <>
      <Panel><SettingsRow label="邮箱" value={state.user?.email} /><SettingsRow label="邮箱验证" value={state.user?.email_verified ? '已验证' : '未验证'} /><SettingsRow label="会话状态" value={state.phase === 'ready' ? '已登录' : '需要重新登录 · 本机记录保留'} last /></Panel>
      <PillButton label="刷新账号状态" disabled={busy} onPress={() => { void run(actions.refresh); }} />
      {state.phase !== 'ready' ? <PillButton label="重新登录" onPress={() => go('login')} /> : null}
      <Panel><SettingsRow label="修改密码" onPress={() => go('change')} /><SettingsRow label="退出登录 / 切换账号" onPress={() => setConfirm('logout')} /><SettingsRow label="退出所有设备" onPress={() => setConfirm('all')} /><SettingsRow label="注销账号" danger onPress={() => go('delete')} last /></Panel>
      <Text style={t.note}>退出和注销不会清除本机饮食记录。其他账号使用独立数据集。</Text>
    </> : <>
      {(mode === 'login' || mode === 'register') ? field('邮箱', email, setEmail) : null}
      {mode === 'change' ? field('当前密码', current, setCurrent, true) : null}
      {field(mode === 'delete' ? '输入当前密码确认' : mode === 'change' ? '新密码（至少12个字符）' : '密码（至少12个字符）', password, setPassword, true)}
      {mode === 'delete' ? <Text style={t.body}>注销后服务器会撤销所有会话并清除账号 AI 缓存，账号资料按30天保留规则处理。本机记录不会删除；之后不能用此账号登录。</Text> : null}
      <PillButton variant="primary" label={mode === 'delete' ? '继续注销' : mode === 'login' ? '登录' : mode === 'register' ? '注册并登录' : '确认'} busy={busy} onPress={() => { void submit(); }} />
      {mode === 'login' && !inline ? <PillButton label="创建账号" variant="text" onPress={() => go('register')} /> : null}
    </>}
    {notice}
  </>;
  if (inline) return <View style={s.inline}>{content}<PillButton variant="text" label="返回" disabled={busy} onPress={back} /></View>;
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <PageScaffold title={managed && mode === 'register' ? '注册轻食记' : titles[mode]} onBack={back}>{content}{confirmDialog}</PageScaffold>
  </KeyboardAvoidingView>;
}
export function HistoryAssociation({ canClaim, onChoose, error, busy = false }: { canClaim: boolean; onChoose: (choice: 'legacy' | 'empty') => void; error: string; busy?: boolean }) {
  const t = useTextStyles();
  return <PageScaffold title="选择本机记录" hideBack><Text style={t.body}>这是此账号第一次在这台手机登录。请选择要使用的本机数据。</Text><Text style={t.note}>关联前将创建并校验完整备份，不上传记录和照片。已关联的记录不能被其他账号认领。</Text>{canClaim ? <PillButton variant="primary" label="关联本机现有饮食和健康记录" busy={busy} onPress={() => onChoose('legacy')} /> : null}<PillButton label="建立全新空数据集" disabled={busy} onPress={() => onChoose('empty')} />{!canClaim ? <Text style={t.note}>现有历史已关联或正由其他账号恢复，请使用独立空数据集。</Text> : null}{error ? <Text accessibilityRole="alert" style={t.body}>{error}</Text> : null}</PageScaffold>;
}
const s = StyleSheet.create({
  inline: { gap: 10 },
  field: { gap: 6 },
  inputFrame: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 3,
    minHeight: 52, justifyContent: 'center', backgroundColor: colors.surface },
  // Keep the visible padding on the frame so Android can lay out the full native text line.
  input: { padding: 0, includeFontPadding: true, color: colors.text, fontSize: 16 },
});
