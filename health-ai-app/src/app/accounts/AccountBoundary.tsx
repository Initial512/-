import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import * as Network from 'expo-network';
import { AccountContext, type AccountEntryMode } from '../../application/accounts/context.tsx';
import type { Dataset } from '../../application/accounts/datasets.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import type { CloudSyncController } from '../../application/cloudSync.ts';
import { accountSession as auth, initializeAccountRegistry, closeAccountDataset, activateAccountDataset, currentAccountDatasetDeps, purgeDeletedAccountDatasets, withMaintenance } from '../../application/accounts/runtime.ts';
import { abortAllJobs } from '../../application/jobRunner.ts';
import { accountApiUrl } from '../../config/accountFlags.ts';
import { AccountScreen, type AccountActions } from '../../features/accounts/AccountScreen.tsx';
import { CloudSyncConsentDialog } from '../../features/accounts/CloudSyncConsentDialog.tsx';
import { WelcomeScreen } from '../../features/me/StaticScreens.tsx';
import { StartupFallback } from '../StartupFallback.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import { PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';
import { PageSlides } from '../../ui/navigation/PageSlides.tsx';

const accountPage = [{ key: 'account' }] as const;
const noAccountPages = [] as const;

function MountedApp({ children, mount, unmount }: { children: ReactNode; mount: () => void; unmount: () => void }) {
  useEffect(() => { mount(); return unmount; }, [mount, unmount]);
  return children;
}

export function AccountBoundary({ children, managed, registerBack }: {
  children: ReactNode; managed: boolean; registerBack?: (handler: (() => boolean) | null) => void;
}) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [state, setState] = useState<AccountState>(auth.state);
  useEffect(() => auth.subscribe(setState), []);
  const [screen, setScreen] = useState<'app' | 'auth' | 'account'>('app');
  const [accountEntry, setAccountEntry] = useState<{ mode: AccountEntryMode; slide: boolean }>({ mode: 'login', slide: false });
  const [profileSetupRequired, setProfileSetupRequired] = useState(false);
  const [syncEntry, setSyncEntry] = useState<{ ownerId: string; sync: CloudSyncController } | null>(null);
  const registrationConsentOwner = useRef<string | null>(null);
  const consentCheck = useRef(0);
  const [authMode, setAuthMode] = useState<'login' | 'register' | null>(null);
  const [busy, setBusy] = useState(true);
  const [transitioning, setTransitioning] = useState(false);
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
    const registry = await initializeAccountRegistry();
    const target = await registry.getOrCreate(user.id);
    await activateAccountDataset(target);
    setDataset(target);
    setScreen('app');
    return true;
  }, []);
  const resetSyncEntry = useCallback(() => {
    consentCheck.current += 1;
    registrationConsentOwner.current = null;
    setSyncEntry(null);
    setProfileSetupRequired(false);
  }, []);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await quiesce();
        if (!alive) return;
        await auth.restore({ localFirst: true });
        if (!alive) return;
        await withMaintenance(async () => {
          if (!alive) return;
          await closeAccountDataset();
          await purgeDeletedAccountDatasets();
          await openForCurrentIdentity();
        });
        if (alive) { setState({ ...auth.state }); setBusy(false); }
      } catch { if (alive) { setDataset(null); setScreen('app'); setError('无法打开本机记录，请重试。'); setBusy(false); } }
    })();
    return () => { alive = false; };
    // Resource selection runs only at boot/retry; React state is remounted on switch.
  }, [attempt, openForCurrentIdentity, quiesce]);
  useEffect(() => {
    if (!accountApiUrl()) return;
    const subscription = Network.addNetworkStateListener(info => {
      if (info.isConnected && info.isInternetReachable !== false) void auth.resumeRestoredSession();
    });
    return () => subscription.remove();
  }, []);
  const datasetOwnerCurrent = !!dataset && state.user?.id === dataset.owner_user_id && state.phase !== 'reauth';
  useEffect(() => {
    // Explicit account actions own teardown even if verification publishes a session change first.
    if (!dataset || busy || transitioning || datasetOwnerCurrent) return;
    // The render guard hides the local dataset immediately; drain its lease before the login screen.
    let active = true;
    const closing = withMaintenance(closeAccountDataset);
    abortAllJobs();
    void closing.catch(() => undefined).then(() => {
      if (!active) return;
      resetSyncEntry();
      setDataset(null);
      setAuthMode(null);
      setScreen('auth');
    });
    return () => { active = false; };
  }, [busy, dataset, datasetOwnerCurrent, resetSyncEntry, transitioning]);
  const transition = async (work: () => Promise<unknown>, verifyBeforeClosing = false, finish?: () => Promise<void>) => {
    if (serial.current) throw new Error('账号操作正在进行，请稍后再试');
    serial.current = true;
    setTransitioning(true);
    setError(''); resetSyncEntry();
    let workCompleted = false;
    try {
      if (verifyBeforeClosing) {
        await work();
        workCompleted = true;
      }
      await quiesce();
      const closing = withMaintenance(async () => {
        await closeAccountDataset();
        if (!verifyBeforeClosing) await work();
        workCompleted = true;
        await finish?.();
        await openForCurrentIdentity();
      });
      abortAllJobs();
      await closing;
    } catch (e) {
      // A failed network call never clears or changes dataset ownership.
      const message = e instanceof Error ? e.message : '操作未完成，请重试';
      if (workCompleted) {
        setError(message);
        setDataset(null);
        setScreen('app');
      } else if (screen !== 'auth' && !verifyBeforeClosing) {
        try {
          if (await withMaintenance(openForCurrentIdentity)) setScreen(screen);
          if (screen === 'app') setError(message);
        } catch {
          setError(message);
          setDataset(null);
          setScreen('app');
        }
      }
      throw e;
    } finally {
      setState({ ...auth.state });
      setBusy(false);
      setTransitioning(false);
      serial.current = false;
    }
  };
  const offerSyncConsent = useCallback(async () => {
    const { user, phase } = auth.state;
    if (!user || phase !== 'ready' || !managed || !accountApiUrl()) return;
    const { sync } = currentAccountDatasetDeps();
    if (!sync) return;
    const check = ++consentCheck.current;
    const needed = await sync.shouldOfferConsent().catch(() => null);
    if (needed === true && consentCheck.current === check && auth.state.user?.id === user.id && auth.state.phase === 'ready') {
      setSyncEntry({ ownerId: user.id, sync });
    }
  }, [managed]);
  const markProfileSetupCompleted = useCallback(() => {
    const owner = registrationConsentOwner.current;
    if (!owner || auth.state.user?.id !== owner) return;
    registrationConsentOwner.current = null;
    void offerSyncConsent();
  }, [offerSyncConsent]);
  const actions: AccountActions = {
    login: async (email, password, agreed) => {
      await transition(() => auth.login(email, password, agreed), true);
      void offerSyncConsent();
    },
    register: async (email, password, agreed) => {
      await transition(() => auth.register(email, password, agreed));
      registrationConsentOwner.current = auth.state.user?.id ?? null;
      setProfileSetupRequired(true);
    },
    agree: async () => { await auth.acceptAgreements(); setState({ ...auth.state }); },
    change: async (current, password) => {
      await transition(() => auth.changePassword(current, password), true);
      setError('密码已修改，请使用新密码重新登录。');
    },
    remove: async password => {
      const user = auth.state.user;
      if (!user) throw new Error('请先登录');
      const registry = await initializeAccountRegistry();
      let cleaned = false;
      await transition(() => auth.deleteAccount(password, () => registry.markDeletion(user.id)), true, async () => {
        cleaned = await purgeDeletedAccountDatasets();
      });
      setError(cleaned ? '账号已注销，当前设备上的账号数据已清除。' : '账号已注销，本机数据清理将在下次启动时重试。');
    },
  };
  const runSignOut = async () => {
    if (serial.current) return;
    let confirmed = false;
    await transition(async () => { confirmed = await auth.logout(false); });
    if (!confirmed) setError('已退出本机，服务器会话撤销未确认。');
  };
  const signOutRef = useRef(runSignOut);
  useLayoutEffect(() => {
    signOutRef.current = runSignOut;
  });
  const signOut = useCallback(() => signOutRef.current(), []);
  const closeAccount = useCallback(() => { setError(''); setScreen('app'); }, []);
  const closeAuthForm = useCallback(() => setAuthMode(null), []);
  const handleBack = useCallback(() => {
    if (busy) return true;
    if (screen === 'auth' && authMode) {
      if (!hardwareBack.current?.()) closeAuthForm();
      return true;
    }
    if (screen === 'account') {
      if (!hardwareBack.current?.()) closeAccount();
      return true;
    }
    return false;
  }, [authMode, busy, closeAccount, closeAuthForm, screen]);
  useLayoutEffect(() => {
    registerBack?.(handleBack);
    return () => registerBack?.(null);
  }, [handleBack, registerBack]);
  const markProfileSetupHandled = useCallback(() => setProfileSetupRequired(false), []);
  const open = useCallback((mode?: AccountEntryMode) => {
    setError(''); setState({ ...auth.state });
    setAccountEntry({ mode: mode ?? (auth.state.user ? 'account' : 'login'), slide: mode === 'account' });
    setScreen('account');
  }, []);
  const appVisible = screen === 'app';
  const entry = useMemo(
    () => ({
      user: state.user, phase: state.phase, appVisible, profileSetupRequired,
      markProfileSetupHandled, markProfileSetupCompleted, signOut, open,
    }),
    [appVisible, markProfileSetupCompleted, markProfileSetupHandled, open, profileSetupRequired, signOut, state.phase, state.user],
  );
  const accountScreen = (mode: AccountEntryMode, onBack: () => void) => <AccountScreen key={mode} initialMode={mode} managed={managed}
    state={state} externalMessage={error} registerBack={registerFormBack}
    actions={actions} synthetic={!accountApiUrl()} onBack={onBack} />;
  const showAccountSlide = screen === 'account' && accountEntry.slide;
  return <AccountContext.Provider value={entry}><View style={{ flex: 1, backgroundColor: colors.background }}>
    {!busy && dataset && datasetOwnerCurrent ? <View collapsable={false} style={{ flex: 1, display: screen === 'app' || showAccountSlide ? 'flex' : 'none' }} pointerEvents={screen === 'app' ? 'auto' : 'none'} accessibilityElementsHidden={screen !== 'app'} importantForAccessibility={screen === 'app' ? 'auto' : 'no-hide-descendants'}><MountedApp key={dataset.dataset_id} mount={mount} unmount={unmount}>{children}</MountedApp></View> : null}
    {busy && screen === 'app' ? <StartupFallback initError={null} onRetry={() => undefined} /> : null}
    {screen === 'auth' ? authMode ? accountScreen(authMode, closeAuthForm) : <WelcomeScreen auth={{
      onStart: () => setAuthMode('login'),
      onRegister: () => setAuthMode('register'),
      notice: error,
    }} /> : null}
    {screen === 'app' || showAccountSlide ? <PageSlides pages={showAccountSlide ? accountPage : noAccountPages}
      renderPage={() => accountScreen('account', closeAccount)} /> : null}
    {screen === 'account' && !showAccountSlide ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.background }}>{accountScreen(accountEntry.mode, closeAccount)}</View> : null}
    {!busy && !dataset && screen === 'app' ? <PageScaffold title="本机数据" hideBack><Text>{error}</Text><PillButton label="重试读取" onPress={() => { setBusy(true); setAttempt(v => v + 1); }} /></PageScaffold> : null}
    {!busy && error && dataset && screen === 'app' ? <Text accessibilityRole="alert" style={{ color: colors.text, padding: 16 }}>{error}</Text> : null}
    {!busy && datasetOwnerCurrent && syncEntry && syncEntry.ownerId === dataset?.owner_user_id
      ? <CloudSyncConsentDialog sync={syncEntry.sync} onDecision={enabled => {
        if (!enabled) syncEntry.sync.dismissConsentPrompt();
        setSyncEntry(current => current === syncEntry ? null : current);
      }} /> : null}
  </View></AccountContext.Provider>;
}
