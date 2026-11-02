import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { DashboardState } from '../dashboard/dashboardState.ts';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import { insightTitle } from './insightPresentation.ts';
import { formatClock } from '../../domain/time/display.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { GlassSurface } from '../../ui/moonlight/Glass.tsx';
import { Card, FadeIn, colors } from '../../ui/oura/index.tsx';

/** Read-only view of existing meal recognition. It never creates a conversation or starts a request. */
export function AiInsightsScreen({ state, hasKey, pauseReason, onBack, onAiKey, onOpenMeal, onRecords, onRefresh }: {
  state: DashboardState; hasKey: boolean | null; pauseReason: string | null; onBack: () => void; onAiKey: () => void;
  onOpenMeal: (id: string) => void; onRecords: () => void; onRefresh: () => void;
}) {
  const inset = useSafeAreaInsets();
  const meal = state.kind === 'ready' ? state.data.meals[0] : undefined;
  const status = meal ? describeMealStatus({ status: meal.status, recognition: meal.recognition ?? NO_RECOGNITION,
    hasNutrition: !!meal.nutrition, partial: meal.incomplete && !!meal.nutrition,
    photoAvailable: meal.photoAvailable ?? !!meal.photoPath, hasKey, keyPaused: !!pauseReason }) : null;
  return <View style={s.screen}>
    <View pointerEvents="none" style={s.wash}><Svg width="100%" height="100%"><Defs><LinearGradient id="aiWash" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#DDEEFF" /><Stop offset="1" stopColor={colors.background} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#aiWash)" /></Svg></View>
    <ScrollView contentContainerStyle={[s.content, { paddingTop: inset.top + 12, paddingBottom: inset.bottom + 32 }]}>
      <View style={s.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回上一页" onPress={onBack} style={({ pressed }) => [s.iconButton, pressed && s.pressed]}><GlassSurface radius={24} style={s.iconSurface}><Icon name="back" size={22} color={colors.text} /></GlassSurface></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="打开 AI 与 Key 设置" onPress={onAiKey} style={({ pressed }) => [s.settings, pressed && s.pressed]}><GlassSurface radius={24} style={s.settingsSurface}><Icon name="key" size={17} color={colors.blue} /><Text style={s.settingsText}>AI 与 Key</Text><Icon name="chevron" size={14} color={colors.muted} /></GlassSurface></Pressable>
      </View>
      <FadeIn>
        <Text accessibilityRole="header" style={s.title}>AI 识别</Text>
        <Text style={s.intro}>每一餐，都多了解一点。</Text>
        <Card style={s.insightCard}>
          <View style={s.insightHeading}><InsightMark /><Text accessibilityRole="header" style={s.insightLabel}>饮食洞察</Text><View style={s.localBadge}><Text style={s.localBadgeText}>来自已有记录</Text></View></View>
          {state.kind === 'loading' ? <Text style={s.secondary}>正在读取本机记录…</Text> : state.kind === 'error' ? <>
            <Text style={s.cardTitle}>暂时无法读取</Text><Text style={s.secondary}>本机记录读取失败，请重试。</Text>
            <Pressable accessibilityRole="button" onPress={onRefresh} style={s.action}><Text style={s.actionText}>重新读取</Text><Icon name="retry" size={17} color={colors.blue} /></Pressable>
          </> : meal && status ? <>
            <Text style={s.cardLabel}>最近一餐 · {formatClock(meal.capturedAt, meal.tzOffset)}</Text>
            <Text style={s.cardTitle}>{insightTitle(status, meal.names, meal.recognition?.quality ?? 'none')}</Text>
            <Text style={s.secondary}>{status.line}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`查看最近一餐，${status.line}`} onPress={() => onOpenMeal(meal.id)} style={({ pressed }) => [s.action, pressed && s.pressed]}><Text style={s.actionText}>查看识别详情</Text><Icon name="chevron" color={colors.action} size={17} /></Pressable>
          </> : <>
            <Text style={s.cardTitle}>还没有今日识别</Text><Text style={s.secondary}>记录一餐后，识别状态和食物线索会显示在这里。</Text>
            <Pressable accessibilityRole="button" onPress={onRecords} style={s.action}><Text style={s.actionText}>查看饮食记录</Text><Icon name="chevron" color={colors.action} size={17} /></Pressable>
          </>}
        </Card>
        <Text accessibilityRole="header" style={s.section}>读懂识别结果</Text>
        <Card style={s.explanation}>
          <View style={s.infoRow}><View style={[s.infoIcon, { backgroundColor: '#EDF7F2' }]}><Icon name="photo" color={colors.sage} size={21} /></View><View style={s.infoCopy}><Text style={s.infoTitle}>从照片了解这一餐</Text><Text style={s.secondary}>AI 根据照片提供食物线索，营养数值为估算而非实测。</Text></View></View>
          <View style={s.infoRule} />
          <View style={s.infoRow}><View style={[s.infoIcon, { backgroundColor: '#F3EFFF' }]}><Icon name="check" color={colors.lavender} size={21} /></View><View style={s.infoCopy}><Text style={s.infoTitle}>确认后，再看今日估算</Text><Text style={s.secondary}>识别不可靠或需要确认的记录不会计入今日估算。</Text></View></View>
        </Card>
        <Card onPress={onRecords} accessibilityLabel="查看饮食记录" style={s.recordsCard}><Icon name="records" color={colors.blue} size={21} /><Text style={s.recordsLabel}>回顾饮食记录</Text><Icon name="chevron" color={colors.muted} size={18} /></Card>
      </FadeIn>
    </ScrollView>
  </View>;
}

function InsightMark() {
  return <Svg width={26} height={26} viewBox="0 0 26 26" accessible={false}><Path d="M11 3c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8Z" fill={colors.lavender} /><Path d="m21 1 1.2 3.8L26 6l-3.8 1.2L21 11l-1.2-3.8L16 6l3.8-1.2Z" fill={colors.blue} /></Svg>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background }, wash: { position: 'absolute', top: 0, left: 0, right: 0, height: 310 }, content: { paddingHorizontal: 20, width: '100%', maxWidth: 600, alignSelf: 'center' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  iconButton: { width: 46, height: 46 }, iconSurface: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  settings: { minHeight: 44 }, settingsSurface: { minHeight: 44, flexDirection: 'row', gap: 7, alignItems: 'center', paddingHorizontal: 14 }, settingsText: { color: colors.text, fontSize: 13, fontWeight: '600' }, pressed: { opacity: 0.6 },
  title: { color: colors.text, fontSize: 32, fontWeight: '700', lineHeight: 42 }, intro: { color: colors.muted, fontSize: 14, lineHeight: 23, marginTop: 6, marginBottom: 24 },
  insightCard: { padding: 22 }, insightHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 22 }, insightLabel: { color: colors.text, fontSize: 17, fontWeight: '700', flex: 1 }, localBadge: { backgroundColor: '#F1F6FB', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5 }, localBadgeText: { color: colors.muted, fontSize: 10 },
  section: { color: colors.text, fontSize: 19, fontWeight: '700', marginTop: 28, marginBottom: 12 }, cardLabel: { color: colors.muted, fontSize: 12 },
  cardTitle: { color: colors.text, fontSize: 23, fontWeight: '700', lineHeight: 33, marginTop: 8, marginBottom: 8 }, secondary: { color: colors.muted, fontSize: 13, lineHeight: 22 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginTop: 20, paddingTop: 12 }, actionText: { color: colors.action, fontSize: 14, fontWeight: '600' },
  explanation: { padding: 18 }, infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 }, infoIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, infoCopy: { flex: 1 }, infoTitle: { color: colors.text, fontSize: 14, fontWeight: '600', lineHeight: 22, marginBottom: 4 }, infoRule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 18 },
  recordsCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, marginTop: 16 }, recordsLabel: { color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
});
