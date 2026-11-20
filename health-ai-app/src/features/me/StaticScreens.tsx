import { useAccountEntry } from '../../application/accounts/context.tsx';
import type { ReactNode } from 'react';
import { OnboardingButton } from '../health/OnboardingUI.tsx';
import { ProfileSummary } from '../health/ProfileSummary.tsx';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { Card, colors, FadeIn, rootTitleStyle } from '../../ui/qingshi/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { APP_VERSION } from '../../config/appMetadata.ts';
import type { MeRow } from '../../config/featureFlags.ts';
import { privacySendLine } from '../meals/consentCopy.ts';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';

/** W1 欢迎·隐私（W1-13）：只在第一次打开时出现，不放 Key 输入；返回键退出 App（它是根页）。 */
export function WelcomeScreen({ onStart, onPrivacy, notice, authForm }: { onStart?: () => void; onPrivacy: () => void; notice?: string; authForm?: ReactNode }) {
  const account = useAccountEntry();
  const showAuth = !!account && !account.user;
  const inset = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const availableWidth = width - inset.left - inset.right - 48;
  const artworkScale = authForm ? 0.25 : showAuth || fontScale > 1.3 ? 0.34 : 0.46;
  const artworkSize = Math.min(authForm ? 156 : showAuth ? 260 : 320, availableWidth,
    Math.max(authForm ? 96 : 128, (height - inset.top - inset.bottom) * artworkScale));
  return <KeyboardAvoidingView style={welcome.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <BackgroundWash />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[welcome.content, showAuth && welcome.authContent, { paddingTop: inset.top + 24, paddingBottom: Math.max(inset.bottom, 16), paddingLeft: inset.left + 24, paddingRight: inset.right + 24 }]}>
      <View style={[welcome.hero, showAuth && welcome.authHero]}>
        <View style={welcome.copy}>
          <Text accessibilityRole="header" style={[welcome.title, showAuth && welcome.authTitle]}>轻食记</Text>
          <Text style={welcome.tagline}>拍一张照片，记下这一餐。</Text>
        </View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[welcome.artwork, { width: artworkSize, height: artworkSize }]}>
          <View style={welcome.plate} />
          <Image source={require('../../../assets/brand/foreground.png')} resizeMode="contain" style={welcome.mascot} />
        </View>
      </View>
      {showAuth ? <View style={[welcome.authActions, { width: Math.min(320, availableWidth) }]}>
        {authForm ?? <>
          <PillButton variant="primary" label="登录" onPress={() => account.open('login')} />
          <PillButton label="注册" onPress={() => account.open('register')} />
          <PillButton variant="text" label="查看隐私说明" onPress={onPrivacy} />
        </>}
        {notice ? <Text accessibilityRole="alert" style={welcome.notice}>{notice}</Text> : null}
      </View> : <View style={welcome.actions}>
        <PillButton variant="text" label="查看隐私说明" onPress={onPrivacy} />
        {account?.user ? <PillButton label={`账号：${account.user.email ?? "本机账号"}`} onPress={() => account.open()} /> : null}
        {onStart ? <OnboardingButton primary label="开始建档" onPress={onStart} /> : null}
      </View>}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const welcome = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, width: '100%', maxWidth: 460, alignSelf: 'center', gap: 20 },
  hero: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 24 },
  authContent: { justifyContent: 'center', gap: 12 },
  authHero: { flexGrow: 0, gap: 12 },
  authActions: { alignSelf: 'center', gap: 10 },
  notice: { color: colors.text, fontSize: 14, textAlign: 'center' },
  copy: { alignSelf: 'stretch', alignItems: 'center', gap: 8 },
  title: { fontSize: 40, fontWeight: '800', letterSpacing: -0.8, color: colors.text, textAlign: 'center' },
  authTitle: { fontSize: 32 },
  tagline: { fontSize: 17, lineHeight: 26, color: colors.muted, textAlign: 'center' },
  artwork: { alignItems: 'center', justifyContent: 'center' },
  plate: { position: 'absolute', width: '76%', aspectRatio: 1, borderRadius: 999, backgroundColor: '#F9FCFF', borderWidth: 1, borderColor: colors.border },
  mascot: { width: '120%', height: '120%' },
  actions: { gap: 8 },
});

/** M5 隐私说明（W1-13）：只写现在真有的数据；日报的发送说明等日报上线再加。 */
export function PrivacyScreen({ onBack, managed = false }: { onBack: () => void; managed?: boolean }) {
  const account = useAccountEntry();
  const t = useTextStyles();
  const block = (title: string, lines: string[]) => <View style={{ gap: 6 }}>
    <Text accessibilityRole="header" style={[t.body, { fontWeight: '600' }]}>{title}</Text>
    {lines.map((l) => <Text key={l} style={t.body}>{l}</Text>)}
  </View>;
  return <PageScaffold title="隐私说明" onBack={onBack}>
    {block('本机数据', ['健康档案、餐食记录和照片保存在这台手机。没有备份时，卸载或清除应用数据会丢失记录。', account ? '轻食记账号验证使用必要的认证信息。' : 'App 没有账号，也没有自有服务器。'])}
    {block('发送与费用', managed ? ['开启识别时，当前照片和必要说明发往香港轻食记服务。使用 AI 食谱推荐时，只发送你提交的问题和本次对话。', '识别和推荐使用服务端额度，失败后不会自动重新提交。'] : ['主动选图、拍照或启动识别会将当前照片和必要提示直接发送给 DeepSeek，不经过 App 服务器。', '测试 Key 使用内置测试图，费用由你的 DeepSeek 账户承担。', privacySendLine(), '测试 Key 不会启动旧任务。', '食谱 AI 推荐会发送输入文字、本次对话和食谱参考信息，失败不会自动重试。'])}
    {!managed ? block('Key', ['Key 保存在系统安全存储中，不进入数据库、日志或备份。', '删除 Key 后不会开始新的识别；已有餐食记录和排队照片仍保存在本机。']) : null}
    {block('记录与估算', ['删除餐食会一并删除照片、识别结果和食物明细，且无法撤销。已经发出的请求无法收回，仍可能继续处理或产生费用。', '识别结果是照片估算，不是实测或医学诊断。'])}
    {block('健康目标计算依据与免责声明', [
      '新建或重新计算目标时，App 根据档案中的年龄、身高、体重、公式生理参数、活动水平和目标，在本机使用 Mifflin–St Jeor 公式估算静息能量，再乘以活动系数估算维持热量。减脂或增重目标按现有 BMI 与热量规则调整。',
      '蛋白质、脂肪和碳水化合物目标分别按目标热量的 20%、30% 和 50% 换算。这些营养目标是算法估算，照片记录中的食物热量与营养摄入也可能存在识别或估算误差。',
      '结果仅供日常饮食记录和生活方式参考，不构成医学诊断、医疗处方或专业营养治疗建议。App 不提供特殊人群专属营养管理。',
    ])}
    <Text style={t.note}>DeepSeek 如何处理收到的数据，以 DeepSeek 官方隐私政策为准。</Text>
  </PageScaffold>;
}

/** M1 我的：档案卡、设置入口与版本信息。 */
export function MeScreen({ planning = null, now, onEditProfile, onOpen, onSettings, managed = false }: { planning?: PlanningState | null; now: number; onEditProfile?: (step: number) => void; onOpen: (row: MeRow) => void; onSettings: () => void; managed?: boolean }) {
  const account = useAccountEntry();
  const inset = useSafeAreaInsets();
  return <View style={{flex: 1, backgroundColor: colors.background, paddingTop: inset.top}}>
    <BackgroundWash />
    <View style={s.meHeader}>
      <Text accessibilityRole="header" style={s.meTitle}>我的</Text>
    </View>
    <ScrollView contentContainerStyle={[s.meContent, {paddingBottom: inset.bottom + 32}]}>
      <FadeIn>
        <ProfileSummary variant="qingshi" state={planning} now={now} title={managed ? '我的信息' : undefined} onView={() => onOpen('health')}
          onEdit={(step) => onEditProfile ? onEditProfile(step) : onOpen('health')} />
      </FadeIn>
      {!managed && account ? <Card><PillButton label={account.user ? `账号：${account.user.email ?? "本机账号"}` : "登录 / 创建账号（开发测试）"} onPress={() => account.open()} /></Card> : null}
      <Card style={s.settingCard}>
        <Pressable accessibilityRole="button" accessibilityLabel="设置" onPress={onSettings}
          style={({pressed}) => [s.settingRow, {opacity: pressed ? 0.55 : 1}]}>
          <View style={s.settingIcon}><Icon name="settings" color={colors.text} size={20} /></View>
          <Text style={s.settingLabel}>设置</Text>
          <Icon name="chevron" color={colors.disabled} size={16} />
        </Pressable>
      </Card>
      <Text style={s.version}>轻食记 {APP_VERSION}</Text>
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  meHeader: { paddingTop: 8, paddingBottom: 4, minHeight: 52, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 14 },
  meTitle: rootTitleStyle,
  meContent: { paddingHorizontal: 20, paddingTop: 8, gap: 12, width: '100%', maxWidth: 600, alignSelf: 'center' },
  // 入口行：卡片上下只留 4，行自己 56 高；图标放进 36 的淡色圆里，和档案卡的浅底一个调子。
  settingCard: { paddingVertical: 4, paddingHorizontal: 16 },
  settingIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceRaised, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  settingLabel: { color: colors.text, fontSize: 16, lineHeight: 24, flex: 1 },
  version: { color: colors.subtle, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 12 },
});
