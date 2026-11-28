import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Text, TextInput, StyleSheet, View, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PageScaffold, PillButton, useTextStyles, ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { AiOrb } from '../../ui/moonlight/AiOrb.tsx';
import { colors, mistBlueTheme } from '../../ui/qingshi/index.tsx';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { AgreementCheckbox } from '../../ui/qingshi/AgreementCheckbox.tsx';
import { AccountError } from '../../application/accounts/api.ts';
import { hasCurrentAgreements } from '../../application/accounts/agreements.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import type { AccountEntryMode } from '../../application/accounts/context.tsx';
import { validateAuthForm, validateEmail, type AuthFormErrors, type AuthFormMode } from './authValidation.ts';
import { AuthSwitchLink } from './AuthSwitchLink.tsx';
import { PrivacyScreen, TermsScreen } from '../me/StaticScreens.tsx';
import { SettingsGroup, SettingsItem, SettingsLayout, SettingsNote } from '../me/SettingsList.tsx';
export interface AccountActions {
  login(email: string, password: string, agreed: boolean): Promise<void>;
  register(email: string, password: string, agreed: boolean): Promise<void>;
  agree(): Promise<void>;
  change(current: string, password: string): Promise<void>;
  remove(password: string): Promise<void>;
}
type Mode = 'account' | AuthFormMode;
const titles: Record<Mode, string> = { account: '账号与安全', login: '欢迎回来', register: '创建账号', change: '修改密码', delete: '注销账号' };
export function AccountScreen({ state, actions, onBack, synthetic, initialMode, managed = false, externalMessage = '', registerBack }: {
  initialMode?: AccountEntryMode; managed?: boolean; registerBack?: (handler: (() => boolean) | null) => void;
  externalMessage?: string; state: AccountState; actions: AccountActions; onBack: () => void; synthetic: boolean;
}) {
  const t = useTextStyles();
  const { width, fontScale } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const formId = useId().replace(/\W/g, '');
  const inputHeight = Math.max(44, Math.ceil(32 * fontScale));
  const [entryMode] = useState<AccountEntryMode>(() => initialMode ?? (state.user ? 'account' : 'login'));
  const [mode, setMode] = useState<Mode>(entryMode);
  const registerSource = useRef<'welcome' | 'login'>('welcome');
  const [email, setEmail] = useState(state.user?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [current, setCurrent] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [openDocument, setOpenDocument] = useState<'privacy' | 'terms' | null>(null);
  const running = useRef(false);
  const isAuthEntry = mode === 'login' || mode === 'register';
  const registrationErrors = mode === 'register' ? validateAuthForm(mode, email, password, '', agreed, confirmation) : null;
  const clearPasswords = useCallback(() => {
    setPassword(''); setConfirmation(''); setCurrent('');
    setShowPassword(false); setShowConfirmation(false); setShowCurrent(false);
  }, []);
  const go = useCallback((next: Mode) => {
    Keyboard.dismiss(); clearPasswords(); setMode(next); setMessage(''); setErrors({}); setAgreed(false); setAgreementEmail(null); setFocusedField(null);
  }, [clearPasswords]);
  const run = async (work: () => Promise<void | false>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setMessage('');
    try { if (await work() !== false) clearPasswords(); }
    catch (e) { setMessage(e instanceof Error ? e.message : '操作未完成，请重试'); }
    finally { running.current = false; setBusy(false); }
  };
  const field = ({ label, value, onChange, error, placeholder, hint, show = false, onToggleShow, fieldKey }: {
    label: string; value: string; onChange: (value: string) => void; error?: string; placeholder?: string; hint?: string;
    show?: boolean; onToggleShow?: () => void; fieldKey: keyof AuthFormErrors;
  }) => <View style={isAuthEntry ? s.authField : s.field}>
    <View style={s.labelRow}>
      <Text style={isAuthEntry ? s.authLabel : s.label}>{label}</Text>
      {hint ? <Text style={s.fieldHint}>{hint}</Text> : null}
    </View>
    <View style={[s.inputFrame, isAuthEntry && s.authInputFrame, focusedField === fieldKey && (isAuthEntry ? s.authInputFocus : s.inputFocus),
      error && (isAuthEntry ? s.authInputError : s.inputError)]}>
      {isAuthEntry ? <Icon name={fieldKey === 'email' ? 'mail' : 'lock'} color={error ? '#C25454' : focusedField === fieldKey ? colors.text : '#8795A5'} size={20} /> : null}
      <TextInput accessibilityLabel={label} accessibilityHint={hint} aria-describedby={error ? `${formId}-${fieldKey}` : undefined}
        placeholder={placeholder} placeholderTextColor={isAuthEntry ? '#8795A5' : colors.muted} value={value}
        onChangeText={value => { onChange(value); setErrors(previous => ({ ...previous, [fieldKey]: undefined })); }}
        onFocus={() => setFocusedField(fieldKey)} onBlur={() => { setFocusedField(null); if (fieldKey === 'email' && value) setErrors(previous => ({ ...previous, email: validateEmail(value) ?? undefined })); }}
        editable={!busy} secureTextEntry={!!onToggleShow && !show} autoCapitalize="none" autoCorrect={false} autoComplete="off"
        keyboardType={fieldKey === 'email' ? 'email-address' : 'default'} underlineColorAndroid="transparent" textAlignVertical="center"
        style={[s.input, isAuthEntry && s.authInput, { height: inputHeight }]} />
      {onToggleShow ? <Pressable accessibilityRole="button" accessibilityLabel={`${show ? '隐藏' : '显示'}${label}`} disabled={busy} onPress={onToggleShow} hitSlop={8}
        style={({ pressed }) => [s.visibility, { opacity: pressed ? 0.55 : 1 }]}>
        <Icon name={show ? 'eye' : 'eyeOff'} color={isAuthEntry ? colors.muted : colors.action} size={22} />
      </Pressable> : null}
    </View>
    {error ? <Text nativeID={`${formId}-${fieldKey}`} accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.fieldError, isAuthEntry && s.authError]}>{error}</Text> : null}
  </View>;
  const back = useCallback(() => {
    if (busy) return true;
    if (openDocument) { setOpenDocument(null); return true; }
    if (entryMode !== 'account' && (mode === 'login' || mode === 'register')) {
      Keyboard.dismiss();
      if (mode === 'register' && registerSource.current === 'login') go('login');
      else onBack();
    } else if (mode === 'account' || mode === entryMode) { Keyboard.dismiss(); onBack(); }
    else go(entryMode);
    return true;
  }, [busy, entryMode, go, mode, onBack, openDocument]);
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
    const formErrors = registrationErrors ?? validateAuthForm(mode, email, password, current, agreed);
    const nextErrors = loginNeedsAgreement && !agreed ? { ...formErrors, agreement: consentError } : formErrors;
    setErrors(nextErrors); setMessage('');
    if (Object.keys(nextErrors).length) return Promise.resolve();
    if (mode === 'delete') { setConfirmDelete(true); return Promise.resolve(); }
    return run(async () => {
      if (mode === 'login') {
        try { await actions.login(email.trim(), password, agreed); }
        catch (error) {
          if (error instanceof AccountError && error.code === 'agreements_required') {
            setAgreementEmail(email.trim());
            setAgreed(false);
            setErrors({ agreement: consentError });
            return false;
          }
          throw error;
        }
      } else if (mode === 'register') await actions.register(email.trim(), password, agreed);
      else if (mode === 'change') {
        await actions.change(current, password);
        go('login');
        setMessage('密码已修改，请使用新密码重新登录。');
      }
    });
  };
  const agreementField = <View style={s.agreement}>
    <AgreementCheckbox checked={agreed} onChange={value => { setAgreed(value); setErrors(previous => ({ ...previous, agreement: undefined })); }} disabled={busy}
      label="我已阅读并同意《用户协议》和《隐私政策》"
      onTerms={() => setOpenDocument('terms')} onPrivacy={() => setOpenDocument('privacy')} />
    {errors.agreement ? <Text accessibilityRole="alert" style={[s.fieldError, isAuthEntry && s.authError]}>{errors.agreement}</Text> : null}
  </View>;
  const notice = message || externalMessage ? <Text accessibilityRole="alert" style={[s.notice, isAuthEntry && s.authError]}>{message || externalMessage}</Text> : null;
  if (openDocument) {
    return openDocument === 'terms' ? <TermsScreen onBack={back} /> : <PrivacyScreen managed={managed} onBack={back} />;
  }
  if (mode === 'account') {
    const ready = state.phase === 'ready';
    return <SettingsLayout title={titles.account} onBack={back} backLabel="返回上一页">
      <SettingsGroup>
        <SettingsItem label="登录账号" icon="mail" value={state.user?.email ?? '—'} summary divider />
        <SettingsItem label={ready ? '修改密码' : '联网重新登录'} icon={ready ? 'key' : 'retry'} busy={busy}
          onPress={() => go(ready ? 'change' : 'login')} />
      </SettingsGroup>
      {accountNeedsAgreement ? <View style={s.agreementActions}>
        {agreementField}
        <PillButton label="保存协议同意记录" busy={busy} onPress={() => { void submit(); }} />
      </View> : null}
      {!synthetic && ready && state.user?.agreements === undefined
        ? <SettingsNote>暂时无法读取协议记录，AI 服务暂不可用。</SettingsNote> : null}
      {ready ? <SettingsGroup>
        <SettingsItem label="注销账号" icon="trash" danger detail="注销后无法再登录此账号" busy={busy} onPress={() => go('delete')} />
      </SettingsGroup> : null}
      {message || externalMessage ? <SettingsNote error>{message || externalMessage}</SettingsNote> : null}
    </SettingsLayout>;
  }
  const reconnecting = mode === 'login' && entryMode === 'account' && state.phase !== 'ready';
  if (isAuthEntry) {
    const registering = mode === 'register';
    const side = width < 360 ? 20 : 24;
    const column = { paddingLeft: inset.left + side, paddingRight: inset.right + side };
    return <KeyboardAvoidingView style={s.authScreen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BackgroundWash />
      <ScrollView key={mode} testID="auth-scroll" style={s.authScroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.authContent, { paddingTop: inset.top + 12 }]}>
        <View style={[s.authColumn, column]}>
          <View style={s.authBack}><SurfaceIconButton icon="back" label="返回上一页" onPress={back} disabled={busy} /></View>
          <View style={s.authHeader}>
            <View style={s.authHeading}>
              <Text accessibilityRole="header" style={s.authTitle}>{reconnecting ? '联网重新登录' : titles[mode]}</Text>
              <Text style={s.authSubtitle}>{registering ? '开始你的健康饮食记录之旅。' : '继续记录你的每一餐。'}</Text>
            </View>
            <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><AiOrb size={60} blink /></View>
          </View>
        </View>
        {/* 表单托在一张从底部升起的白色面板里：上半屏留给标题和吉祥物，面板一直铺到屏幕底边，不留空白。 */}
        <View style={[s.authSheet, { paddingBottom: inset.bottom + 20 }]}>
          <View style={[s.authColumn, s.authSheetColumn, column]}>
            <View style={s.authForm}>
              {field({ label: '邮箱', placeholder: '请输入邮箱', value: email, fieldKey: 'email', error: errors.email,
                onChange: value => { setEmail(value); setAgreementEmail(null); setAgreed(false); } })}
              {field({ label: '密码', placeholder: '请输入密码', hint: registering ? '至少 12 个字符' : undefined,
                value: password, fieldKey: 'password', error: errors.password ?? (password ? registrationErrors?.password : undefined),
                onChange: setPassword, show: showPassword, onToggleShow: () => setShowPassword(value => !value) })}
              {registering ? field({ label: '确认密码', placeholder: '请再次输入密码', value: confirmation, fieldKey: 'confirmation',
                error: confirmation ? registrationErrors?.confirmation : errors.confirmation,
                onChange: setConfirmation, show: showConfirmation, onToggleShow: () => setShowConfirmation(value => !value) }) : null}
              {registering || managed || loginNeedsAgreement ? agreementField :
                <PillButton variant="text" label="隐私政策" disabled={busy} onPress={() => setOpenDocument('privacy')} />}
              {notice}
              <PillButton variant="brand" label={registering ? '注册' : '登录'} busy={busy}
                disabled={!!registrationErrors && Object.keys(registrationErrors).length > 0}
                onPress={() => { void submit(); }} />
            </View>
            <View style={s.authSpacer} />
            <AuthSwitchLink text={registering ? '已有账号？' : '还没有账号？'} action={registering ? '直接登录' : '立即注册'}
              disabled={busy} onPress={() => {
                if (!registering) registerSource.current = 'login';
                go(registering ? 'login' : 'register');
              }} />
            {synthetic ? <Text style={s.syntheticNote}>账号开发测试 · 请仅使用合成邮箱和密码。</Text> : null}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>;
  }
  const content = <>
    {synthetic ? <Text style={t.note}>账号开发测试 · 请仅使用合成邮箱和密码。</Text> : null}
    {mode === 'change' ? field({ label: '当前密码', value: current, onChange: setCurrent, error: errors.current, fieldKey: 'current', show: showCurrent, onToggleShow: () => setShowCurrent(value => !value) }) : null}
    {field({ label: mode === 'delete' ? '输入当前密码确认' : '新密码（至少12个字符）', value: password,
      onChange: setPassword, error: errors.password, fieldKey: 'password', show: showPassword, onToggleShow: () => setShowPassword(value => !value) })}
    {mode === 'delete' ? <Text style={t.body}>注销会立即停用此账号，并清理当前设备上的账号数据。</Text> : null}
    <PillButton variant="primary" label={mode === 'delete' ? '继续注销' : '确认'} busy={busy} onPress={() => { void submit(); }} />
    {notice}
  </>;
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <PageScaffold title={titles[mode]} onBack={back}>{content}
      <ConfirmDialog destructive visible={confirmDelete} busy={busy} title="确认注销账号？"
        paragraphs={['注销后会撤销全部会话，清除云端健康记录、餐食照片和 AI 内容缓存，并清理当前设备上的账号数据。账号资料将在 30 天待清理期结束后清理。']}
        confirmLabel="注销账号" cancelLabel="取消" onCancel={() => { if (!busy) setConfirmDelete(false); }}
        onConfirm={() => { setConfirmDelete(false); void run(() => actions.remove(password)); }} />
    </PageScaffold>
  </KeyboardAvoidingView>;
}
const s = StyleSheet.create({
  authScreen: { flex: 1, backgroundColor: colors.background },
  authScroll: { flex: 1, minHeight: 0 },
  authContent: { flexGrow: 1 },
  authColumn: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  authBack: { alignSelf: 'flex-start', marginLeft: -6 },
  authHeader: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 20, marginBottom: 28 },
  authHeading: { flex: 1, gap: 6 },
  authTitle: { color: colors.text, fontSize: 30, lineHeight: 38, fontWeight: '700', letterSpacing: 0.5 },
  authSubtitle: { color: colors.muted, fontSize: 15, lineHeight: 22, letterSpacing: 0.2 },
  authSheet: { flexGrow: 1, backgroundColor: colors.surface, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingTop: 30,
    boxShadow: '0px -1px 0px rgba(23,36,59,0.04), 0px -16px 40px rgba(16,24,40,0.06)' },
  authSheetColumn: { flexGrow: 1 },
  authSpacer: { flexGrow: 1, minHeight: 20 },
  authForm: { gap: 16 },
  authField: { gap: 8 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 4 },
  field: { gap: 8 },
  label: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  authLabel: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600', letterSpacing: 0.2 },
  fieldHint: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  inputFrame: { borderWidth: 1, borderColor: colors.control, borderRadius: 16, paddingLeft: 16, paddingRight: 8, paddingVertical: 3,
    minHeight: 56, justifyContent: 'center', backgroundColor: '#FCFDFE', flexDirection: 'row', alignItems: 'center' },
  // 登录 / 注册的输入框：无重描边的浅色填充，聚焦时变白、加品牌色细边和淡光晕（与食谱搜索框同一种语言）。
  authInputFrame: { minHeight: 54, paddingLeft: 16, paddingRight: 4, gap: 12, backgroundColor: '#F3F6FA', borderColor: '#E6ECF2' },
  inputFocus: { borderColor: colors.action, backgroundColor: colors.surface },
  authInputFocus: { borderColor: mistBlueTheme.focus, backgroundColor: colors.surface, boxShadow: '0px 0px 0px 4px rgba(74,114,155,0.12)' },
  inputError: { borderColor: colors.error },
  authInputError: { borderColor: '#C25454', backgroundColor: '#FDF6F6' },
  input: { flex: 1, padding: 0, includeFontPadding: true, color: colors.text, fontSize: 16 },
  authInput: { minWidth: 0, outlineStyle: 'solid', outlineWidth: 0, color: mistBlueTheme.text },
  visibility: { minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  fieldError: { color: colors.error, fontSize: 13, lineHeight: 20 },
  authError: { color: '#C25454' },
  agreement: { alignItems: 'flex-start' },
  agreementActions: { gap: 12 },
  notice: { color: colors.error, fontSize: 14, lineHeight: 22, textAlign: 'center' },
  syntheticNote: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
