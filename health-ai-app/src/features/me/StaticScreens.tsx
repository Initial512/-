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
import { ANDROID_VERSION_CODE, APP_VERSION } from '../../config/appMetadata.ts';
import type { MeRow } from '../../config/featureFlags.ts';
import { privacySendLine } from '../meals/consentCopy.ts';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';

type WelcomeProps = { onPrivacy: () => void } & (
  | { onStart: () => void; auth?: never }
  | { auth: { onLogin: () => void; onRegister: () => void; form?: ReactNode; notice?: string }; onStart?: never }
);

/** 品牌启动页。账号模式在本页展开认证表单，独立模式从这里开始建档。 */
export function WelcomeScreen({ onStart, onPrivacy, auth }: WelcomeProps) {
  const inset = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const availableWidth = width - inset.left - inset.right - 48;
  const artworkScale = auth?.form ? 0.25 : auth || fontScale > 1.3 ? 0.34 : 0.46;
  const artworkSize = Math.min(auth?.form ? 156 : auth ? 260 : 320, availableWidth,
    Math.max(auth?.form ? 96 : 128, (height - inset.top - inset.bottom) * artworkScale));
  return <KeyboardAvoidingView style={welcome.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <BackgroundWash />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[welcome.content, auth && welcome.authContent, { paddingTop: inset.top + 24, paddingBottom: Math.max(inset.bottom, 16), paddingLeft: inset.left + 24, paddingRight: inset.right + 24 }]}>
      <View style={[welcome.hero, auth && welcome.authHero]}>
        <View style={welcome.copy}>
          <Text accessibilityRole="header" style={[welcome.title, auth && welcome.authTitle]}>轻食记</Text>
          <Text style={welcome.tagline}>拍一张照片，记下这一餐。</Text>
        </View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[welcome.artwork, { width: artworkSize, height: artworkSize }]}>
          <View style={welcome.plate} />
          <Image source={require('../../../assets/brand/foreground.png')} resizeMode="contain" style={welcome.mascot} />
        </View>
      </View>
      {auth ? <View style={[welcome.authActions, { width: Math.min(320, availableWidth) }]}>
        {auth.form ?? <>
          <PillButton variant="primary" label="登录" onPress={auth.onLogin} />
          <PillButton label="注册" onPress={auth.onRegister} />
          <PillButton variant="text" label="查看隐私说明" onPress={onPrivacy} />
        </>}
        {auth.notice ? <Text accessibilityRole="alert" style={welcome.notice}>{auth.notice}</Text> : null}
      </View> : <View style={welcome.actions}>
        <PillButton variant="text" label="查看隐私说明" onPress={onPrivacy} />
        <OnboardingButton primary label="开始建档" onPress={onStart} />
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
  title: { fontSize: 40, lineHeight: 50, fontWeight: '800', letterSpacing: 1, color: colors.text, textAlign: 'center' },
  authTitle: { fontSize: 32, lineHeight: 40, letterSpacing: 0.6 },
  tagline: { fontSize: 16, lineHeight: 24, letterSpacing: 0.2, color: colors.muted, textAlign: 'center' },
  artwork: { alignItems: 'center', justifyContent: 'center' },
  plate: { position: 'absolute', width: '76%', aspectRatio: 1, borderRadius: 999, backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: colors.border },
  mascot: { width: '120%', height: '120%' },
  actions: { gap: 8 },
});

type InfoSection = { title: string; lines: readonly string[] };
function InformationScreen({ title, onBack, sections, footer }: { title: string; onBack: () => void; sections: readonly InfoSection[]; footer?: string }) {
  const t = useTextStyles();
  return <PageScaffold title={title} onBack={onBack}>
    {sections.map(section => <View key={section.title} style={info.section}>
      <Text accessibilityRole="header" style={[t.body, info.heading]}>{section.title}</Text>
      {section.lines.map(line => <Text key={line} style={t.body}>{line}</Text>)}
    </View>)}
    {footer ? <Text style={t.note}>{footer}</Text> : null}
  </PageScaffold>;
}

export function TermsScreen({ onBack }: { onBack: () => void }) {
  return <InformationScreen title="用户协议" onBack={onBack} footer="更新日期：2026 年 11 月 23 日" sections={[
    { title: '服务内容', lines: ['轻食记提供本机饮食记录、照片营养估算、健康档案与参考目标、食谱信息及账号认证功能。不同构建可用的功能以实际页面为准。'] },
    { title: '账号与安全', lines: ['注册时应提供可用邮箱并妥善保管密码。修改密码和注销账号会撤销相应服务器会话；本机饮食记录不会因这些操作自动删除。'] },
    { title: '健康信息边界', lines: ['照片识别和营养目标均为算法估算，仅供日常生活方式参考，不构成医学诊断、医疗处方或专业营养治疗建议。'] },
    { title: '数据与费用', lines: ['独立模式的 AI 调用费用由你的 DeepSeek 账户承担；托管模式使用服务端额度。已发出的请求无法收回，仍可能继续处理或产生费用。'] },
    { title: '账号注销', lines: ['注销需要当前密码确认。服务器会撤销会话并清除账号 AI 正文缓存，账号资料按 30 天保留规则处理。注销后不能再使用该账号登录。'] },
  ]} />;
}

export function PermissionsScreen({ onBack }: { onBack: () => void }) {
  return <InformationScreen title="权限说明" onBack={onBack} sections={[
    { title: '相机', lines: ['仅在你主动拍摄餐食照片时请求使用，用于当次拍摄与识别。拒绝后仍可使用已有照片或手动记录。'] },
    { title: '照片与媒体', lines: ['仅在你主动选择餐食照片时访问所选内容，用于预览、保存和识别。不会读取通讯录、短信或位置信息。'] },
    { title: '不请求的权限', lines: ['轻食记不请求麦克风、后台定位和通讯录权限，也不会在后台持续读取相册。'] },
    { title: '如何更改', lines: ['可随时在系统设置的应用权限页面更改授权。权限只控制系统能力，照片是否发送给 AI 仍由实际使用流程中的说明与授权决定。'] },
  ]} />;
}

export function AboutScreen({ onBack }: { onBack: () => void }) {
  return <InformationScreen title="关于轻食记" onBack={onBack} sections={[
    { title: '版本信息', lines: [`轻食记 ${APP_VERSION}`, `Android 版本号 ${ANDROID_VERSION_CODE}`] },
    { title: '数据存储', lines: ['健康档案、目标、餐食与照片保存在本机，并按账号隔离。当前版本不提供健康记录云同步或云备份。'] },
    { title: '服务边界', lines: ['账号认证由香港轻食记服务提供；AI 数据按实际模式由香港服务转发或直接发送至 DeepSeek。'] },
  ]} />;
}

export function PrivacyScreen({ onBack, managed = false }: { onBack: () => void; managed?: boolean }) {
  const account = useAccountEntry();
  return <InformationScreen title="隐私政策" onBack={onBack} footer="更新日期：2026 年 11 月 23 日。DeepSeek 的数据处理以其官方隐私政策为准。" sections={[
    { title: '本机数据', lines: ['健康档案、餐食记录和照片保存在这台设备的本地数据库与私有目录。没有备份时，卸载或清除应用数据会丢失记录。登录账号不会自动同步这些数据。', account ? '账号认证使用邮箱、密码和会话令牌等必要信息；会话令牌保存在系统安全存储中。' : '独立模式无需轻食记账号。'] },
    { title: '香港服务与第三方 AI', lines: managed
      ? ['账号认证信息会发送至香港轻食记服务。主动开启识别时，当前照片和必要说明会发送至香港轻食记服务，再转发给 DeepSeek 处理。使用 AI 食谱推荐时，会发送你提交的问题和本次对话，并由香港服务转发给 DeepSeek。', '识别和推荐使用服务端额度，失败后不会自动重新提交。服务器保留期限或删除规则以其现行数据处理配置为准；账号注销的保留规则见用户协议。']
      : ['主动选图、拍照或启动识别会将当前照片和必要提示直接发送给 DeepSeek，不经过轻食记自有服务器。', '测试 Key 使用内置测试图，费用由你的 DeepSeek 账户承担。', privacySendLine(), '食谱 AI 推荐会发送输入文字、本次对话和食谱参考信息，失败不会自动重试。'] },
    ...(!managed ? [{ title: 'Key', lines: ['Key 保存在系统安全存储中，不进入数据库、日志或备份。', '删除 Key 后不会开始新的识别；已有餐食记录和排队照片仍保存在本机。'] }] : []),
    { title: '记录与估算', lines: ['删除餐食会一并删除照片、识别结果和食物明细，且无法撤销。已经发出的请求无法收回，仍可能继续处理或产生费用。', '识别结果是照片估算，不是实测或医学诊断。'] },
    { title: '健康目标计算依据与免责声明', lines: [
      '新建或重新计算目标时，App 根据档案中的年龄、身高、体重、公式生理参数、活动水平和目标，在本机使用 Mifflin–St Jeor 公式估算静息能量，再乘以活动系数估算维持热量。减脂或增重目标按现有 BMI 与热量规则调整。',
      '蛋白质、脂肪和碳水化合物目标分别按目标热量的 20%、30% 和 50% 换算。这些营养目标是算法估算，照片记录中的食物热量与营养摄入也可能存在识别或估算误差。',
      '结果仅供日常饮食记录和生活方式参考，不构成医学诊断、医疗处方或专业营养治疗建议。App 不提供特殊人群专属营养管理。',
    ] },
  ]} />;
}

export function MeScreen({ planning = null, now, onEditProfile, onOpen, onSettings, managed = false }: { planning?: PlanningState | null; now: number; onEditProfile?: (step: number) => void; onOpen: (row: MeRow) => void; onSettings: () => void; managed?: boolean }) {
  const account = useAccountEntry();
  const inset = useSafeAreaInsets();
  const email = account?.user?.email;
  return <View style={[s.meScreen, { paddingTop: inset.top }]}>
    <BackgroundWash />
    <View style={s.meHeader}><Text accessibilityRole="header" style={s.meTitle}>我的</Text></View>
    <ScrollView contentContainerStyle={[s.meContent, { paddingTop: 8, paddingBottom: inset.bottom + 32 }]}>
      <FadeIn>
        <View style={s.identityCard}>
          <View style={s.avatar}><Icon name="person" color={colors.text} size={26} /></View>
          <View style={s.identityText}>
            <Text numberOfLines={1} style={s.identityName}>{email ?? '本机用户'}</Text>
            <Text style={s.identityMeta}>{account ? '账号已登录 · 健康记录仍保存在本机' : '无需账号 · 数据仅保存在本机'}</Text>
          </View>
        </View>
        <ProfileSummary variant="qingshi" state={planning} now={now} title="健康档案与目标" onView={() => onOpen('health')}
          onEdit={(step) => onEditProfile ? onEditProfile(step) : onOpen('health')} />
      </FadeIn>
      <Text style={s.groupLabel}>账号与偏好</Text>
      <Card style={s.settingCard}>
        <Pressable accessibilityRole="button" accessibilityLabel="设置" onPress={onSettings}
          style={({ pressed }) => [s.settingRow, { opacity: pressed ? 0.55 : 1 }]}>
          <View style={s.settingIcon}><Icon name="settings" color={colors.text} size={20} /></View>
          <View style={s.settingText}><Text style={s.settingLabel}>设置</Text></View>
          <Icon name="chevron" color={colors.disabled} size={16} />
        </Pressable>
      </Card>
      <Text style={s.version}>轻食记 {APP_VERSION}</Text>
    </ScrollView>
  </View>;
}

const info = StyleSheet.create({ section: { gap: 8, marginBottom: 8 }, heading: { fontWeight: '700' } });
const s = StyleSheet.create({
  meScreen: { flex: 1, backgroundColor: colors.background },
  meHeader: { paddingTop: 8, paddingBottom: 4, minHeight: 52, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center' },
  meTitle: rootTitleStyle,
  meContent: { paddingHorizontal: 20, gap: 14, width: '100%', maxWidth: 600, alignSelf: 'center' },
  identityCard: { paddingHorizontal: 4, paddingVertical: 12, marginBottom: 2, flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  identityText: { flex: 1, gap: 3 },
  identityName: { color: colors.text, fontSize: 17, lineHeight: 25, fontWeight: '700' },
  identityMeta: { color: colors.muted, fontSize: 13, lineHeight: 20 },
  groupLabel: { color: colors.muted, fontSize: 13, lineHeight: 20, fontWeight: '600', letterSpacing: 0.3, marginTop: 8, marginLeft: 4 },
  settingCard: { paddingVertical: 4, paddingHorizontal: 18 },
  settingIcon: { width: 28, height: 36, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  settingText: { flex: 1, gap: 2 },
  settingLabel: { color: colors.text, fontSize: 16, lineHeight: 24 },
  version: { color: colors.subtle, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 12 },
});
