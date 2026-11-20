import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { AccountContext, type AccountEntryMode } from '../../application/accounts/context.tsx';
import type { Dataset, DatasetRegistry } from '../../application/accounts/datasets.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import { accountSession as auth, initializeAccountRegistry, closeAccountDataset, activateAccountDataset, backupLegacyDataset, hasLegacyRecords, withMaintenance } from '../../application/accounts/runtime.ts';
import { accountApiUrl } from '../../config/accountFlags.ts';
import { AccountScreen, HistoryAssociation, type AccountActions } from '../../features/accounts/AccountScreen.tsx';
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
  const [screen, setScreen] = useState<'app' | 'welcome' | 'privacy' | 'account' | 'claim'>('app');
  const [accountMode, setAccountMode] = useState<AccountEntryMode>('login');
  const [welcomeMode, setWelcomeMode] = useState<'login' | 'register' | null>(null);
  const [registeredUserId, setRegisteredUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [claimable, setClaimable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const registry = useRef<DatasetRegistry | null>(null);
  const mounted = useRef(false);
  const hardwareBack = useRef<(() => void) | null>(null);
  const registerFormBack = useCallback((handler: (() => void) | null) => { hardwareBack.current = handler; }, []);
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
    const r = registry.current!;
    const user = auth.state.user;
    if (managed && !user) {
      setDataset(null);
      setWelcomeMode(null);
      setScreen('welcome');
      return;
    }
    let target = user ? await r.owned(user.id) : await r.guest();
    if (!target && user) {
      const canClaim = await r.canClaim(user.id);
      if (managed && (!canClaim || !(await hasLegacyRecords()))) {
        target = await r.select(user.id, 'empty', backupLegacyDataset);
      } else {
        setDataset(null); setClaimable(canClaim); setScreen('claim');
        return;
      }
    }
    if (!target) throw new Error('无法打开账号记录');
    await activateAccountDataset(target);
    setDataset(target); setScreen('app');
  }, [managed]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await quiesce();
        registry.current = await initializeAccountRegistry();
        await auth.restore();
        if (!alive) return;
        await withMaintenance(async () => { await closeAccountDataset(); await openForCurrentIdentity(); });
        if (alive) { setState({ ...auth.state }); setBusy(false); }
      } catch { if (alive) { setDataset(null); setScreen('app'); setError('无法打开本机记录，请重试。'); setBusy(false); } }
    })();
    return () => { alive = false; };
    // Resource selection runs only at boot/retry; React state is remounted on switch.
  }, [attempt, openForCurrentIdentity, quiesce]);
  const transition = async (work: () => Promise<void>, selected?: 'legacy' | 'empty') => {
    if (serial.current) return;
    serial.current = true; setError('');
    await quiesce();
    let workCompleted = false;
    try {
      await withMaintenance(async () => {
        await closeAccountDataset();
        await work();
        workCompleted = true;
        if (selected) {
          const user = auth.state.user;
          if (!user) throw new Error('请重新登录后关联');
          const next = await registry.current!.select(user.id, selected, backupLegacyDataset);
          await activateAccountDataset(next); setDataset(next); setScreen('app');
        } else await openForCurrentIdentity();
      });
    } catch (e) {
      // A failed network call never clears or changes dataset ownership.
      const message = e instanceof Error ? e.message : '操作未完成，请重试';
      if (selected) { setError(message); setScreen('claim'); }
      else if (workCompleted) { setError(message); setDataset(null); setScreen('app'); }
      else if (managed && !auth.state.user) { setDataset(null); }
      else {
        try { await withMaintenance(openForCurrentIdentity); setScreen('account'); }
        catch { setError(message); setDataset(null); setScreen('app'); }
      }
      throw e;
    } finally { setState({ ...auth.state }); setBusy(false); serial.current = false; }
  };
  const actions: AccountActions = {
    login: (email, password) => transition(async () => { await auth.login(email, password); setRegisteredUserId(null); }),
    register: (email, password) => transition(async () => { const user = await auth.register(email, password); setRegisteredUserId(user.id); }),
    change: (current, password) => transition(() => auth.changePassword(current, password)),
    logout: async all => { let confirmed = true; await transition(async () => { confirmed = await auth.logout(all); }); if (!confirmed) setError(managed ? '已退出本机，服务器会话撤销未确认。' : '已退出本机。服务器撤销未确认，可重新登录后退出所有设备。'); },
    remove: password => transition(() => auth.deleteAccount(password)),
    refresh: async () => { try { await auth.me(); } finally { setState({ ...auth.state }); } },
  };
  const closeAccount = useCallback(() => { setError(''); setScreen(managed && !state.user ? 'welcome' : 'app'); }, [managed, state.user]);
  const closeWelcomeForm = useCallback(() => setWelcomeMode(null), []);
  const handleBack = useCallback(() => {
    if (busy || screen === 'claim') return true;
    if (screen === 'privacy') { setScreen('welcome'); return true; }
    if (screen === 'welcome' && welcomeMode) {
      if (hardwareBack.current) hardwareBack.current(); else closeWelcomeForm();
      return true;
    }
    if (screen !== 'account') return false;
    if (hardwareBack.current) hardwareBack.current(); else closeAccount();
    return true;
  }, [busy, closeAccount, closeWelcomeForm, screen, welcomeMode]);
  useEffect(() => {
    registerBack?.(handleBack);
    return () => registerBack?.(null);
  }, [handleBack, registerBack]);
  const entry = { user: state.user, newlyRegistered: !!state.user && state.user.id === registeredUserId,
    open: (mode?: AccountEntryMode) => {
      setError(''); setState({ ...auth.state });
      if (screen === 'welcome' && (mode === 'login' || mode === 'register')) {
        setWelcomeMode(mode);
        return;
      }
      setAccountMode(mode ?? (auth.state.user && auth.state.phase === 'ready' ? 'account' : 'login'));
      setScreen('account');
    } };
  const accountScreen = (mode: AccountEntryMode, inline = false) => <AccountScreen key={mode} initialMode={mode} managed={managed}
    inline={inline} state={state} externalMessage={inline ? undefined : error} registerBack={registerFormBack}
    actions={actions} synthetic={!accountApiUrl()} onBack={inline ? closeWelcomeForm : closeAccount} />;
  return <AccountContext.Provider value={entry}><View style={{ flex: 1, backgroundColor: colors.background }}>
    {!busy && dataset ? <View collapsable={false} style={{ flex: 1, display: screen === 'app' ? 'flex' : 'none' }} pointerEvents={screen === 'app' ? 'auto' : 'none'} accessibilityElementsHidden={screen !== 'app'} importantForAccessibility={screen === 'app' ? 'auto' : 'no-hide-descendants'}><MountedApp key={dataset.dataset_id} mount={mount} unmount={unmount}>{children}</MountedApp></View> : null}
    {busy && screen === 'app' ? <StartupFallback initError={null} onRetry={() => undefined} /> : null}
    {screen === 'welcome' ? <WelcomeScreen notice={error} authForm={welcomeMode ? accountScreen(welcomeMode, true) : undefined}
      onPrivacy={() => setScreen('privacy')} /> : null}
    {screen === 'privacy' ? <PrivacyScreen onBack={() => setScreen('welcome')} managed /> : null}
    {screen === 'account' ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.background }}>{accountScreen(accountMode)}</View> : null}
    {screen === 'claim' ? <HistoryAssociation canClaim={claimable} error={error} busy={busy} onChoose={choice => { void transition(async () => undefined, choice).catch(() => undefined); }} /> : null}
    {!busy && !dataset && screen === 'app' ? <PageScaffold title="本机数据" hideBack><Text>{error}</Text><PillButton label="重试读取" onPress={() => { setBusy(true); setAttempt(v => v + 1); }} /></PageScaffold> : null}
    {!busy && error && dataset && screen === 'app' ? <Text accessibilityRole="alert" style={{ color: colors.text, padding: 16 }}>{error}</Text> : null}
  </View></AccountContext.Provider>;
}
