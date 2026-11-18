import { useState } from 'react';
import { Text } from 'react-native';
import { runBackupDeviceChecks } from '../../application/accounts/backupDeviceChecks.ts';
import { runAccountDeviceChecks } from '../../application/accounts/deviceChecks.ts';
import { PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';
export function AccountDeviceChecks({ onDone }: { onDone: () => void }) {
  const [message, setMessage] = useState('仅独立测试包使用合成数据，不触碰正式App。首次运行会停在KILL_READY，请强制停止测试包再重开继续。');
  const [busy, setBusy] = useState(false);
  return <PageScaffold title="账号隔离真机验收" hideBack><Text>{message}</Text><PillButton label="开始 / 继续验收" busy={busy} onPress={() => { setBusy(true); void runAccountDeviceChecks(setMessage).catch(error => setMessage(`FAIL：${error instanceof Error ? error.message : '检查失败'}`)).finally(() => setBusy(false)); }} /><PillButton label="备份与恢复补充验收" disabled={busy} onPress={() => { setBusy(true); void runBackupDeviceChecks(setMessage).catch(error => setMessage(`FAIL：${error instanceof Error ? error.message : "检查失败"}`)).finally(() => setBusy(false)); }} /><PillButton label="进入账号界面" disabled={busy} onPress={onDone} /></PageScaffold>;
}
