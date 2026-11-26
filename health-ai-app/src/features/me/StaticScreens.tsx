import { useAccountEntry } from '../../application/accounts/context.tsx';
import { useState, type ReactNode } from 'react';
import { CURRENT_AGREEMENTS } from '../../application/accounts/agreements.ts';
import { OnboardingButton } from '../health/OnboardingUI.tsx';
import { ProfileSummary } from '../health/ProfileSummary.tsx';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { Card, colors, FadeIn, rootTitleStyle } from '../../ui/qingshi/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { ANDROID_VERSION_CODE, APP_VERSION } from '../../config/appMetadata.ts';
import type { MeRow } from '../../config/featureFlags.ts';
import { privacySendLine } from '../meals/consentCopy.ts';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';

type WelcomeProps =
  | { onStart: () => void; auth?: never }
  | { auth: { onLogin: () => void; onBack: () => void; form?: ReactNode; notice?: string }; onStart?: never };

/** 品牌启动页。账号模式在本页展开认证表单，独立模式从这里开始建档。 */
export function WelcomeScreen({ onStart, auth }: WelcomeProps) {
  const inset = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const availableWidth = width - inset.left - inset.right - 48;
  const artworkScale = auth?.form ? 0.25 : auth || fontScale > 1.3 ? 0.34 : 0.46;
  const artworkSize = Math.min(auth?.form ? 156 : auth ? 260 : 320, availableWidth,
    Math.max(auth?.form ? 96 : 128, (height - inset.top - inset.bottom) * artworkScale));
  return <KeyboardAvoidingView style={welcome.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <BackgroundWash />
    {auth?.form ? <View style={[welcome.backBar, { paddingTop: inset.top + 12, paddingLeft: inset.left + 20 }]}>
      <SurfaceIconButton icon="back" label="返回上一页" onPress={auth.onBack} />
    </View> : null}
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[welcome.content, auth && welcome.authContent, { paddingTop: auth?.form ? 12 : inset.top + 24, paddingBottom: Math.max(inset.bottom, 16), paddingLeft: inset.left + 24, paddingRight: inset.right + 24 }]}>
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
        {auth.form ?? <PillButton variant="primary" label="登录" onPress={auth.onLogin} />}
        {auth.notice ? <Text accessibilityRole="alert" style={welcome.notice}>{auth.notice}</Text> : null}
      </View> : <View style={welcome.actions}>
        <OnboardingButton primary label="开始建档" onPress={onStart} />
      </View>}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const welcome = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  backBar: { width: '100%', maxWidth: 460, alignSelf: 'center', alignItems: 'flex-start', paddingBottom: 8 },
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
function InformationScreen({ title, onBack, sections, footer, providerPolicy = false }: {
  title: string; onBack?: () => void; sections: readonly InfoSection[]; footer?: string; providerPolicy?: boolean;
}) {
  const [linkFailed, setLinkFailed] = useState(false);
  const t = useTextStyles();
  return <PageScaffold title={title} onBack={onBack}>
    {sections.map(section => <View key={section.title} style={info.section}>
      <Text accessibilityRole="header" style={[t.body, info.heading]}>{section.title}</Text>
      {section.lines.map(line => <Text key={line} style={t.body}>{line}</Text>)}
    </View>)}
    {providerPolicy ? <Text accessibilityRole="link" style={[t.body, { color: colors.action }]}
      onPress={() => { void Linking.openURL('https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html').catch(() => setLinkFailed(true)); }}>查看 DeepSeek 官方隐私政策</Text> : null}
    {linkFailed ? <Text accessibilityRole="alert" style={t.note}>暂时无法打开链接，请稍后重试。</Text> : null}
    {footer ? <Text style={t.note}>{footer}</Text> : null}
  </PageScaffold>;
}

export function TermsScreen({ onBack }: { onBack?: () => void }) {
  return <InformationScreen title="用户协议" onBack={onBack} footer={`版本 ${CURRENT_AGREEMENTS.terms_version} · 2026 年 11 月 23 日`} sections={[
    { title: '服务内容', lines: ['轻食记提供本机饮食记录、照片营养估算、健康档案与参考目标、食谱信息及账号认证功能。不同构建可用的功能以实际页面为准。'] },
    { title: '账号与安全', lines: ['注册时应提供可用邮箱并妥善保管密码。修改密码和注销账号会撤销相应服务器会话；本机饮食记录不会因这些操作自动删除。'] },
    { title: '健康信息边界', lines: ['照片识别和营养目标均为算法估算，仅供日常生活方式参考，不构成医学诊断、医疗处方或专业营养治疗建议。'] },
    { title: '数据与费用', lines: ['独立模式的 AI 调用费用由你的 DeepSeek 账户承担；托管模式使用服务端额度。已发出的请求无法收回，仍可能继续处理或产生费用。'] },
    { title: '账号注销', lines: ['注销需要当前密码确认。服务器会停用账号、撤销全部会话并清除 AI 内容缓存。30 天待清理期结束后，服务器通过维护任务清理登录资料、协议记录及云同步健康记录，保留必要的安全、运营及用量记录。本机记录会保留。'] },
  ]} />;
}

export function PermissionsScreen({ onBack }: { onBack: () => void }) {
  return <InformationScreen title="权限说明" onBack={onBack} sections={[
    { title: '相机', lines: ['打开餐食拍摄页时，应用会请求相机权限，用于预览和拍照。拒绝后仍可从系统照片选择器选图，或手动记录。'] },
    { title: '照片与媒体', lines: ['系统照片选择器只向应用提供你选中的图片。若已授予照片访问权限，拍摄页会读取权限范围内最近的一张图片，用于相册入口缩略图。'] },
    { title: '不请求的权限', lines: ['轻食记不请求麦克风、后台定位和通讯录权限，也不会在后台持续读取相册。'] },
    { title: '如何更改', lines: ['可在系统设置更改授权。打开相机、拍照或选图本身只会操作本机数据，主动启动识别才会提交用于识别的照片和说明。'] },
  ]} />;
}

export function AboutScreen({ onBack }: { onBack: () => void }) {
  return <InformationScreen title="关于轻食记" onBack={onBack} sections={[
    { title: '版本信息', lines: [`轻食记 ${APP_VERSION}`, `Android 版本号 ${ANDROID_VERSION_CODE}`] },
    { title: '数据存储', lines: ['健康档案、目标、餐食与照片保存在本机，并按账号隔离。支持云同步的账号构建会在一次性授权后同步健康记录；照片文件不上传，仅同步必要元数据。'] },
    { title: '服务边界', lines: ['账号认证由香港轻食记服务提供；AI 数据按实际模式由香港服务转发或直接发送至 DeepSeek。'] },
  ]} />;
}

export function PrivacyScreen({ onBack, managed = false }: { onBack?: () => void; managed?: boolean }) {
  const account = useAccountEntry();
  return <InformationScreen title="隐私政策" onBack={onBack} footer={`版本 ${CURRENT_AGREEMENTS.privacy_version} · 2026 年 11 月 23 日`} providerPolicy sections={[
    { title: '本机数据', lines: ['健康档案、目标、餐食记录和照片保存在设备本地，有账号时按账号隔离。卸载或清除应用数据会丢失未同步记录。此前确认过身份的账号在网络或账号服务暂时不可用时可以查看该账号的本机记录。', account ? '账号登录使用邮箱和密码。服务端保存密码哈希，以及账号同意的协议版本和时间。本机通过系统安全存储保存账号会话信息。' : '独立模式无需轻食记账号。'] },
    { title: '清除缓存', lines: ['设置中的「清除缓存」会移除可重新下载的食谱缓存、可重新生成的图片处理缓存和已失效的临时文件。餐食记录、原始照片、健康档案、营养目标、体重历史、登录状态和待同步操作会保留。'] },
    ...(managed ? [{ title: '云同步与照片边界', lines: ['首次上传前会单独显示一次性授权。授权后，健康档案、餐食聚合与营养历史、人工纠正、营养目标/计划和体重历史通过 HTTPS 在你的账号设备间同步；旧共享库、游客和恢复数据不会自动上传。', '云同步仅传输照片标识、尺寸、摘要等恢复来源所需元数据。其他设备恢复时显示照片缺失，不会伪造识别任务或产生 AI 费用。', '删除已同步的餐食记录后，服务器和同账号的其他设备会同步这次删除。离线删除会在恢复联网后同步。'] }] : []),
    { title: '香港服务与第三方 AI', lines: managed
      ? ['登录信息和协议确认提交至香港轻食记服务。主动启动识别时，香港服务将本次压缩餐食照片、你填写的说明和识别提示发送给 DeepSeek，用于生成餐食识别结果。',
        '主动提交 AI 食谱问题时，香港服务将本次问题和发送的对话上下文交给 DeepSeek，用于生成食谱建议。发给 DeepSeek 的请求仅含任务内容和必要提示。',
        '香港服务端对 AI 输入和结果作加密缓存。输入最长 24 小时到期，结果最长 7 天到期，由服务端清理；注销账号会清除该账号的 AI 内容缓存。DeepSeek 的处理和保留规则见下方链接。',
        '识别和推荐需联网验证账号并使用服务端额度。请避免在照片或文字中包含与任务无关的个人信息。']
      : ['主动启动识别时，应用将本次压缩餐食照片、你填写的说明和识别提示直接发送给 DeepSeek。', '测试 Key 使用内置测试图，费用由你的 DeepSeek 账户承担。', privacySendLine(), '主动提交 AI 食谱问题时，应用会发送输入文字、本次对话和食谱参考信息。'] },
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
            <Text style={s.identityMeta}>{account ? account.phase === 'offline' ? '当前查看本机记录' : '账号已登录 · 本机记录可离线查看' : '无需账号 · 数据仅保存在本机'}</Text>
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
