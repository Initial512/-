import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DashboardState } from '../dashboard/dashboardState.ts';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import { insightTitle } from './insightPresentation.ts';
import { formatClock } from '../../domain/time/display.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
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
    <ScrollView contentContainerStyle={[s.content, { paddingTop: inset.top + 12, paddingBottom: inset.bottom + 32 }]}>
      <View style={s.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回上一页" onPress={onBack} style={({ pressed }) => [s.iconButton, pressed && s.pressed]}><Icon name="back" size={22} color={colors.text} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="打开 AI 与 Key 设置" onPress={onAiKey} style={({ pressed }) => [s.settings, pressed && s.pressed]}><Text style={s.settingsText}>AI 与 Key</Text><Icon name="chevron" size={16} color={colors.muted} /></Pressable>
      </View>
      <FadeIn>
        <Text style={s.eyebrow}>YOUR INSIGHTS</Text>
        <Text accessibilityRole="header" style={s.title}>AI 识别</Text>
        <Text style={s.intro}>从每一餐的记录中，了解你的饮食。</Text>
        <View style={s.divider} />
        <Text style={s.section}>最近的识别</Text>
        {state.kind === 'loading' ? <Card><Text style={s.secondary}>正在读取本机记录…</Text></Card> : state.kind === 'error' ? <Card>
          <Text style={s.cardTitle}>暂时无法读取</Text><Text style={s.secondary}>本机记录读取失败，请重试。</Text>
          <Pressable accessibilityRole="button" onPress={onRefresh} style={s.action}><Text style={s.actionText}>重新读取  ›</Text></Pressable>
        </Card> : meal && status ? <Card onPress={() => onOpenMeal(meal.id)} accessibilityLabel={`查看最近一餐，${status.line}`}>
          <View style={s.cardTop}><Text style={s.cardLabel}>最近一餐 · {formatClock(meal.capturedAt, meal.tzOffset)}</Text><Icon name="chevron" color={colors.muted} size={18} /></View>
          <Text style={s.cardTitle}>{insightTitle(status, meal.names, meal.recognition?.quality ?? 'none')}</Text>
          <Text style={s.secondary}>{status.line}</Text>
          <View style={s.cardRule} /><Text style={s.actionText}>查看识别详情  ›</Text>
        </Card> : <Card>
          <Text style={s.cardTitle}>还没有今日识别</Text><Text style={s.secondary}>记录一餐后，识别状态和食物线索会显示在这里。</Text>
          <Pressable accessibilityRole="button" onPress={onRecords} style={s.action}><Text style={s.actionText}>查看饮食记录  ›</Text></Pressable>
        </Card>}
        <View style={s.explanation}>
          <Text style={s.section}>关于识别结果</Text>
          <Text style={s.secondary}>AI 根据照片提供食物线索，营养数值为估算而非实测。识别不可靠或需要确认的记录不会计入今日估算。</Text>
        </View>
      </FadeIn>
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background }, content: { paddingHorizontal: 24 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 34 },
  iconButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 22 },
  settings: { minHeight: 44, flexDirection: 'row', gap: 3, alignItems: 'center', paddingLeft: 12 }, settingsText: { color: colors.muted, fontSize: 14 }, pressed: { opacity: 0.6 },
  eyebrow: { color: colors.blue, fontSize: 11, letterSpacing: 2, marginBottom: 12 }, title: { color: colors.text, fontSize: 32, fontWeight: '300', lineHeight: 42 },
  intro: { color: colors.muted, fontSize: 15, lineHeight: 24, marginTop: 8 }, divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 28 },
  section: { color: colors.text, fontSize: 18, fontWeight: '500', marginBottom: 14 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, cardLabel: { color: colors.muted, fontSize: 13 },
  cardTitle: { color: colors.text, fontSize: 21, fontWeight: '400', lineHeight: 30, marginTop: 12, marginBottom: 6 },
  secondary: { color: colors.muted, fontSize: 14, lineHeight: 23 }, cardRule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 18 },
  action: { alignSelf: 'flex-start', paddingTop: 18, paddingBottom: 4 }, actionText: { color: colors.blue, fontSize: 14 }, explanation: { marginTop: 32 },
});
