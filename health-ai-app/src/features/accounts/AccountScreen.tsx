import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput, StyleSheet, View, Keyboard, KeyboardAvoidingView, Platform, Pressable, useWindowDimensions } from 'react-native';
import { PageScaffold, PillButton, Panel, SettingsRow, useTextStyles, ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import { AgreementCheckbox } from '../../ui/qingshi/AgreementCheckbox.tsx';
import type { AccountState } from '../../application/accounts/session.ts';
import type { AccountEntryMode } from '../../application/accounts/context.tsx';
import { validateAuthForm, type AuthFormErrors, type AuthFormMode } from './authValidation.ts';
import { PrivacyScreen, TermsScreen } from '../me/StaticScreens.tsx';
export interface AccountActions {
  login(email: string, password: string): Promise<void>;
  register(email: string, password: string): Promise<void>;
  change(current: string, password: string): Promise<void>;
  logout(all: boolean): Promise<void>;
  remove(password: string): Promise<void>;
  refresh(): Promise<void>;
}
type Mode = 'account' | AuthFormMode;
const titles: Record<Mode, string> = { account: '账号与安全', login: '登录轻食记', register: '创建账号', change: '修改密码', delete: '注销账号' };
export function AccountScreen({ state, actions, onBack, synthetic, initialMode, managed = false, inline = false, externalMessage = '', registerBack }: {
  initialMode?: AccountEntryMode; managed?: boolean; inline?: boolean; registerBack?: (handler: (() => boolean) | null) => void;
  externalMessage?: string; state: AccountState; actions: AccountActions; onBack: () => void; synthetic: boolean;
}) {
  const t = useTextStyles();
  const { fontScale } = useWindowDimensions();
  const inputHeight = Math.max(44, Math.ceil(32 * fontScale));
  const [mode, setMode] = useState<Mode>(initialMode ?? (state.user ? 'account' : 'login'));
  const [email, setEmail] = useState(state.user?.email ?? '');
  const [password, setPassword] = useState('');
  const [current, setCurrent] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showCurrent, setShowCurrent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<AuthFormErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'logout' | 'all' | 'delete' | null>(null);
  const [openDocument, setOpenDocument] = useState<'privacy' | 'terms' | null>(null);
  const running = useRef(false);
  const go = useCallback((next: Mode) => {
    Keyboard.dismiss(); setMode(next); setMessage(''); setPassword(''); setCurrent(''); setErrors({}); setAgreed(false); setShowPassword(false); setShowCurrent(false);
  }, []);
  const run = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setMessage('');
    try { await work(); setPassword(''); setCurrent(''); }
    catch (e) { setMessage(e instanceof Error ? e.message : '操作未完成，请重试'); }
    finally { running.current = false; setBusy(false); }
  };
  const field = ({ label, value, onChange, error, secure = false, show = false, onToggleShow, fieldKey }: {
    label: string; value: string; onChange: (value: string) => void; error?: string; secure?: boolean; show?: boolean; onToggleShow?: () => void; fieldKey: keyof AuthFormErrors;
  }) => <View style={s.field}>
    <Text style={s.label}>{label}</Text>
    <View style={[s.inputFrame, error && s.inputError]}>
      <TextInput accessibilityLabel={label} value={value} onChangeText={value => { onChange(value); setErrors(previous => ({ ...previous, [fieldKey]: undefined })); }}
        onBlur={() => { if (fieldKey === 'email' && value) setErrors(previous => ({ ...previous, email: validateAuthForm('login', value, 'x').email })); }}
        editable={!busy} secureTextEntry={secure && !show} autoCapitalize="none" autoCorrect={false} autoComplete="off"
        keyboardType={fieldKey === 'email' ? 'email-address' : 'default'} underlineColorAndroid="transparent" textAlignVertical="center"
        style={[s.input, { height: inputHeight }]} />
      {secure ? <Pressable accessibilityRole="button" accessibilityLabel={`${show ? '隐藏' : '显示'}${label}`} disabled={busy} onPress={onToggleShow} hitSlop={8} style={s.visibility}>
        <Text style={s.visibilityText}>{show ? '隐藏' : '显示'}</Text>
      </Pressable> : null}
    </View>
    {error ? <Text accessibilityRole="alert" style={s.fieldError}>{error}</Text> : null}
  </View>;
  const back = useCallback(() => {
    if (busy) return true;
    if (openDocument) { setOpenDocument(null); return true; }
    if (inline) Keyboard.dismiss();
    if (inline || mode === 'account' || mode === 'login') onBack();
    else go(state.user ? 'account' : 'login');
    return true;
  }, [busy, go, inline, mode, onBack, openDocument, state.user]);
  useEffect(() => {
    registerBack?.(back);
    return () => registerBack?.(null);
  }, [back, registerBack]);
  const submit = () => {
    Keyboard.dismiss();
    const nextErrors = validateAuthForm(mode as AuthFormMode, email.trim(), password, current, agreed);
    setErrors(nextErrors); setMessage('');
    if (Object.keys(nextErrors).length) return Promise.resolve();
    if (mode === 'delete') { setConfirm('delete'); return Promise.resolve(); }
    return run(async () => {
      if (mode === 'login') await actions.login(email.trim(), password);
      else if (mode === 'register') await actions.register(email.trim(), password);
      else if (mode === 'change') { await actions.change(current, password); go('login'); }
    });
  };
  const notice = message || externalMessage ? <Text accessibilityRole="alert" style={s.notice}>{message || externalMessage}</Text> : null;
  const confirmDialog = <ConfirmDialog destructive={confirm === 'delete'} visible={!!confirm} busy={busy}
    title={confirm === 'delete' ? '确认注销账号？' : confirm === 'all' ? '退出所有设备？' : '退出登录？'}
    paragraphs={[confirm === 'delete' ? '服务器将撤销所有会话并清除账号 AI 缓存，账号资料按 30 天保留规则处理。注销后不能再使用此账号登录。' : '本机记录会保留。切换账号后仅显示该账号的数据。']}
    confirmLabel={confirm === 'delete' ? '注销账号' : '退出登录'} cancelLabel="取消" onCancel={() => { if (!busy) setConfirm(null); }}
    onConfirm={() => { const choice = confirm; setConfirm(null); void run(async () => { if (choice === 'delete') await actions.remove(password); else await actions.logout(choice === 'all'); }); }} />;
  const content = <>
    {synthetic ? <Text style={t.note}>账号开发测试 · 请仅使用合成邮箱和密码。</Text> : null}
    {mode === 'account' ? <>
      <Panel><SettingsRow label="邮箱" value={state.user?.email} /><SettingsRow label="邮箱验证" value={state.user?.email_verified ? '已验证' : '未验证'} /><SettingsRow label="会话状态" value={state.phase === 'ready' ? '已登录' : '需要重新登录 · 本机记录保留'} last /></Panel>
      <PillButton label="刷新账号状态" disabled={busy} onPress={() => { void run(actions.refresh); }} />
      {state.phase !== 'ready' ? <PillButton label="重新登录" onPress={() => go('login')} /> : null}
      <Panel><SettingsRow label="修改密码" onPress={() => go('change')} /><SettingsRow label="退出登录 / 切换账号" onPress={() => setConfirm('logout')} /><SettingsRow label="退出所有设备" onPress={() => setConfirm('all')} last /></Panel>
      <Panel><SettingsRow label="注销账号" detail="撤销会话并清除账号 AI 缓存，本机记录保留" danger onPress={() => go('delete')} last /></Panel>
      <Text style={t.note}>退出和注销不会清除本机饮食记录。其他账号使用独立数据集，健康记录不会云同步。</Text>
    </> : <>
      {(mode === 'login' || mode === 'register') ? field({ label: '邮箱', value: email, onChange: setEmail, error: errors.email, fieldKey: 'email' }) : null}
      {mode === 'change' ? field({ label: '当前密码', value: current, onChange: setCurrent, error: errors.current, fieldKey: 'current', secure: true, show: showCurrent, onToggleShow: () => setShowCurrent(value => !value) }) : null}
      {field({ label: mode === 'delete' ? '输入当前密码确认' : mode === 'change' ? '新密码（至少12个字符）' : mode === 'register' ? '密码（至少12个字符）' : '密码', value: password,
        onChange: setPassword, error: errors.password, fieldKey: 'password', secure: true, show: showPassword, onToggleShow: () => setShowPassword(value => !value) })}
      {(mode === 'login' || mode === 'register') ? <View style={s.agreement}>
        <AgreementCheckbox checked={agreed} onChange={value => { setAgreed(value); setErrors(previous => ({ ...previous, agreement: undefined })); }} disabled={busy}
          label="我已阅读并同意《用户协议》和《隐私政策》" onTerms={() => setOpenDocument('terms')} onPrivacy={() => setOpenDocument('privacy')} />
        {errors.agreement ? <Text accessibilityRole="alert" style={s.fieldError}>{errors.agreement}</Text> : null}
      </View> : null}
      {mode === 'delete' ? <Text style={t.body}>注销后服务器会撤销所有会话并清除账号 AI 缓存，账号资料按 30 天保留规则处理。本机记录不会删除；之后不能用此账号登录。</Text> : null}
      <PillButton variant="primary" label={mode === 'delete' ? '继续注销' : mode === 'login' ? '登录' : mode === 'register' ? '注册并登录' : '确认'} busy={busy} onPress={() => { void submit(); }} />
      {(mode === 'login' || mode === 'register') ? <PillButton variant="text" label={mode === 'login' ? '没有账号？创建账号' : '已有账号？去登录'} disabled={busy} onPress={() => go(mode === 'login' ? 'register' : 'login')} /> : null}
    </>}
    {notice}
  </>;
  if (openDocument) return openDocument === 'terms' ? <TermsScreen onBack={back} /> : <PrivacyScreen managed={managed} onBack={back} />;
  if (inline) return <View style={s.inline}>{content}<PillButton variant="text" label="返回" disabled={busy} onPress={back} /></View>;
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <PageScaffold title={managed && mode === 'register' ? '注册轻食记' : titles[mode]} onBack={back}>{content}{confirmDialog}</PageScaffold>
  </KeyboardAvoidingView>;
}
const s = StyleSheet.create({
  inline: { gap: 12 },
  field: { gap: 7 },
  label: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  inputFrame: { borderWidth: 1, borderColor: colors.control, borderRadius: 14, paddingLeft: 16, paddingRight: 8, paddingVertical: 3,
    minHeight: 54, justifyContent: 'center', backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center' },
  inputError: { borderColor: colors.error },
  input: { flex: 1, padding: 0, includeFontPadding: true, color: colors.text, fontSize: 16 },
  visibility: { minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  visibilityText: { color: colors.action, fontSize: 14, fontWeight: '600' },
  fieldError: { color: colors.error, fontSize: 13, lineHeight: 20 },
  agreement: { alignItems: 'flex-start' },
  notice: { color: colors.error, fontSize: 14, lineHeight: 22, textAlign: 'center' },
});
