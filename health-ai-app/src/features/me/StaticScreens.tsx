import { OnboardingButton, OnboardingScaffold } from '../health/OnboardingUI.tsx';
import { ProfileSummary } from '../health/ProfileSummary.tsx';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackgroundWash, WelcomeBrand } from '../../ui/oura/Texture.tsx';
import { Card, colors, FadeIn, rootTitleStyle } from '../../ui/oura/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { APP_VERSION, ANDROID_VERSION_CODE } from '../../app/version.ts';
import type { MeRow } from '../../app/featureFlags.ts';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';

/** W1 欢迎·隐私（W1-13）：只在第一次打开时出现，不放 Key 输入；返回键退出 App（它是根页）。 */
export function WelcomeScreen({ onStart, onPrivacy }: { onStart: () => void; onPrivacy: () => void }) {
  const t = useTextStyles();
  return <OnboardingScaffold brand={<WelcomeBrand />} title="轻食记" footer={<OnboardingButton primary label="开始建档" onPress={onStart} />}>
    <Text style={[t.body, { fontSize: 18, lineHeight: 28 }]}>拍一张照片，记下这一餐。</Text>
    <PillButton variant="text" label="查看隐私说明" onPress={onPrivacy} />
  </OnboardingScaffold>;
}

/** M5 隐私说明（W1-13）：只写现在真有的数据；日报的发送说明等日报上线再加。 */
export function PrivacyScreen({ onBack }: { onBack: () => void }) {
  const t = useTextStyles();
  const block = (title: string, lines: string[]) => <View style={{ gap: 6 }}>
    <Text accessibilityRole="header" style={[t.body, { fontWeight: '600' }]}>{title}</Text>
    {lines.map((l) => <Text key={l} style={t.body}>{l}</Text>)}
  </View>;
  return <PageScaffold title="隐私说明" onBack={onBack}>
    {block('本机数据', ['健康档案、餐食记录和照片保存在这台手机。没有备份时，卸载或清除应用数据会丢失记录。', 'App 没有账号，也没有自有服务器。'])}
    {block('发送与费用', ['只有确认识别后，当前餐食照片和必要提示才会直接发送给 DeepSeek，不经过 App 服务器。', '测试 Key 会发送一张内置测试图，不会发送你的餐食照片；测试可能产生费用，由你的 DeepSeek 账户承担。', '识别最多自动重试两次。自动重试、手动重试都可能产生费用；请求结果不确定时再次发送，也可能重复计费。', '测试 Key 不会授权排队照片。每张餐食照片都要单独确认费用后才发送。'])}
    {block('Key', ['Key 保存在系统安全存储中，不进入数据库、日志或备份。', '删除 Key 后不会开始新的识别；已有餐食记录和排队照片仍保存在本机。'])}
    {block('记录与估算', ['删除餐食会一并删除照片、识别结果和食物明细，且无法撤销。已经发出的请求无法收回，仍可能继续处理或产生费用。', '识别结果是照片估算，不是实测或医学诊断。'])}
    <Text style={t.note}>DeepSeek 如何处理收到的数据，以 DeepSeek 官方隐私政策为准。</Text>
  </PageScaffold>;
}

/** M1 我的：档案卡、设置入口与版本信息。 */
export function MeScreen({ planning = null, now, onEditProfile, onWeightTrend, onOpen, onSettings }: { planning?: PlanningState | null; now: number; onEditProfile?: (step: number) => void; onWeightTrend?: () => void; onOpen: (row: MeRow) => void; onSettings: () => void }) {
  const inset = useSafeAreaInsets();
  return <View style={{flex: 1, backgroundColor: colors.background, paddingTop: inset.top}}>
    <BackgroundWash />
    <View style={s.meHeader}>
      <Text accessibilityRole="header" style={s.meTitle}>我的</Text>
    </View>
    <ScrollView contentContainerStyle={[s.meContent, {paddingBottom: inset.bottom + 32}]}>
      <FadeIn>
        <ProfileSummary onWeightTrend={onWeightTrend} variant="oura" state={planning} now={now} onView={() => onOpen('health')} onEdit={(step) => onEditProfile ? onEditProfile(step) : onOpen('health')} />
      </FadeIn>
      <Card style={{paddingHorizontal: 20}}>
        <Pressable accessibilityRole="button" accessibilityLabel="设置" onPress={onSettings}
          style={({pressed}) => [s.settingRow, {opacity: pressed ? 0.55 : 1}]}>
          <View style={s.settingIcon}><Icon name="settings" color={colors.lavender} size={20} /></View>
          <Text style={s.settingLabel}>设置</Text>
          <Icon name="chevron" color={colors.subtle} size={18} />
        </Pressable>
      </Card>
      <Text style={s.version}>轻食记 {APP_VERSION}（{ANDROID_VERSION_CODE}）</Text>
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  meHeader: { paddingTop: 24, paddingBottom: 8, minHeight: 72, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 14 },
  meTitle: rootTitleStyle,
  meContent: { paddingHorizontal: 20, paddingTop: 8, gap: 26, width: '100%', maxWidth: 600, alignSelf: 'center' },
  settingIcon: { width: 20, height: 24, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  settingLabel: { color: colors.text, fontSize: 14, lineHeight: 22, flex: 1, fontWeight: '500' },
  version: { color: colors.subtle, fontSize: 12, textAlign: 'center' },
});
