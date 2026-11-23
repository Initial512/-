import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { AccountContext, type AccountEntryMode } from '../../application/accounts/context.tsx';
import type { Dataset } from '../../application/accounts/datasets.ts';
import { hasCurrentAgreements } from '../../application/accounts/agreements.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import { accountSession as auth, initializeAccountRegistry, closeAccountDataset, activateAccountDataset, withMaintenance } from '../../application/accounts/runtime.ts';
import { accountApiUrl } from '../../config/accountFlags.ts';
import { AccountScreen, type AccountActions } from '../../features/accounts/AccountScreen.tsx';
import { PrivacyScreen, WelcomeScreen } from '../../features/me/StaticScreens.tsx';
import { StartupFallback } from '../StartupFallback.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import { PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';

function MountedApp({ children, mount, unmount }: { children: ReactNode; mount: () => void; unmount: () => void }) {
  useEffect(() => { mount(); return unmount; }, [mount, unmount]);
  return children;
}
export function AccountBoundary({ children, managed, registerBack }: {
  children: ReactNode; managed: boolean; registerBack?: (handler: (() => boolean) | null) => void;
}) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [state, setState] = useState<AccountState>(auth.state);
  const [screen, setScreen] = useState<'app' | 'auth' | 'privacy' | 'account' | 'agreements'>('app');
  const [accountMode, setAccountMode] = useState<AccountEntryMode>('login');
  const [profileSetupRequired, setProfileSetupRequired] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register' | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(false);
  const hardwareBack = useRef<(() => boolean) | null>(null);
  const registerFormBack = useCallback((handler: (() => boolean) | null) => { hardwareBack.current = handler; }, []);
  const resolver = useRef<(() => void) | null>(null);
  const serial = useRef(false);
  const mount = useCallback(() => { mounted.current = true; }, []);
  const unmount = useCallback(() => { mounted.current = false; resolver.current?.(); resolver.current = null; }, []);
  const quiesce = useCallback(async () => {
    const wait = mounted.current ? new Promise<void>(resolve => { resolver.current = resolve; }) : Promise.resolve();
    setBusy(true);
    await wait;
  }, []);
  const openForCurrentIdentity = useCallback(async () => {
    const { user, phase } = auth.state;
    if (!user || phase === 'reauth') {
      setDataset(null);
      setAuthMode(null);
      setScreen('auth');
      return false;
    }
    // Older servers omit the receipt field. The verified owner can still use local records.
    if (phase === 'ready' && user.agreements !== undefined && !hasCurrentAgreements(user.agreements)) {
      setDataset(null);
      setScreen('agreements');
      return false;
    }
    const registry = await initializeAccountRegistry();
    const target = await registry.getOrCreate(user.id);
    await activateAccountDataset(target);
    setDataset(target);
    setScreen('app');
    return true;
  }, []);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await quiesce();
        if (!alive) return;
        await auth.restore();
        if (!alive) return;
        await withMaintenance(async () => {
          if (!alive) return;
          await closeAccountDataset();
          await openForCurrentIdentity();
        });
        if (alive) { setState({ ...auth.state }); setBusy(false); }
      } catch { if (alive) { setDataset(null); setScreen('app'); setError('无法打开本机记录，请重试。'); setBusy(false); } }
    })();
    return () => { alive = false; };
    // Resource selection runs only at boot/retry; React state is remounted on switch.
  }, [attempt, openForCurrentIdentity, quiesce]);
  const transition = async (work: () => Promise<unknown>, verifyBeforeClosing = false) => {
    if (serial.current) return;
    serial.current = true; setError('');
    let workCompleted = false;
    try {
      if (verifyBeforeClosing) {
        await work();
        workCompleted = true;
      }
      await quiesce();
      await withMaintenance(async () => {
        await closeAccountDataset();
        if (!verifyBeforeClosing) await work();
        workCompleted = true;
        await openForCurrentIdentity();
      });
    } catch (e) {
      // A failed network call never clears or changes dataset ownership.
      const message = e instanceof Error ? e.message : '操作未完成，请重试';
      if (workCompleted) {
        setError(message);
        setDataset(null);
        setScreen('app');
      } else if (screen === 'account' && !verifyBeforeClosing) {
        try {
          if (await withMaintenance(openForCurrentIdentity)) setScreen('account');
        } catch {
          setError(message);
          setDataset(null);
          setScreen('app');
        }
      }
      throw e;
    } finally { setState({ ...auth.state }); setBusy(false); serial.current = false; }
  };
  const actions: AccountActions = {
    login: async (email, password) => { setProfileSetupRequired(false); await transition(() => auth.login(email, password)); },
    register: async (email, password) => { await transition(() => auth.register(email, password)); setProfileSetupRequired(true); },
    agree: () => transition(() => auth.acceptAgreements(), true),
    change: async (current, password) => {
      await transition(() => auth.changePassword(current, password), true);
      setError('密码已修改，请使用新密码重新登录。');
    },
    logout: async all => {
      let confirmed = false;
      await transition(async () => { confirmed = await auth.logout(all); });
      if (!confirmed) setError('已退出本机，服务器会话撤销未确认。');
    },
    remove: async password => {
      await transition(() => auth.deleteAccount(password), true);
      setError('账号已注销。本机记录仍保留，此账号已无法重新登录。');
    },
  };
  const closeAccount = useCallback(() => { setError(''); setScreen('app'); }, []);
  const closeAuthForm = useCallback(() => setAuthMode(null), []);
  const openPrivacy = useCallback(() => setScreen('privacy'), []);
  const closePrivacy = useCallback(() => setScreen('auth'), []);
  const handleBack = useCallback(() => {
    if (busy) return true;
    if (screen === 'privacy') { closePrivacy(); return true; }
    if (screen === 'auth' && authMode) {
      if (!hardwareBack.current?.()) closeAuthForm();
      return true;
    }
    if (screen === 'agreements') return hardwareBack.current?.() ?? true;
    if (screen === 'account') {
      if (!hardwareBack.current?.()) closeAccount();
      return true;
    }
    return false;
  }, [authMode, busy, closeAccount, closeAuthForm, closePrivacy, screen]);
  useEffect(() => {
    registerBack?.(handleBack);
    return () => registerBack?.(null);
  }, [handleBack, registerBack]);
  const markProfileSetupHandled = useCallback(() => setProfileSetupRequired(false), []);
  const entry = { user: state.user, phase: state.phase, profileSetupRequired, markProfileSetupHandled,
    open: (mode?: AccountEntryMode) => {
      setError(''); setState({ ...auth.state });
      setAccountMode(mode ?? (auth.state.user ? 'account' : 'login'));
      setScreen('account');
    } };
  const accountScreen = (mode: AccountEntryMode | 'agreements', inline = false) => <AccountScreen key={mode} initialMode={mode} managed={managed}
    state={state} externalMessage={inline ? undefined : error} registerBack={registerFormBack} inline={inline}
    actions={actions} synthetic={!accountApiUrl()} onBack={inline ? closeAuthForm : mode === 'agreements' ? () => undefined : closeAccount} />;
  return <AccountContext.Provider value={entry}><View style={{ flex: 1, backgroundColor: colors.background }}>
    {!busy && dataset ? <View collapsable={false} style={{ flex: 1, display: screen === 'app' ? 'flex' : 'none' }} pointerEvents={screen === 'app' ? 'auto' : 'none'} accessibilityElementsHidden={screen !== 'app'} importantForAccessibility={screen === 'app' ? 'auto' : 'no-hide-descendants'}><MountedApp key={dataset.dataset_id} mount={mount} unmount={unmount}>{children}</MountedApp></View> : null}
    {busy && screen === 'app' ? <StartupFallback initError={null} onRetry={() => undefined} /> : null}
    {screen === 'auth' ? <WelcomeScreen onPrivacy={openPrivacy} auth={{
      onLogin: () => setAuthMode('login'), onRegister: () => setAuthMode('register'),
      form: authMode ? accountScreen(authMode, true) : undefined, notice: error,
    }} /> : null}
    {screen === 'agreements' ? accountScreen('agreements') : null}
    {screen === 'privacy' ? <PrivacyScreen onBack={closePrivacy} managed={managed} /> : null}
    {screen === 'account' ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.background }}>{accountScreen(accountMode)}</View> : null}
    {!busy && !dataset && screen === 'app' ? <PageScaffold title="本机数据" hideBack><Text>{error}</Text><PillButton label="重试读取" onPress={() => { setBusy(true); setAttempt(v => v + 1); }} /></PageScaffold> : null}
    {!busy && error && dataset && screen === 'app' ? <Text accessibilityRole="alert" style={{ color: colors.text, padding: 16 }}>{error}</Text> : null}
  </View></AccountContext.Provider>;
}
