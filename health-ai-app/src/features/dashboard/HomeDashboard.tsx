import type { ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { progress, type DashboardData, type DashboardMeal } from '../../domain/dashboard/dashboard.ts';

export type DashboardState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; data: DashboardData };

function mealStatus(m: DashboardMeal): string {
  if (m.status === 'processing') return '正在识别';
  if (m.status === 'failed_final') return '识别失败 · 可在诊断中重试';
  if (m.status === 'retry_wait') return '等待重试';
  if (m.status !== 'completed') return '待识别';
  return m.incomplete ? '食物已识别 · 营养待完善' : '已估算';
}

function Action({ label, onPress, secondary = false }: { label: string; onPress: () => void; secondary?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [s.action, secondary && s.secondary, pressed && { opacity: 0.65 }]}>
    <Text style={[s.actionText, secondary && { color: '#14634F' }]}>{label}</Text>
  </Pressable>;
}

export function HomeDashboard({ state, running, hasKey, online, toUri, onCamera, onLibrary, onTools, onRefresh, onDelete, composer } : {
  composer: ReactNode; state: DashboardState; running: boolean; hasKey: boolean; online: boolean | null;
  toUri: (path: string) => string; onCamera: () => void; onLibrary: () => void; onTools: () => void;
  onRefresh: () => void; onDelete: (id: string) => void;
}) {
  const dark = useColorScheme() === 'dark';
  const color = { color: dark ? '#EFF7F3' : '#193A31' };
  const muted = { color: dark ? '#B5C9C1' : '#53685F' };
  const card = { backgroundColor: dark ? '#203B33' : '#FFFFFF', borderColor: dark ? '#466157' : '#DEE8E1' };
  const data = state.kind === 'ready' ? state.data : null;
  return <View style={s.stack}>
    <View style={s.header}>
      <View style={s.flex}><Text style={[s.eyebrow, muted]}>每一餐，慢慢记录</Text><Text style={[s.title, color]}>今日健康</Text></View>
      <Action label="AI 与诊断" onPress={onTools} secondary />
    </View>
    {data ? <Text style={muted}>统计日 {data.statisticsDate} · 每日 04:00 起算</Text> : null}
    {state.kind === 'loading' ? <View style={[s.card, card]}><ActivityIndicator accessibilityLabel="正在加载首页" /><Text style={color}>正在读取本地记录…</Text></View> : null}
    {state.kind === 'error' ? <View accessibilityRole="alert" style={[s.card, card]}>
      <Text style={[s.h2, color]}>首页数据加载失败</Text><Text style={muted}>暂时无法读取本地数据，请重试。</Text>
      <Action label="重新加载" onPress={onRefresh} />
    </View> : null}
    {data ? <>
      <View style={[s.card, card]}>
        <Text style={[s.h2, color]}>今日估算摄入</Text>
        <View style={s.numberRow}><Text style={[s.hero, color]}>{data.total === null ? '—' : Math.round(data.total.kcal)}</Text><Text style={muted}>kcal</Text></View>
        <Text style={muted}>{data.total === null ? '已有记录尚无可靠营养估算' : `估算范围 ${Math.round(data.total.low)}–${Math.round(data.total.high)} kcal`}</Text>
        <View style={s.divider} />
        <View style={s.columns}>
          <View style={s.flex}><Text style={muted}>每日目标参考</Text><Text style={[s.value, color]}>{data.target ? `${Math.round(data.target.kcal)} kcal` : '未设置'}</Text></View>
          <View style={s.flex}><Text style={muted}>{data.remaining !== null && data.remaining < 0 ? '估算中心值高于目标' : '参考剩余热量'}</Text>
            <Text style={[s.value, color]}>{data.remaining === null ? '—' : `${Math.round(Math.abs(data.remaining))} kcal`}</Text></View>
        </View>
        {data.target === null ? <Text style={muted}>尚无已确认的营养计划，暂不计算目标进度。</Text> : null}
        {data.incompleteCount ? <Text accessibilityLiveRegion="polite" style={muted}>还有 {data.incompleteCount} 条记录待识别或完善，当前合计不完整，暂不计算剩余。</Text> : null}
        {data.total && data.target && data.total.low <= data.target.kcal && data.total.high >= data.target.kcal && data.total.high !== data.total.low
          ? <Text style={muted}>估算范围跨越目标，不能据此判断是否超出。</Text> : null}
      </View>
      <View style={[s.card, card]}>
        <Text style={[s.h2, color]}>三大营养素</Text>
        {([['protein', '蛋白质'], ['fat', '脂肪'], ['carbs', '碳水化合物']] as const).map(([key, label]) => {
          const value = data.total?.[key] ?? null;
          const p = progress(value, data.target?.[key]);
          return <View key={key} style={s.macro}>
            <View style={s.header}><Text style={color}>{label}</Text><Text style={muted}>{value === null ? '待估算' : `${value.toFixed(1)} g`} / {data.target ? `${data.target[key].toFixed(1)} g` : '目标未设置'}</Text></View>
            <View accessibilityRole={p === null ? 'text' : 'progressbar'} accessibilityLabel={`${label}目标进度${p === null ? '暂不可用' : ''}`}
              accessibilityValue={p === null ? undefined : { min: 0, max: 100, now: Math.round(p * 100) }} style={s.track}>
              <View style={[s.fill, { width: `${(p ?? 0) * 100}%` }]} />
            </View>
          </View>;
        })}
        <Text style={muted}>营养为估算值；待识别、待确认及失效数据不计入。</Text>
      </View>
    </> : null}
    <View style={[s.card, card]}>
      <Text style={[s.h2, color]}>记录这一餐</Text>
      <Text style={muted}>{online === false ? '当前离线，照片先保存在本机，联网后补做识别。' : '照片先保存在本机，识别时直连 DeepSeek。调用费用由你的账户承担。'}</Text>
      {!hasKey ? <Text style={muted}>尚未配置 Key，可先保存照片，在「AI 与诊断」中配置后识别。</Text> : null}
      <View style={s.columns}><Action label="AI 拍照记录" onPress={onCamera} /><Action label="从相册记录" onPress={onLibrary} secondary /></View>
      {composer}
      {running ? <View style={s.columns}><ActivityIndicator /><Text accessibilityLiveRegion="polite" style={color}>识别任务处理中，完成后自动更新</Text></View> : null}
    </View>
    {data ? <>
      <View style={s.header}><Text style={[s.h2, color]}>今日饮食 · {data.meals.length} 条</Text><Action label="刷新" onPress={onRefresh} secondary /></View>
      {!data.meals.length ? <View style={[s.card, card]}><Text style={[s.h2, color]}>今天还没有饮食记录</Text><Text style={muted}>拍下第一餐，开始了解今天的饮食。</Text></View> : null}
      {data.meals.map((m) => {
        const at = new Date(m.capturedAt + m.tzOffset * 60_000);
        const time = `${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')}`;
        const labels: Record<string, string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
        return <View key={m.id} style={[s.card, card]}>
          <View style={s.columns}>
            {m.photoPath ? <Image source={{ uri: toUri(m.photoPath) }} style={s.thumb} accessibilityLabel="餐食照片" /> : null}
            <View style={s.flex}><Text style={[s.h2, color]}>{m.mealType ? labels[m.mealType] ?? '餐食' : '餐食'} · {time}</Text>
              <Text style={color}>{m.names.join('、') || '餐食照片已保存'}</Text><Text style={muted}>{mealStatus(m)}</Text></View>
          </View>
          <Text style={[s.value, color]}>{m.nutrition ? `约 ${Math.round(m.nutrition.kcal)} kcal${m.incomplete ? '（部分估算）' : ''}` : '热量待估算'}</Text>
          {m.nutrition ? <Text style={muted}>范围 {Math.round(m.nutrition.low)}–{Math.round(m.nutrition.high)} kcal</Text> : null}
          <Action label="删除记录" onPress={() => onDelete(m.id)} secondary />
        </View>;
      })}
    </> : null}
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 18 }, flex: { flex: 1 }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { fontSize: 30, fontWeight: '700', marginTop: 4 }, eyebrow: { fontSize: 13 }, h2: { fontSize: 18, fontWeight: '600' },
  card: { padding: 20, borderRadius: 22, borderWidth: 1, gap: 12 }, hero: { fontSize: 54, fontWeight: '700', fontVariant: ['tabular-nums'] },
  numberRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 }, columns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  value: { fontSize: 20, fontWeight: '600', marginTop: 4 }, divider: { height: 1, backgroundColor: '#91A79C', opacity: 0.4, marginVertical: 4 },
  macro: { gap: 8, paddingVertical: 4 }, track: { height: 7, backgroundColor: '#C4D6CC', borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: '#32866A' }, thumb: { width: 64, height: 64, borderRadius: 12 },
  action: { minHeight: 48, backgroundColor: '#14634F', paddingHorizontal: 16, paddingVertical: 13, borderRadius: 14, justifyContent: 'center' },
  secondary: { backgroundColor: '#E2EEE7' }, actionText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
});
