import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DashboardState } from './HomeDashboard.tsx';
import type { PlanningState } from '../../infrastructure/persistence/healthRepository.ts';
import { estimateText, statusText } from '../meals/presentation.ts';
import { GlassIconButton, GlassSurface, MoonlightScene } from '../../ui/moonlight/Glass.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

export function MoonlightHome({ state, online, hasKey, pauseReason, onCamera, onLibrary, onProfile, onTools, onRefresh, onOpenMeal, composer, hasComposer, toUri, planning }: {
  state: DashboardState; online: boolean | null; hasKey: boolean; pauseReason: string | null;
  onCamera: () => void; onLibrary: () => void; onProfile: () => void; onTools: () => void; onRefresh: () => void;
  onOpenMeal: (id: string) => void; composer: ReactNode; hasComposer: boolean;
  toUri: (path: string) => string;
  planning: PlanningState | null;
}) {
  const { colors, dark, reducedGlass, setReducedGlass, rememberFocus } = useMoonlight();
  const lens = useRef<ComponentRef<typeof View> | null>(null);
  const { width, height, fontScale } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const [sheet, setSheet] = useState<'overview' | 'records' | 'profile' | null>(null);
  const data = state.kind === 'ready' ? state.data : null;
  const recent = data?.meals[0];
  const estimate = data ? estimateText(data.total) : null;
  const lensSize = Math.min(width - 48, fontScale > 1.3 ? 300 : 280);
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22 };
  const actionRow = (label: string, action: () => void) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action}
    style={({ pressed }) => [s.actionRow, { borderColor: colors.rule, backgroundColor: pressed ? colors.pressed : 'transparent' }]}>
    <Text style={[body, { flex: 1 }]}>{label}</Text><Icon name="chevron" color={colors.ink} />
  </Pressable>;
  return <MoonlightScene>
    <ScrollView contentContainerStyle={[s.page, { paddingTop: inset.top + 16, paddingBottom: inset.bottom + 126, minHeight: height }]}
      keyboardShouldPersistTaps="handled" importantForAccessibility={sheet ? 'no-hide-descendants' : 'auto'}>
      <View style={s.header}><Text style={note}>{data?.statisticsDate.replaceAll('-', '.') ?? '正在读取统计日'}</Text>
        <GlassIconButton icon="person" label="打开我的与健康档案" opensOverlay onPress={() => setSheet('profile')} />
      </View>
      <Text accessibilityRole="header" style={[s.title, { color: colors.ink, fontFamily: 'serif' }]}>今日健康</Text>
      <Text style={body}>好好吃饭，慢慢记录。</Text>
      <Pressable ref={lens} accessibilityRole="button" accessibilityLabel="查看今日估算与数据完整性" accessibilityHint="打开今日概况" onPress={() => { rememberFocus(lens); setSheet('overview'); }}
        style={({ pressed }) => [s.lensWrap, { marginVertical: height < 760 ? 20 : 32, transform: [{ scale: pressed ? 0.99 : 1 }] }]}>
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
      <Text style={[note, s.center, { marginBottom: 20 }]}>{data?.target ? `已确认目标 · ${Math.round(data.target.kcal)} kcal` : data ? '目标未设置' : '目标状态暂不可用'}</Text>
      {planning?.review?.due ? <Text style={[note, s.center]}>已到28天复核时间 · 请在健康档案中复核</Text> : null}
      {planning?.review?.clockReversed ? <Text style={[note, s.center]}>设备时间已回拨 · 请校准时间</Text> : null}
      {planning?.current && planning.profile?.revision !== planning.current.profile_revision ? <Text style={[note, s.center]}>档案已修改 · 新目标需确认后生效</Text> : null}
      {recent ? <Pressable accessibilityRole="button" accessibilityLabel={`查看最近一餐，${recent.names.join('、') || '餐食照片'}，${statusText(recent.status, !!recent.nutrition)}`}
        onPress={() => onOpenMeal(recent.id)}>
        <GlassSurface radius={24} style={s.recent}>
          {recent.photoPath ? <MealThumb key={recent.photoPath} uri={toUri(recent.photoPath)} /> : <Icon name="records" color={colors.muted} size={40} />}
          <View style={s.flex}><Text style={body}>最近一餐</Text><Text style={note}>{statusText(recent.status, !!recent.nutrition)}</Text></View>
          <Icon name="chevron" color={colors.ink} />
        </GlassSurface>
      </Pressable> : null}
      {online === false ? <Text style={[note, s.center]}>当前离线 · 照片先保存在本机</Text> : null}
      {!hasKey || pauseReason ? <Text style={[note, s.center]}>识别服务待配置 · 可先保存照片</Text> : null}
      {state.kind === 'error' ? actionRow('重新读取本机数据', onRefresh) : null}
      {hasComposer ? composer : null}
    </ScrollView>
    <View importantForAccessibility={sheet ? 'no-hide-descendants' : 'auto'} style={[s.dock, { bottom: inset.bottom + 12, backgroundColor: dark ? 'rgba(24,27,36,0.94)' : 'rgba(244,246,252,0.94)' }]}>
      <GlassIconButton icon="overview" label="查看今日概况" opensOverlay onPress={() => setSheet('overview')} />
      <GlassIconButton testID="camera-action" icon="camera" large label="拍照记录这一餐" hint="长按可查看图标说明，相册入口在我的菜单中" onPress={onCamera} />
      <GlassIconButton icon="records" label="查看今日饮食记录" opensOverlay onPress={() => setSheet('records')} />
    </View>
    <Sheet visible={sheet === 'overview'} title="今日概况" onClose={() => setSheet(null)}>
      <Text style={body}>{data ? `${data.statisticsDate} · 每日04:00起算` : '本机数据暂不可用'}</Text>
      <Text style={body}>{data?.total ? `${estimate?.value} kcal，${estimate?.range}` : data ? '营养待估算，不以未知数据代替0' : '请返回重新读取'}</Text>
      {data?.incompleteCount ? <Text style={note}>还有 {data.incompleteCount} 条待处理，暂不计算参考剩余。</Text> : null}
      {(['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={[s.split, fontScale > 1.3 && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <Text style={body}>{['蛋白质', '脂肪', '碳水化合物'][i]}</Text><Text style={body}>{data?.total ? `${data.total[key].toFixed(1)} g` : '待估算'}</Text>
      </View>)}
      <Text style={body}>{data?.target ? `已确认营养目标 ${Math.round(data.target.kcal)} kcal` : '营养目标未设置'}</Text>
      {data?.remaining !== null && data?.remaining !== undefined ? <Text style={note}>{data.remaining < 0 ? '估算中心值高于参考目标' : '参考剩余'} {Math.round(Math.abs(data.remaining))} kcal</Text> : null}
      {data?.total && data.target && data.total.low <= data.target.kcal && data.total.high >= data.target.kcal ? <Text style={note}>估算范围跨越目标，暂不能判断是否超出。</Text> : null}
      {actionRow('查看健康档案与已确认计划', () => { setSheet(null); onProfile(); })}
      <View style={s.split}><Text style={[body, s.flex]}>减少透明效果（本次会话）</Text><Switch value={reducedGlass} onValueChange={setReducedGlass} accessibilityLabel="减少透明效果，关闭实时模糊" /></View>
    </Sheet>
    <Sheet visible={sheet === 'records'} title="今日饮食记录" onClose={() => setSheet(null)}>
      {!data?.meals.length ? <Text style={body}>今天还没有饮食记录。</Text> : data.meals.map(meal => <View key={meal.id}>
        {actionRow(`${meal.names.join('、') || '餐食照片'} · ${statusText(meal.status, !!meal.nutrition)}`, () => { setSheet(null); onOpenMeal(meal.id); })}
      </View>)}
      {actionRow('查看原有记录与诊断工具', () => { setSheet(null); onTools(); })}
    </Sheet>
    <Sheet visible={sheet === 'profile'} title="我的" onClose={() => setSheet(null)}>
      {actionRow('健康档案与营养目标', () => { setSheet(null); onProfile(); })}
      {actionRow('从相册记录这一餐', () => { setSheet(null); onLibrary(); })}
      {actionRow('AI与诊断', () => { setSheet(null); onTools(); })}
      <View style={s.split}><Text style={[body, s.flex]}>减少透明效果（本次会话）</Text><Switch value={reducedGlass} onValueChange={setReducedGlass} accessibilityLabel="减少透明效果" /></View>
      <Text style={note}>照片识别将直连DeepSeek，调用费用由你的账户承担。原有记录与Key保留在本机。</Text>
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
  page: { paddingHorizontal: 24, alignSelf: 'center', width: '100%', maxWidth: 600 }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 30, lineHeight: 40, marginTop: 4, marginBottom: 8 }, lensWrap: { alignSelf: 'center' },
  lens: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  innerRim: { ...StyleSheet.absoluteFill, margin: 8, borderRadius: 999, borderWidth: 1 },
  value: { fontSize: 48, lineHeight: 60, fontVariant: ['tabular-nums'], textAlign: 'center' }, unknown: { fontSize: 36, lineHeight: 46 }, center: { textAlign: 'center' },
  recent: { padding: 14, gap: 14, flexDirection: 'row', alignItems: 'center' }, thumb: { width: 72, height: 72, borderRadius: 18 }, flex: { flex: 1 },
  dock: { position: 'absolute', left: 24, right: 24, borderRadius: 44, minHeight: 96, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', maxWidth: 540, alignSelf: 'center' },
  actionRow: { minHeight: 56, paddingVertical: 14, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, split: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
});
