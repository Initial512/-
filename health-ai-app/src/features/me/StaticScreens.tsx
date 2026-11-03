import { isMaintenanceActive } from '../../application/maintenanceLock.ts';
import { useRef, useState } from 'react';
import { OnboardingButton, OnboardingScaffold } from '../health/OnboardingUI.tsx';
import { ProfileSummary } from '../health/ProfileSummary.tsx';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackgroundWash, WelcomeBrand } from '../../ui/oura/Texture.tsx';
import { Card, colors, FadeIn, SectionHeader, rootTitleStyle } from '../../ui/oura/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { APP_VERSION, ANDROID_VERSION_CODE } from '../../app/version.ts';
import type { MeRow } from '../../app/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import { ConfirmDialog, PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';

/** W1 欢迎·隐私（W1-13）：只在第一次打开时出现，不放 Key 输入；返回键退出 App（它是根页）。 */
export function WelcomeScreen({ onStart, onPrivacy }: { onStart: () => void; onPrivacy: () => void }) {
  const t = useTextStyles();
  return <OnboardingScaffold brand={<WelcomeBrand />} title="AI 健康管理" footer={<OnboardingButton primary label="开始建档" onPress={onStart} />}>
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

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = { none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停', awaiting_resume: '等待确认', loading: '读取中', error: '读取失败' };

/** M1 我的（W1-10）：整页；没做好的行不显示。 */
export function MeScreen({ rows, keyStatus, planning = null, now, onEditProfile, onWeightTrend, onOpen, onClearData }: { onClearData?: () => Promise<void>; rows: MeRow[]; keyStatus: KeyStatusKind | 'loading' | 'error'; planning?: PlanningState | null; now: number; onEditProfile?: (step: number) => void; onWeightTrend?: () => void; onBack: () => void; onOpen: (row: MeRow) => void }) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const clearLock = useRef(false);
  const clear = async () => {
    if (!onClearData || clearLock.current) return;
    clearLock.current = true;
    setClearing(true); setClearError(null);
    try { await onClearData(); setConfirmClear(false); }
    catch (error) { setClearError(error instanceof Error ? error.message : '清除失败，请重试'); }
    finally { clearLock.current = false; setClearing(false); }
  };
  const inset = useSafeAreaInsets();
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', reminders: '提醒与时间规则', data: '数据与隐私', privacy: '隐私说明', help: '使用帮助', internal: '内部诊断' };
  const settingsRows = rows.filter((row) => row !== 'health');
  const icon = { aiKey: 'key', health: 'person', reminders: 'calendar', data: 'shield', privacy: 'document', help: 'details', internal: 'settings' } as const;
  return <View style={{flex: 1, backgroundColor: colors.background, paddingTop: inset.top}}>
    <BackgroundWash />
    <View style={s.meHeader}>
      <Text accessibilityRole="header" style={s.meTitle}>我的</Text>
    </View>
    <ScrollView accessibilityElementsHidden={confirmClear} importantForAccessibility={confirmClear ? 'no-hide-descendants' : 'auto'} contentContainerStyle={[s.meContent, {paddingBottom: inset.bottom + 32}]}>
      <FadeIn>
        <ProfileSummary onWeightTrend={onWeightTrend} variant="oura" state={planning} now={now} onView={() => onOpen('health')} onEdit={(step) => onEditProfile ? onEditProfile(step) : onOpen('health')} />
      </FadeIn>
      <View style={{gap: 12}}>
        <SectionHeader title="设置" />
        <Card style={{paddingHorizontal: 20}}>
          {settingsRows.map((r, i) => <Pressable key={r} accessibilityRole="button" accessibilityLabel={[label[r], r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : r === 'internal' ? '内部测试版' : null].filter(Boolean).join('，')} onPress={() => onOpen(r)}
            style={({pressed}) => [s.settingRow, {opacity: pressed ? 0.55 : 1}]}>
            <View style={s.settingIcon}><Icon name={icon[r]} color={r === 'aiKey' ? colors.blue : r === 'data' || r === 'privacy' ? colors.sage : colors.lavender} size={20} /></View>
            <Text style={s.settingLabel}>{label[r]}</Text>
            {r === 'aiKey' || r === 'internal' ? <Text style={s.settingValue}>{r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : '内部测试版'}</Text> : null}
            <Icon name="chevron" color={colors.subtle} size={18} />
            {i < settingsRows.length - 1 ? <View style={s.divider}/> : null}
          </Pressable>)}
        </Card>
        <PillButton label="清除数据" variant="danger" busy={clearing} onPress={() => { setClearError(null); setConfirmClear(true); }} />
      </View>
      <Text style={s.version}>AI 健康管理 {APP_VERSION}（{ANDROID_VERSION_CODE}）</Text>
    </ScrollView>
    <ConfirmDialog visible={confirmClear} title="清除所有数据？" destructive busy={clearing}
      cancelLabel="取消" confirmLabel="清除数据" onCancel={() => { if (!clearing && !isMaintenanceActive()) setConfirmClear(false); }} onConfirm={() => { void clear(); }}
      paragraphs={['将清除所有餐食记录与照片、目标、健康档案和设置，只保留 DeepSeek Key（及其暂停设置）。此操作不可撤销。', clearError]} />
  </View>;
}

const s = StyleSheet.create({
  wash: { position: 'absolute', top: 0, left: 0, right: 0, height: 310 },
  meHeader: { paddingTop: 24, paddingBottom: 8, minHeight: 72, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 14 },
  meTitle: rootTitleStyle,
  meContent: { paddingHorizontal: 20, paddingTop: 8, gap: 26, width: '100%', maxWidth: 600, alignSelf: 'center' },
  settingIcon: { width: 20, height: 24, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { position:'absolute', bottom:0, left:32, right:0, height:1, backgroundColor:'#EEF1F5' },
  settingLabel: { color: colors.text, fontSize: 14, lineHeight: 22, flex: 1, fontWeight: '500' },
  settingValue: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  version: { color: colors.subtle, fontSize: 12, textAlign: 'center' },
});
