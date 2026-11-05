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
/** 所有主页面的加号直接打开应用内相机。 */
export function OreaTabs({ active, onSelect, onPickSource }: { active: OreaTab; onSelect: (tab: OreaTab) => void; onPickSource: (source: PhotoSource) => void | Promise<void> }) {
  const inset = useSafeAreaInsets();
  return <Surface radius={0} style={[s.dock, { paddingBottom: inset.bottom + 8, paddingLeft: inset.left + 8, paddingRight: inset.right + 8 }]}>
    {/* 内容收进底栏前先渐隐，不用模糊。 */}
    <EdgeFade style={{ top: -18 }} />
    {tabs.map(tab => <Pressable key={tab.key} accessibilityRole="button" accessibilityLabel={tab.label} accessibilityState={{ selected: tab.key === active }}
      onPress={() => { if (tab.key === 'camera') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); return tab.key === 'camera' ? onPickSource('camera') : onSelect(tab.key); }} style={({ pressed }) => [s.tab, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={tab.key === 'camera' ? s.plus : undefined}><Icon name={tab.icon} size={tab.key === 'camera' ? 29 : 23} weight={tab.key === active ? 'fill' : 'regular'} color={tab.key === 'camera' ? '#FFFFFF' : tab.key === active ? colors.text : colors.muted} /></View>
      {tab.key !== 'camera' ? <Text style={[s.label, tab.key === active && { color: colors.text, fontWeight: '700' }]}>{tab.label}</Text> : null}
    </Pressable>)}
  </Surface>;
}
const s = StyleSheet.create({
  dock: { minHeight: tabBarHeight, flexDirection: 'row', alignItems: 'center', paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#E7EAF0' },
  tab: { flex: 1, minWidth: 44, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 4 },
  label: { color: colors.muted, fontSize: 11 }, plus: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#17243B', boxShadow: '0px 3px 8px rgba(23,36,59,0.20)', alignItems: 'center', justifyContent: 'center' },
});
