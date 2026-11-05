import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Surface } from '../moonlight/Surface.tsx';
import { Icon, type IconName } from '../moonlight/Icon.tsx';
import { type PhotoSource } from '../../features/meals/photoSourceFlow.ts';
import { colors, tabBarHeight } from './index.tsx';
import { EdgeFade } from './premium/Motion.tsx';
export type OreaTab = 'home' | 'records' | 'exercise' | 'me';
const tabs: { key: OreaTab | 'camera'; label: string; icon: IconName }[] = [
  { key: 'home', label: '首页', icon: 'home' }, { key: 'records', label: '饮食', icon: 'meal' },
  { key: 'camera', label: '记录一餐', icon: 'plus' }, { key: 'exercise', label: '运动', icon: 'exercise' }, { key: 'me', label: '我的', icon: 'person' },
];
/**
 * 所有主页面的加号直接打开应用内相机。
 * 选中项：图标放进 56×30 的淡色胶囊指示器（Material 3 导航栏写法），实心墨色；未选中为描边次文字色。
 * 两侧（指示器 30 + 间距 4 + 标签 14 = 48）和中间 48 的「+」同高，视觉重心在一条线上。
 */
export function OreaTabs({ active, onSelect, onPickSource }: { active: OreaTab; onSelect: (tab: OreaTab) => void; onPickSource: (source: PhotoSource) => void | Promise<void> }) {
  const inset = useSafeAreaInsets();
  return <Surface radius={0} style={[s.dock, { paddingBottom: inset.bottom + 8, paddingLeft: inset.left + 8, paddingRight: inset.right + 8 }]}>
    {/* 内容收进底栏前先渐隐，不用模糊。 */}
    <EdgeFade style={{ top: -18 }} />
    {tabs.map(tab => {
      const selected = tab.key === active;
      const camera = tab.key === 'camera';
      return <Pressable key={tab.key} accessibilityRole="button" accessibilityLabel={tab.label} accessibilityState={{ selected }}
        onPress={() => { if (tab.key === 'camera') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); return tab.key === 'camera' ? onPickSource('camera') : onSelect(tab.key); }} style={({ pressed }) => [s.tab, { opacity: pressed ? 0.6 : 1 }]}>
        {camera ? <View style={s.plus}><Icon name={tab.icon} size={24} strokeWidth={2.2} color="#FFFFFF" /></View>
          : <View style={[s.indicator, selected && s.indicatorOn]}><Icon name={tab.icon} size={22} weight={selected ? 'fill' : 'regular'} color={selected ? colors.text : colors.muted} /></View>}
        {!camera ? <Text style={[s.label, selected && s.labelOn]}>{tab.label}</Text> : null}
      </Pressable>;
    })}
  </Surface>;
}
const s = StyleSheet.create({
  dock: { minHeight: tabBarHeight, flexDirection: 'row', alignItems: 'center', paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  tab: { flex: 1, minWidth: 44, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 4 },
  indicator: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, indicatorOn: { backgroundColor: colors.selected },
  label: { color: colors.muted, fontSize: 11, lineHeight: 14, fontWeight: '500' }, labelOn: { color: colors.text, fontWeight: '600' },
  // 「+」与两侧同高（48）；阴影与卡片同色系，只略重一点表示它是唯一的主动作。
  plus: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.text, boxShadow: '0px 4px 12px rgba(23,36,59,0.18)', alignItems: 'center', justifyContent: 'center' },
});
