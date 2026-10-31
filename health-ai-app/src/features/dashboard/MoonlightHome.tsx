import { createPhotoSourceController, type PhotoSource } from '../meals/photoSourceFlow.ts';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DashboardState } from './dashboardState.ts';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { estimateText } from '../meals/presentation.ts';
import { describeMealStatus, NO_RECOGNITION } from '../meals/mealStatus.ts';
import { formatClock, formatDayLabel } from '../../domain/time/display.ts';
import { homeConditionRows, homeDockSlots, type FeatureAvailability } from '../../app/featureFlags.ts';
import { GlassIconButton, GlassSurface, MoonlightScene } from '../../ui/moonlight/Glass.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

/**
 * H1 首页（Round 4）。W1-04（F-02）：内容区和底部 dock 分两段，dock 独立占位、不悬浮在内容上；
 * CR-HOME-NAV-01：独立圆形记录 / 照片来源 / 我的；不覆盖内容，不用全宽触控背景。
 */
export function MoonlightHome({ state, online, hasKey, keyReadError, pauseReason, features, onPickSource, onRecords, onMe, onAiKey, onHealth, onRefresh, onOpenMeal, toUri, planning }: {
  state: DashboardState; online: boolean | null; hasKey: boolean | null; keyReadError: boolean; pauseReason: string | null; features: FeatureAvailability;
  onPickSource: (source: PhotoSource) => void | Promise<void>; onRecords: () => void; onMe: () => void; onAiKey: () => void; onHealth: () => void; onRefresh: () => void;
  onOpenMeal: (id: string) => void; toUri: (path: string) => string; planning: PlanningState | null;
}) {
  const { colors, reducedGlass, setReducedGlass, rememberFocus } = useMoonlight();
  const lens = useRef<ComponentRef<typeof View> | null>(null);
  const { width, height, fontScale } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const [overview, setOverview] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceController] = useState(() => createPhotoSourceController(setSourceOpen));
  useEffect(() => { if (!sourceOpen) void sourceController.flush(onPickSource); }, [sourceOpen, sourceController, onPickSource]);
  const data = state.kind === 'ready' ? state.data : null;
  const recent = data?.meals[0];
  const estimate = data ? estimateText(data.total) : null;
  const conditionRows = homeConditionRows(features, { hasKey, keyPaused: !!pauseReason, todayReportReady: false });
  const lensSize = Math.min(width - 48, conditionRows.length ? 244 : 264, fontScale > 1.3 ? 240 : 264);
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  const recentStatus = recent ? describeMealStatus({ status: recent.status, recognition: recent.recognition ?? NO_RECOGNITION,
    hasNutrition: !!recent.nutrition, partial: recent.incomplete && !!recent.nutrition, photoAvailable: recent.photoAvailable ?? !!recent.photoPath,
    hasKey, keyPaused: !!pauseReason }) : null;
  const recentTime = recent ? formatClock(recent.capturedAt, recent.tzOffset) : '';
  const actionRow = (label: string, action: () => void) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action}
    style={({ pressed }) => [s.actionRow, { borderColor: colors.rule, backgroundColor: pressed ? colors.pressed : 'transparent' }]}>
    <Text style={[body, { flex: 1 }]}>{label}</Text><Icon name="chevron" color={colors.ink} />
  </Pressable>;
  const slots = homeDockSlots(features);
  const dockButton = (slot: (typeof slots)[number]) => {
    if (slot === 'camera') return <GlassIconButton key="camera" testID="camera-action" icon="camera" large label="记录这一餐，选择照片来源" opensOverlay onPress={() => sourceController.open()} />;
    if (slot === 'records') return <GlassIconButton key="records" testID="records-action" icon="records" label="查看饮食记录" onPress={onRecords} />;
    return <GlassIconButton key="me" testID="me-action" icon="person" label="打开我的" onPress={onMe} />;
  };
  return <MoonlightScene>
    <View style={{ flex: 1 }} importantForAccessibility={overview || sourceOpen ? 'no-hide-descendants' : 'auto'}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.page, { paddingTop: inset.top + 16, paddingBottom: 24 }]} keyboardShouldPersistTaps="handled">
        <View style={s.header}><Text style={note}>{data ? formatDayLabel(data.statisticsDate) : state.kind === 'loading' ? '正在读取统计日' : '统计日暂不可用'}</Text>
        </View>
        <Text accessibilityRole="header" style={[s.title, { color: colors.ink, fontFamily: 'serif' }]}>今日健康</Text>
        <Text style={body}>好好吃饭，慢慢记录。</Text>
        <Pressable ref={lens} accessibilityRole="button" accessibilityLabel="查看今日估算与数据完整性" accessibilityHint="打开今日概况" onPress={() => { rememberFocus(lens); setOverview(true); }}
          style={({ pressed }) => [s.lensWrap, { marginVertical: height < 760 ? 16 : 28, transform: [{ scale: pressed ? 0.99 : 1 }] }]}>
          <GlassSurface radius={lensSize / 2} style={[s.lens, { width: lensSize, minHeight: lensSize }]}>
            <View style={[s.innerRim, { borderColor: colors.edge }]} pointerEvents="none" />
            <Text style={note}>今日估算</Text>
            {state.kind === 'loading' ? <><ActivityIndicator color={colors.ink} /><Text style={body}>正在读取</Text></> : state.kind === 'error' ?
              <><Text accessibilityRole="alert" style={[s.unknown, { color: colors.ink }]}>暂不可用</Text><Text style={note}>本机数据读取失败</Text></> :
              <><Text style={[estimate?.unit ? s.value : s.unknown, { color: colors.ink, fontFamily: 'serif' }]}>{estimate?.value}</Text>
                {estimate?.unit ? <Text style={body}>{estimate.unit}</Text> : null}
                <Text style={[note, s.center]}>{estimate?.range}</Text>
                {data && !data.meals.length ? <Text style={note}>今天还没有饮食记录</Text> : null}
              </>}
          </GlassSurface>
        </Pressable>
        {data?.incompleteCount ? <Text accessibilityLiveRegion="polite" style={[note, s.center]}>
          {data.total ? '部分估算 · ' : ''}{data.incompleteCount} 条记录待识别或完善</Text> : null}
        <Text style={[note, s.center, { marginBottom: 16 }]}>{data?.target ? `已确认目标 · ${Math.round(data.target.kcal)} kcal` : data ? '目标未设置' : '目标状态暂不可用'}</Text>
        {planning?.review?.due ? <Text style={[note, s.center]}>已到28天复核时间 · 请在健康档案中复核</Text> : null}
        {planning?.review?.clockReversed ? <Text style={[note, s.center]}>设备时间已回拨 · 请校准时间</Text> : null}
        {planning?.current && planning.profile?.revision !== planning.current.profile_revision ? <Text style={[note, s.center]}>档案已修改 · 新目标需确认后生效</Text> : null}
        {conditionRows.includes('aiSetup') ? <Pressable accessibilityRole="button" accessibilityLabel={pauseReason ? 'AI 识别已暂停，去设置' : 'AI 未设置，去设置'} onPress={onAiKey}
          style={({ pressed }) => [s.conditionRow, { borderColor: colors.rule, backgroundColor: pressed ? colors.pressed : 'transparent' }]}>
          <Icon name="key" color={colors.ink} size={20} />
          <Text style={[body, { flex: 1 }]}>{pauseReason ? 'AI 识别已暂停' : 'AI 未设置'}</Text>
          <Text style={note}>去设置</Text><Icon name="chevron" color={colors.ink} size={20} />
        </Pressable> : null}
        {recent && recentStatus ? <Pressable accessibilityRole="button" accessibilityLabel={`查看最近一餐，${recentTime}，${recentStatus.line}`}
          onPress={() => onOpenMeal(recent.id)} style={{ marginTop: 16 }}>
          <GlassSurface radius={24} style={s.recent}>
            {recent.photoPath ? <MealThumb key={recent.photoPath} uri={toUri(recent.photoPath)} /> : <Icon name="photo" color={colors.muted} size={40} />}
            <View style={s.flex}><Text style={body}>最近一餐 · {recentTime}</Text><Text style={note}>{recentStatus.line}</Text></View>
            <Icon name="chevron" color={colors.ink} />
          </GlassSurface>
        </Pressable> : null}
        {online === false ? <Text style={[note, s.center, { marginTop: 12 }]}>当前离线 · 照片先保存在本机</Text> : null}
        {state.kind === 'error' ? actionRow('重新读取本机数据', onRefresh) : null}
        {keyReadError && state.kind !== 'error' ? actionRow('重新读取 AI 状态', onRefresh) : null}
      </ScrollView>
      <View pointerEvents="box-none" style={[s.dockArea, { paddingBottom: inset.bottom + 16, paddingLeft: inset.left + 16, paddingRight: inset.right + 16 }]}>
        <View pointerEvents="box-none" style={[s.dock, { width: Math.min(342, width - inset.left - inset.right - 32) }]}>
          {slots.map(dockButton)}
        </View>
      </View>
    </View>
    <Sheet visible={sourceOpen} restoreFocusOnClose={!sourceController.hasSelection()} title="记录这一餐" onClose={() => sourceController.cancel()}>
      <PillButton label="拍照" onPress={() => sourceController.choose('camera')} />
      <PillButton label="从相册选择" onPress={() => sourceController.choose('library')} />
      <PillButton label="取消" onPress={() => sourceController.cancel()} />
    </Sheet>
    <Sheet visible={overview} title="今日概况" onClose={() => setOverview(false)}>
      <Text style={body}>{data ? `${formatDayLabel(data.statisticsDate)} · 每日04:00起算` : '本机数据暂不可用'}</Text>
      <Text style={body}>{data?.total ? `${estimate?.value} kcal，${estimate?.range}` : data ? '营养待估算，不以未知数据代替0' : '请返回重新读取'}</Text>
      {data?.incompleteCount ? <Text style={note}>还有 {data.incompleteCount} 条待处理，暂不计算参考剩余。</Text> : null}
      {(['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={[s.split, fontScale > 1.3 && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <Text style={body}>{['蛋白质', '脂肪', '碳水化合物'][i]}</Text><Text style={body}>{data?.total ? `${data.total[key].toFixed(1)} g` : '待估算'}</Text>
      </View>)}
      <Text style={body}>{data?.target ? `已确认营养目标 ${Math.round(data.target.kcal)} kcal` : '营养目标未设置'}</Text>
      {data?.remaining !== null && data?.remaining !== undefined ? <Text style={note}>{data.remaining < 0 ? '估算中心值高于参考目标' : '参考剩余'} {Math.round(Math.abs(data.remaining))} kcal</Text> : null}
      {data?.total && data.target && data.total.low <= data.target.kcal && data.total.high >= data.target.kcal ? <Text style={note}>估算范围跨越目标，暂不能判断是否超出。</Text> : null}
      {actionRow('查看健康档案与已确认计划', () => { setOverview(false); onHealth(); })}
      <View style={s.split}><Text style={[body, s.flex]}>减少透明效果（本次会话）</Text><Switch value={reducedGlass} onValueChange={setReducedGlass} accessibilityLabel="减少透明效果，关闭实时模糊" /></View>
    </Sheet>
  </MoonlightScene>;
}

function MealThumb({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  const { colors } = useMoonlight();
  return failed ? <Icon name="camera" color={colors.muted} size={40} /> :
    <Image source={{ uri }} style={s.thumb} onError={() => setFailed(true)} accessibilityLabel="最近一餐照片" />;
}
const s = StyleSheet.create({
  page: { paddingHorizontal: 24, alignSelf: 'center', width: '100%', maxWidth: 600 }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 },
  title: { fontSize: 30, lineHeight: 40, marginTop: 4, marginBottom: 8, letterSpacing: 2 }, lensWrap: { alignSelf: 'center' },
  lens: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  innerRim: { ...StyleSheet.absoluteFill, margin: 8, borderRadius: 999, borderWidth: 1 },
  value: { fontSize: 48, lineHeight: 60, fontVariant: ['tabular-nums'], textAlign: 'center' }, unknown: { fontSize: 36, lineHeight: 46 }, center: { textAlign: 'center' },
  recent: { padding: 14, gap: 14, flexDirection: 'row', alignItems: 'center' }, thumb: { width: 72, height: 72, borderRadius: 18 }, flex: { flex: 1 },
  conditionRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  dockArea: { alignItems: 'center', paddingTop: 8 },
  dock: { minHeight: 96, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actionRow: { minHeight: 56, paddingVertical: 14, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, split: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
});
