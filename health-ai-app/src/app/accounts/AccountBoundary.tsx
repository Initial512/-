import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { AccountContext } from '../../application/accounts/context.tsx';
import type { Dataset, DatasetRegistry } from '../../application/accounts/datasets.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import { accountSession as auth, initializeAccountRegistry, closeAccountDataset, activateAccountDataset, backupLegacyDataset, withMaintenance } from '../../application/accounts/runtime.ts';
import { accountApiUrl } from '../../config/accountFlags.ts';
import { AccountScreen, HistoryAssociation, type AccountActions } from '../../features/accounts/AccountScreen.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import { PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';

function MountedApp({ children, mount, unmount }: { children: ReactNode; mount: () => void; unmount: () => void }) {
  useEffect(() => { mount(); return unmount; }, [mount, unmount]);
  return children;
}
export function AccountBoundary({ children }: { children: ReactNode }) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [state, setState] = useState<AccountState>(auth.state);
  const [screen, setScreen] = useState<'app' | 'account' | 'claim'>('app');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [claimable, setClaimable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const registry = useRef<DatasetRegistry | null>(null);
  const mounted = useRef(false);
  const hardwareBack = useRef<(() => void) | null>(null);
  const registerBack = useCallback((handler: (() => void) | null) => { hardwareBack.current = handler; }, []);
  const resolver = useRef<(() => void) | null>(null);
  const serial = useRef(false);
  const mount = useCallback(() => { mounted.current = true; }, []);
  const unmount = useCallback(() => { mounted.current = false; resolver.current?.(); resolver.current = null; }, []);
  const quiesce = async () => {
    const wait = mounted.current ? new Promise<void>(resolve => { resolver.current = resolve; }) : Promise.resolve();
    setBusy(true);
    await wait;
  };
  const openForCurrentIdentity = async () => {
    const r = registry.current!;
    const user = auth.state.user;
    const target = user ? await r.owned(user.id) : await r.guest();
    if (!target) {
      setDataset(null); setClaimable(await r.canClaim(user!.id)); setScreen('claim');
      return;
    }
    await activateAccountDataset(target);
    setDataset(target); setScreen('app');
  };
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
      } catch { if (alive) { setError('本机账号数据读取失败，记录未删除，请重试'); setBusy(false); } }
    })();
    return () => { alive = false; };
    // Resource selection runs only at boot/retry; React state is remounted on switch.
  }, [attempt]);
  const transition = async (work: () => Promise<void>, selected?: 'legacy' | 'empty') => {
    if (serial.current) return;
    serial.current = true; setError('');
    await quiesce();
    try {
      await withMaintenance(async () => {
        await closeAccountDataset();
        await work();
        if (selected) {
          const user = auth.state.user;
          if (!user) throw new Error('请重新登录后关联');
          const next = await registry.current!.select(user.id, selected, backupLegacyDataset);
          await activateAccountDataset(next); setDataset(next); setScreen('app');
        } else await openForCurrentIdentity();
      });
    } catch (e) {
      // A failed network call never clears or changes dataset ownership.
      setError(e instanceof Error ? e.message : '操作未完成，请重试');
      if (selected) setScreen('claim');
      else {
        try { await withMaintenance(openForCurrentIdentity); setScreen('account'); }
        catch { setDataset(null); }
      }
      throw e;
    } finally { setState({ ...auth.state }); setBusy(false); serial.current = false; }
  };
  const actions: AccountActions = {
    login: (email, password) => transition(async () => { await auth.login(email, password); }),
    register: (email, password) => transition(async () => { await auth.register(email, password); }),
    change: (current, password) => transition(() => auth.changePassword(current, password)),
    logout: async all => { let confirmed = true; await transition(async () => { confirmed = await auth.logout(all); }); if (!confirmed) setError('已退出本机。服务器撤销未确认，可重新登录后退出所有设备。'); },
    remove: password => transition(() => auth.deleteAccount(password)),
    refresh: async () => { try { await auth.me(); } finally { setState({ ...auth.state }); } },
  };
  const entry = { user: state.user, logout: () => actions.logout(false), handleBack: () => { if (busy || screen === 'claim') return true; if (screen !== 'account') return false; if (hardwareBack.current) hardwareBack.current(); else setScreen('app'); return true; }, open: () => { setError(''); setState({ ...auth.state }); setScreen('account'); } };
  return <AccountContext.Provider value={entry}><View style={{ flex: 1, backgroundColor: colors.background }}>
    {!busy && dataset ? <View collapsable={false} style={{ flex: 1, display: screen === 'app' ? 'flex' : 'none' }} pointerEvents={screen === 'app' ? 'auto' : 'none'} accessibilityElementsHidden={screen !== 'app'} importantForAccessibility={screen === 'app' ? 'auto' : 'no-hide-descendants'}><MountedApp key={dataset.dataset_id} mount={mount} unmount={unmount}>{children}</MountedApp></View> : null}
    {busy ? <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 }}><ActivityIndicator /><Text style={{ color: colors.text }}>正在安全切换本机数据…</Text></View> : null}
    {!busy && screen === 'account' ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.background }}><AccountScreen key={state.user?.id ?? 'signed-out'} state={state} externalMessage={error} registerBack={registerBack} actions={actions} synthetic={!accountApiUrl()} onBack={() => setScreen('app')} /></View> : null}
    {!busy && screen === 'claim' ? <HistoryAssociation canClaim={claimable} error={error} onChoose={choice => { void transition(async () => undefined, choice).catch(() => undefined); }} /> : null}
    {!busy && !dataset && screen !== 'claim' && screen !== 'account' ? <PageScaffold title="本机数据" hideBack><Text>{error}</Text><PillButton label="重试读取" onPress={() => { setBusy(true); setAttempt(v => v + 1); }} /></PageScaffold> : null}
    {!busy && error && dataset && screen === 'app' ? <Text accessibilityRole="alert" style={{ color: colors.text, padding: 16 }}>{error}</Text> : null}
  </View></AccountContext.Provider>;
}
