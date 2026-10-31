import { ProfileSummary } from '../health/ProfileSummary.tsx';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { StyleSheet, Text, View } from 'react-native';
import { APP_VERSION, ANDROID_VERSION_CODE } from '../../app/version.ts';
import type { MeRow } from '../../app/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import { Callout, PageScaffold, Panel, PillButton, SettingsRow, SwitchRow, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

/** W1 欢迎·隐私（W1-13）：只在第一次打开时出现，不放 Key 输入；返回键退出 App（它是根页）。 */
export function WelcomeScreen({ onStart, onPrivacy }: { onStart: () => void; onPrivacy: () => void }) {
  const t = useTextStyles();
  const { colors } = useMoonlight();
  const points = ['照片和记录默认存在这台手机里', 'AI 识别时，会把这一餐的照片发给 DeepSeek', 'AI 只做估算，不是医学诊断', '识别要用你自己的 DeepSeek Key，之后在「我的」里设置'];
  return <PageScaffold title="AI 健康管理" hideBack footer={<PillButton variant="primary" label="开始建档" onPress={onStart} />}>
    <Text style={[t.body, { fontSize: 18, lineHeight: 28 }]}>拍一张照片，记下这一餐。</Text>
    <Panel>
      {points.map((p, i) => <View key={p} style={[s.point, i < points.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.rule }]}>
        <View style={[s.bullet, { backgroundColor: colors.outline }]} /><Text style={[t.body, { flex: 1 }]}>{p}</Text>
      </View>)}
    </Panel>
    <PillButton variant="text" label="查看隐私说明" onPress={onPrivacy} />
  </PageScaffold>;
}

/** M5 隐私说明（W1-13）：只写现在真有的数据；日报的发送说明等日报上线再加。 */
export function PrivacyScreen({ onBack }: { onBack: () => void }) {
  const t = useTextStyles();
  const block = (title: string, lines: string[]) => <View style={{ gap: 6 }}>
    <Text accessibilityRole="header" style={[t.body, { fontWeight: '600' }]}>{title}</Text>
    {lines.map((l) => <Text key={l} style={t.body}>{l}</Text>)}
  </View>;
  return <PageScaffold title="隐私说明" onBack={onBack}>
    <Text style={t.body}>AI 健康管理没有账号，也没有自己的服务器。</Text>
    {block('存在哪里', ['健康档案、餐食记录和照片都存在这台手机里。没有备份时，卸载或清除数据会丢失记录。'])}
    {block('发给谁', ['拍照识别时，照片和必要的提示会直接发给 DeepSeek，不经过我们的服务器。', '测试 Key 时，会发一张内置的测试图，不发你的照片。'])}
    {block('你的 Key', ['Key 存在系统安全存储里，不进数据库、日志或备份。'])}
    {block('不做什么', ['不做医学诊断，不收集账号，不把你的数据传到我们的服务器。'])}
    <Text style={t.note}>DeepSeek 如何处理收到的数据，以 DeepSeek 官方隐私政策为准。</Text>
  </PageScaffold>;
}

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = { none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停', loading: '读取中', error: '读取失败' };

/** M1 我的（W1-10）：整页；没做好的行不显示。 */
export function MeScreen({ rows, keyStatus, planning = null, now, onEditProfile, onBack, onOpen }: { rows: MeRow[]; keyStatus: KeyStatusKind | 'loading' | 'error'; planning?: PlanningState | null; now: number; onEditProfile?: (step: number) => void; onBack: () => void; onOpen: (row: MeRow) => void }) {
  const t = useTextStyles();
  const { reducedGlass, setReducedGlass } = useMoonlight();
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', reminders: '提醒与时间规则', data: '数据与隐私', privacy: '隐私说明', help: '使用帮助', internal: '内部诊断' };
  const settingsRows=rows.filter((row)=>row!=='health');
  const icon = { aiKey: 'key', health: 'person', reminders: 'calendar', data: 'shield', privacy: 'shield', help: 'details', internal: 'settings' } as const;
  return <PageScaffold title="我的" onBack={onBack}>
    <Callout body="没有账号。档案、餐食和照片都存在这台手机里。" />
    <ProfileSummary state={planning} now={now} onEdit={(step) => onEditProfile ? onEditProfile(step) : onOpen('health')} />
    <Panel>
      {settingsRows.map((r, i) => <SettingsRow key={r} icon={icon[r]} label={label[r]} last={i === settingsRows.length - 1}
        value={r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : r === 'internal' ? '内部测试版' : null} onPress={() => onOpen(r)} />)}
    </Panel>
    <Panel><SwitchRow label="减少透明效果" detail="只在这次打开 App 时有效" value={reducedGlass} onValueChange={setReducedGlass} last /></Panel>
    <Text style={[t.small, { textAlign: 'center' }]}>AI 健康管理 {APP_VERSION}（{ANDROID_VERSION_CODE}）</Text>
  </PageScaffold>;
}

const s = StyleSheet.create({
  point: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  bullet: { width: 6, height: 6, borderRadius: 3 },
});
