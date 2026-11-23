import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput, StyleSheet, View, Keyboard, KeyboardAvoidingView, Platform, Pressable, useWindowDimensions } from 'react-native';
import { PageScaffold, PillButton, Panel, SettingsRow, useTextStyles, ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import { AgreementCheckbox } from '../../ui/qingshi/AgreementCheckbox.tsx';
import { AccountError } from '../../application/accounts/api.ts';
import { hasCurrentAgreements } from '../../application/accounts/agreements.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import type { AccountEntryMode } from '../../application/accounts/context.tsx';
import { validateAuthForm, type AuthFormErrors, type AuthFormMode } from './authValidation.ts';
import { PrivacyScreen, TermsScreen } from '../me/StaticScreens.tsx';
export interface AccountActions {
  login(email: string, password: string, agreed: boolean): Promise<void>;
  register(email: string, password: string): Promise<void>;
  agree(): Promise<void>;
  change(current: string, password: string): Promise<void>;
  logout(all: boolean): Promise<void>;
  remove(password: string): Promise<void>;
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
  const [agreementEmail, setAgreementEmail] = useState<string | null>(null);
  const loginNeedsAgreement = mode === 'login' && agreementEmail === email.trim();
  const accountNeedsAgreement = mode === 'account' && state.phase === 'ready'
    && state.user?.agreements !== undefined && !hasCurrentAgreements(state.user.agreements);
  const [errors, setErrors] = useState<AuthFormErrors>({});
  const [focusedField, setFocusedField] = useState<keyof AuthFormErrors | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'logout' | 'delete' | null>(null);
  const [openDocument, setOpenDocument] = useState<'privacy' | 'terms' | null>(null);
  const running = useRef(false);
  const go = useCallback((next: Mode) => {
    Keyboard.dismiss(); setMode(next); setMessage(''); setPassword(''); setCurrent(''); setErrors({}); setAgreed(false); setAgreementEmail(null); setShowPassword(false); setShowCurrent(false);
  }, []);
  const run = async (work: () => Promise<void | false>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setMessage('');
    try { if (await work() !== false) { setPassword(''); setCurrent(''); } }
    catch (e) { setMessage(e instanceof Error ? e.message : '操作未完成，请重试'); }
    finally { running.current = false; setBusy(false); }
  };
  const field = ({ label, value, onChange, error, secure = false, show = false, onToggleShow, fieldKey }: {
    label: string; value: string; onChange: (value: string) => void; error?: string; secure?: boolean; show?: boolean; onToggleShow?: () => void; fieldKey: keyof AuthFormErrors;
  }) => <View style={s.field}>
    <Text style={s.label}>{label}</Text>
    <View style={[s.inputFrame, focusedField === fieldKey && s.inputFocus, error && s.inputError]}>
      <TextInput accessibilityLabel={label} value={value} onChangeText={value => { onChange(value); setErrors(previous => ({ ...previous, [fieldKey]: undefined })); }}
        onFocus={() => setFocusedField(fieldKey)} onBlur={() => { setFocusedField(null); if (fieldKey === 'email' && value) setErrors(previous => ({ ...previous, email: validateAuthForm('login', value, 'x').email })); }}
        editable={!busy} secureTextEntry={secure && !show} autoCapitalize="none" autoCorrect={false} autoComplete="off"
        keyboardType={fieldKey === 'email' ? 'email-address' : 'default'} underlineColorAndroid="transparent" textAlignVertical="center"
        style={[s.input, { height: inputHeight }]} />
      {secure ? <Pressable accessibilityRole="button" accessibilityLabel={`${show ? '隐藏' : '显示'}${label}`} disabled={busy} onPress={onToggleShow} hitSlop={8}
        style={({ pressed }) => [s.visibility, { opacity: pressed ? 0.55 : 1 }]}>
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
    const consentError = '请先阅读并同意用户协议和隐私政策';
    if (mode === 'account') {
      if (!accountNeedsAgreement || !agreed) {
        setErrors({ agreement: consentError });
        return Promise.resolve();
      }
      return run(actions.agree);
    }
    const nextErrors = validateAuthForm(mode, email.trim(), password, current, agreed);
    if (loginNeedsAgreement && !agreed) nextErrors.agreement = consentError;
    setErrors(nextErrors); setMessage('');
    if (Object.keys(nextErrors).length) return Promise.resolve();
    if (mode === 'delete') { setConfirm('delete'); return Promise.resolve(); }
    return run(async () => {
      if (mode === 'login') {
        try { await actions.login(email.trim(), password, loginNeedsAgreement && agreed); }
        catch (error) {
          if (error instanceof AccountError && error.code === 'agreements_required') {
            setAgreementEmail(email.trim());
            setAgreed(false);
            setErrors({ agreement: consentError });
            return false;
          }
          throw error;
        }
      } else if (mode === 'register') await actions.register(email.trim(), password);
      else if (mode === 'change') {
        await actions.change(current, password);
        go('login');
        setMessage('密码已修改，请使用新密码重新登录。');
      }
    });
  };
  const agreementField = <View style={s.agreement}>
    <AgreementCheckbox checked={agreed} onChange={value => { setAgreed(value); setErrors(previous => ({ ...previous, agreement: undefined })); }} disabled={busy}
      label="我已阅读并同意《用户协议》和《隐私政策》" onTerms={() => setOpenDocument('terms')} onPrivacy={() => setOpenDocument('privacy')} />
    {errors.agreement ? <Text accessibilityRole="alert" style={s.fieldError}>{errors.agreement}</Text> : null}
  </View>;
  const notice = message || externalMessage ? <Text accessibilityRole="alert" style={s.notice}>{message || externalMessage}</Text> : null;
  const confirmDialog = <ConfirmDialog destructive={confirm === 'delete'} visible={!!confirm} busy={busy}
    title={confirm === 'delete' ? '确认注销账号？' : '退出登录？'}
    paragraphs={[confirm === 'delete' ? '服务器会撤销全部会话并清除 AI 内容缓存，账号资料进入 30 天待清理期。注销后此账号无法登录，本机记录会保留。如需清除本机记录，请先取消并前往设置。' : '本机记录会保留。切换账号后仅显示该账号的数据。']}
    confirmLabel={confirm === 'delete' ? '注销账号' : '确认退出'} cancelLabel="取消" onCancel={() => { if (!busy) setConfirm(null); }}
    onConfirm={() => { const choice = confirm; setConfirm(null); void run(async () => { if (choice === 'delete') await actions.remove(password); else await actions.logout(false); }); }} />;
  const content = <>
    {synthetic ? <Text style={t.note}>账号开发测试 · 请仅使用合成邮箱和密码。</Text> : null}
    {mode === 'account' ? <>
      <Panel><SettingsRow label="邮箱" value={state.user?.email} last /></Panel>
      {accountNeedsAgreement ? <>
        {agreementField}
        <PillButton label="保存协议同意记录" busy={busy} onPress={() => { void submit(); }} />
      </> : null}
      {!synthetic && state.phase === 'ready' && state.user?.agreements === undefined
        ? <Text style={t.note}>账号服务暂时无法提供协议记录，AI 服务暂不可用。</Text> : null}
      {state.phase !== 'ready' ? <Text style={t.note}>当前可以查看此账号的本机记录。账号操作与 AI 服务需要联网重新登录。</Text> : null}
      <Panel>
        {state.phase === 'ready' ? <SettingsRow label="修改密码" onPress={() => go('change')} /> : <SettingsRow label="联网重新登录" onPress={() => go('login')} />}
        <SettingsRow label="退出登录" onPress={() => setConfirm('logout')} last />
      </Panel>
      {state.phase === 'ready' ? <Panel><SettingsRow label="注销账号" danger onPress={() => go('delete')} last /></Panel> : null}
    </> : <>
      {(mode === 'login' || mode === 'register') ? field({ label: '邮箱', value: email, onChange: value => { setEmail(value); setAgreementEmail(null); setAgreed(false); }, error: errors.email, fieldKey: 'email' }) : null}
      {mode === 'change' ? field({ label: '当前密码', value: current, onChange: setCurrent, error: errors.current, fieldKey: 'current', secure: true, show: showCurrent, onToggleShow: () => setShowCurrent(value => !value) }) : null}
      {field({ label: mode === 'delete' ? '输入当前密码确认' : mode === 'change' ? '新密码（至少12个字符）' : mode === 'register' ? '密码（至少12个字符）' : '密码', value: password,
        onChange: setPassword, error: errors.password, fieldKey: 'password', secure: true, show: showPassword, onToggleShow: () => setShowPassword(value => !value) })}
      {mode === 'register' || loginNeedsAgreement ? agreementField : null}
      {mode === 'delete' ? <Text style={t.body}>注销会立即停用此账号并保留本机记录。如需清除本机记录，请先前往设置。</Text> : null}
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
  inline: { gap: 16 },
  field: { gap: 8 },
  label: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  inputFrame: { borderWidth: 1, borderColor: colors.control, borderRadius: 16, paddingLeft: 16, paddingRight: 8, paddingVertical: 3,
    minHeight: 56, justifyContent: 'center', backgroundColor: '#FCFDFE', flexDirection: 'row', alignItems: 'center' },
  inputFocus: { borderColor: colors.action, backgroundColor: colors.surface },
  inputError: { borderColor: colors.error },
  input: { flex: 1, padding: 0, includeFontPadding: true, color: colors.text, fontSize: 16 },
  visibility: { minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  visibilityText: { color: colors.action, fontSize: 14, fontWeight: '600' },
  fieldError: { color: colors.error, fontSize: 13, lineHeight: 20 },
  agreement: { alignItems: 'flex-start' },
  notice: { color: colors.error, fontSize: 14, lineHeight: 22, textAlign: 'center' },
});
