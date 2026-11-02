import { ProfileSummary } from '../health/ProfileSummary.tsx';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { GlassSurface } from '../../ui/moonlight/Glass.tsx';
import { Card, colors, FadeIn, SectionHeader } from '../../ui/oura/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { APP_VERSION, ANDROID_VERSION_CODE } from '../../app/version.ts';
import type { MeRow } from '../../app/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import { PageScaffold, Panel, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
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
  const { reducedGlass, setReducedGlass } = useMoonlight();
  const inset = useSafeAreaInsets();
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', reminders: '提醒与时间规则', data: '数据与隐私', privacy: '隐私说明', help: '使用帮助', internal: '内部诊断' };
  const settingsRows = rows.filter((row) => row !== 'health');
  const icon = { aiKey: 'key', health: 'person', reminders: 'calendar', data: 'shield', privacy: 'shield', help: 'details', internal: 'settings' } as const;
  return <View style={{flex: 1, backgroundColor: colors.background, paddingTop: inset.top}}>
    <View pointerEvents="none" style={s.wash}><Svg width="100%" height="100%"><Defs><LinearGradient id="meWash" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#E0F0FF" /><Stop offset="1" stopColor={colors.background} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#meWash)" /></Svg></View>
    <View style={s.meHeader}>
      <Pressable accessibilityRole="button" accessibilityLabel="返回上一页" onPress={onBack} style={({pressed}) => [s.back, {opacity: pressed ? 0.55 : 1}]}><GlassSurface radius={24} style={s.backSurface}><Icon name="back" color={colors.text} size={22} /></GlassSurface></Pressable>
      <Text accessibilityRole="header" style={s.meTitle}>我的</Text>
    </View>
    <ScrollView contentContainerStyle={[s.meContent, {paddingBottom: inset.bottom + 32}]}>
      <FadeIn>
        <View style={s.intro}>
          <Text style={s.introTitle}>你的健康，由你掌握。</Text>
          <Text style={s.introCopy}>没有账号。档案、餐食和照片都存在这台手机里。</Text>
        </View>
        <ProfileSummary variant="oura" state={planning} now={now} onEdit={(step) => onEditProfile ? onEditProfile(step) : onOpen('health')} />
      </FadeIn>
      <View style={{gap: 12}}>
        <SectionHeader title="设置" />
        <Card style={{paddingHorizontal: 18}}>
          {settingsRows.map((r, i) => <Pressable key={r} accessibilityRole="button" accessibilityLabel={[label[r], r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : r === 'internal' ? '内部测试版' : null].filter(Boolean).join('，')} onPress={() => onOpen(r)}
            style={({pressed}) => [s.settingRow, i < settingsRows.length - 1 && s.divider, {opacity: pressed ? 0.55 : 1}]}>
            <View style={[s.settingIcon, {backgroundColor: r === 'aiKey' ? '#EFF4FF' : r === 'data' || r === 'privacy' ? '#ECF8F2' : '#F4EFFF'}]}><Icon name={icon[r]} color={r === 'aiKey' ? colors.blue : r === 'data' || r === 'privacy' ? colors.sage : colors.lavender} size={20} /></View>
            <Text style={s.settingLabel}>{label[r]}</Text>
            {r === 'aiKey' || r === 'internal' ? <Text style={s.settingValue}>{r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : '内部测试版'}</Text> : null}
            <Icon name="chevron" color={colors.subtle} size={18} />
          </Pressable>)}
        </Card>
      </View>
      <View style={{gap: 12}}>
        <SectionHeader title="显示" />
        <Card style={{paddingHorizontal: 18}}>
          <View style={s.settingRow}>
            <View style={{flex: 1, gap: 4}}><Text style={s.settingLabel}>减少透明效果</Text><Text style={s.settingValue}>只在这次打开 App 时有效</Text></View>
            <Switch value={reducedGlass} onValueChange={setReducedGlass} accessibilityLabel="减少透明效果，只在这次打开 App 时有效" trackColor={{true: colors.sage, false: colors.border}} />
          </View>
        </Card>
      </View>
      <Text style={s.version}>AI 健康管理 {APP_VERSION}（{ANDROID_VERSION_CODE}）</Text>
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  wash: { position: 'absolute', top: 0, left: 0, right: 0, height: 310 },
  meHeader: { minHeight: 72, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 14 },
  back: { width: 46, height: 46 }, backSurface: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  meTitle: { color: colors.text, fontSize: 28, fontWeight: '700' },
  meContent: { paddingHorizontal: 20, paddingTop: 8, gap: 26, width: '100%', maxWidth: 600, alignSelf: 'center' },
  intro: { paddingTop: 4, paddingBottom: 22, gap: 7 },
  introTitle: { color: colors.text, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  introCopy: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  settingIcon: { width: 34, height: 34, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  settingLabel: { color: colors.text, fontSize: 14, lineHeight: 22, flex: 1, fontWeight: '500' },
  settingValue: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  version: { color: colors.subtle, fontSize: 12, textAlign: 'center' },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  bullet: { width: 6, height: 6, borderRadius: 3 },
});
