import { useAccountEntry } from '../../application/accounts/context.tsx';
import { useId, useState } from 'react';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { CURRENT_AGREEMENTS, HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION } from '../../application/accounts/agreements.ts';
import { AuthSwitchLink } from '../accounts/AuthSwitchLink.tsx';
import { ProfileSummary } from '../health/ProfileSummary.tsx';
import type { PlanningState } from '../../application/healthPlanning.ts';
import { Linking, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { FadeIn, colors, rootTitleStyle } from '../../ui/qingshi/index.tsx';
import { BrandHalo } from '../accounts/BrandHalo.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import type { MeRow } from '../../config/featureFlags.ts';
import { privacySendLine } from '../meals/consentCopy.ts';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { SettingsGroup, SettingsItem } from './SettingsList.tsx';

type WelcomeProps =
  | { onStart: () => void; auth?: never }
  | { auth: { onStart: () => void; onRegister: () => void; notice?: string }; onStart?: never };

/** 账号模式从这里进入注册或登录，独立模式直接开始建档。 */
export function WelcomeScreen({ onStart, auth, visible = true }: WelcomeProps & { visible?: boolean }) {
  const inset = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const availableWidth = width - inset.left - inset.right - 48;
  const availableHeight = height - inset.top - inset.bottom;
  const haloSize = Math.round(Math.min(288, availableWidth, Math.max(160, availableHeight * (fontScale > 1.3 ? 0.28 : 0.36))));
  return <View style={welcome.screen}>
    <BackgroundWash />
    <ScrollView contentContainerStyle={[welcome.content, {
      paddingTop: inset.top + Math.min(64, availableHeight * 0.08),
      paddingBottom: inset.bottom + Math.min(40, availableHeight * 0.05),
      paddingLeft: inset.left + 24, paddingRight: inset.right + 24,
    }]}>
      <View style={welcome.hero}>
        <FadeIn><BrandHalo size={haloSize} visible={visible} /></FadeIn>
        <FadeIn delay={120} style={welcome.copy}>
          <Text accessible={false} importantForAccessibility="no" style={welcome.eyebrow}>QINGSHI</Text>
          <Text accessibilityRole="header" style={welcome.title}>轻食记</Text>
          <View style={welcome.rule} />
          <Text style={welcome.tagline}>拍一张照片，记下这一餐。</Text>
        </FadeIn>
      </View>
      <FadeIn delay={240} style={welcome.actions}>
        {auth ? <>
          <PillButton variant="brand" label="开始使用" onPress={auth.onStart} />
          <AuthSwitchLink text="还没有账号？" action="立即注册" onPress={auth.onRegister} />
          {auth.notice ? <Text accessibilityRole="alert" style={welcome.notice}>{auth.notice}</Text> : null}
        </> : <PillButton variant="brand" label="开始建档" onPress={onStart} />}
      </FadeIn>
    </ScrollView>
  </View>;
}

const welcome = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, width: '100%', maxWidth: 440, alignSelf: 'center', gap: 28 },
  hero: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 28 },
  notice: { color: colors.text, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  copy: { alignSelf: 'stretch', alignItems: 'center' },
  // 拉丁字母的小号宽字距做品牌副标，中文主标题加一点字距、不用最粗的字重。
  eyebrow: { color: colors.muted, fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 4, marginBottom: 10, textAlign: 'center' },
  title: { fontSize: 40, lineHeight: 50, fontWeight: '700', letterSpacing: 6, marginRight: -6, color: colors.text, textAlign: 'center' },
  rule: { width: 24, height: 2, borderRadius: 1, backgroundColor: colors.text, opacity: 0.16, marginTop: 16, marginBottom: 14 },
  tagline: { fontSize: 16, lineHeight: 24, letterSpacing: 0.5, color: colors.muted, textAlign: 'center' },
  actions: { gap: 6 },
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
  return <InformationScreen title="用户协议" onBack={onBack} footer={`版本 ${CURRENT_AGREEMENTS.terms_version} · 2026 年 11 月 26 日`} sections={[
    { title: '服务内容', lines: ['轻食记提供本机饮食记录、照片营养估算、健康档案与参考目标、食谱信息及账号认证功能。不同构建可用的功能以实际页面为准。'] },
    { title: '账号与安全', lines: ['注册时应提供可用邮箱并妥善保管密码。修改密码会撤销服务器会话，仍可重新登录查看本机饮食记录。'] },
    { title: '健康信息边界', lines: ['照片识别和营养目标均为算法估算，仅供日常生活方式参考，不构成医学诊断、医疗处方或专业营养治疗建议。'] },
    { title: '数据与费用', lines: ['独立模式的 AI 调用费用由你的 DeepSeek 账户承担；托管模式使用服务端额度。已发出的请求无法收回，仍可能继续处理或产生费用。'] },
    { title: '账号注销', lines: ['注销需要当前密码确认。服务器会停用账号、撤销全部会话并清除云端健康记录、餐食照片和 AI 内容缓存。应用会清理当前设备上的账号数据。30 天待清理期结束后，服务器通过维护任务清理登录资料与协议记录，并保留必要的安全、运营及用量记录。'] },
  ]} />;
}

export function PermissionsScreen({ onBack }: { onBack: () => void }) {
  return <InformationScreen title="权限说明" onBack={onBack} sections={[
    { title: '相机', lines: ['打开餐食拍摄页时，应用会请求相机权限，用于预览和拍照。拒绝后仍可从系统照片选择器选图，或手动记录。'] },
    { title: '照片与媒体', lines: ['系统照片选择器只向应用提供你选中的图片。若已授予照片访问权限，拍摄页会读取权限范围内最近的一张图片，用于相册入口缩略图。'] },
    { title: '不请求的权限', lines: ['轻食记不请求麦克风、后台定位和通讯录权限，也不会在后台持续读取相册。'] },
    { title: '如何更改', lines: ['可在系统设置更改相机和照片权限。主动启动识别时才会将照片和说明提交用于 AI 识别。'] },
  ]} />;
}

export function PrivacyScreen({ onBack, managed = false }: { onBack?: () => void; managed?: boolean }) {
  const account = useAccountEntry();
  return <InformationScreen title="隐私政策" onBack={onBack} footer={`通用隐私条款 ${CURRENT_AGREEMENTS.privacy_version}${managed ? ` · 云同步授权 ${HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION}` : ''}`} providerPolicy sections={[
    { title: '本机数据', lines: ['健康档案、目标、餐食记录和照片保存在设备本地，有账号时按账号隔离。卸载或清除应用数据会丢失未同步记录。此前确认过身份的账号在网络或账号服务暂时不可用时可以查看该账号的本机记录。', account ? '账号登录使用邮箱和密码。服务端保存密码哈希，以及账号同意的协议版本和时间。本机通过系统安全存储保存账号会话信息。' : '独立模式无需轻食记账号。'] },
    { title: '清除缓存', lines: ['「设置 → 通用设置 → 清除缓存」会移除可重新下载的食谱资源、已失效的临时文件，以及已验证可从云端恢复的本机照片副本。餐食记录、识别结果、健康档案、营养目标、体重历史、登录状态、待同步操作及未备份照片都会保留。'] },
    ...(managed ? [{ title: '账号云同步', lines: [
      '你可在登录后单独同意，或从「设置 → 通用设置 → 云同步」开启。授权后，联网会自动同步健康档案、餐食及营养记录、目标、计划、体重历史和新保存的餐食照片原图。换机登录同一账号可恢复已同步的记录，打开餐食时会下载缺失的照片。此前未授权上传的照片留在原设备，已有的本机暂停设置继续生效。',
      '为跨设备同步和换机恢复，信息及照片通过 HTTPS 传输至中国香港的轻食记服务并加密存储。从中国内地传输涉及个人信息出境。云同步不会向 AI 服务发送这些内容。',
      '删除已同步的餐食或单张照片后，联网时会同步删除云端和同账号设备上的副本。注销会清除云端健康记录和照片并清理本机账号数据，已删除的数据会随受限备份到期移除。',
      '关闭云同步即撤回授权。同账号设备随后停止同步健康记录和餐食照片，已有的本机和云端数据保留。',
    ] }] : []),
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
  const identity = email ?? (managed || account ? '轻食记账号' : '本机用户');
  const avatarWash = `avatar${useId().replace(/\W/g, '')}`;
  return <View style={[s.meScreen, { paddingTop: inset.top }]}>
    <BackgroundWash />
    <View style={s.meHeader}><Text accessibilityRole="header" style={s.meTitle}>我的</Text></View>
    <ScrollView contentContainerStyle={[s.meContent, { paddingTop: 8, paddingBottom: inset.bottom + 32 }]}>
      <View style={s.identity}>
        <View style={s.avatar}>
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%"><Defs><LinearGradient id={avatarWash} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#DCEBFF" /><Stop offset="1" stopColor="#ECE5FB" />
          </LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#${avatarWash})`} /></Svg>
          <Icon name="person" color={colors.mistBlue} size={28} />
        </View>
        <View style={s.identityText}>
          <Text selectable numberOfLines={1} style={s.identityName}>{identity}</Text>
          {email ? <Text style={s.identityCaption}>轻食记账号</Text> : null}
        </View>
      </View>
      <ProfileSummary variant="qingshi" state={planning} now={now} onView={() => onOpen('health')}
        onEdit={(step) => onEditProfile ? onEditProfile(step) : onOpen('health')} />
      <SettingsGroup>
        <SettingsItem label="设置" icon="settings" onPress={onSettings} />
      </SettingsGroup>
    </ScrollView>
  </View>;
}

const info = StyleSheet.create({ section: { gap: 8, marginBottom: 8 }, heading: { fontWeight: '700' } });
const s = StyleSheet.create({
  meScreen: { flex: 1, backgroundColor: colors.background },
  meHeader: { paddingTop: 8, paddingBottom: 4, minHeight: 52, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center',
    width: '100%', maxWidth: 600, alignSelf: 'center' },
  meTitle: rootTitleStyle,
  meContent: { paddingHorizontal: 20, gap: 16, width: '100%', maxWidth: 600, alignSelf: 'center' },
  identity: { paddingHorizontal: 4, paddingTop: 4, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 14 },
  // 头像：蓝到淡紫的柔和渐变底 + 白描边 + 一层很轻的投影，和首页的光感一致。
  avatar: { width: 60, height: 60, borderRadius: 30, overflow: 'hidden', borderWidth: 2, borderColor: colors.surface,
    boxShadow: '0px 4px 14px rgba(65,127,232,0.14)', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  identityText: { flex: 1, minWidth: 0, gap: 2 },
  identityName: { color: colors.text, fontSize: 19, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2 },
  identityCaption: { color: colors.muted, fontSize: 13, lineHeight: 18 },
});
