import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Surface } from '../moonlight/Surface.tsx';
import { Icon, type IconName } from '../moonlight/Icon.tsx';
import { type PhotoSource } from '../../features/meals/photoSourceFlow.ts';
import { colors, radius, tabBarHeight } from './index.tsx';
import { EdgeFade } from './premium/Motion.tsx';
export type OreaTab = 'home' | 'records' | 'exercise' | 'me';
const tabs: { key: OreaTab | 'camera'; label: string; icon: IconName }[] = [
  { key: 'home', label: '首页', icon: 'home' }, { key: 'records', label: '饮食', icon: 'meal' },
  { key: 'camera', label: '记录一餐', icon: 'plus' }, { key: 'exercise', label: '运动', icon: 'exercise' }, { key: 'me', label: '我的', icon: 'person' },
];
/**
 * 所有主页面的加号直接打开应用内相机。
 * 选中态不用任何底色块：实心墨色图标 + 墨色 600 标签 + 标签下 4dp 墨色圆点；未选中为描边次文字色、400 标签。
 * 按压只降透明度，不画涟漪或底色。「+」是 48×32 墨色胶囊，比两侧图标重一级但不再是压住整条栏的大圆。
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
        onPress={() => { if (tab.key === 'camera') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); return tab.key === 'camera' ? onPickSource('camera') : onSelect(tab.key); }} style={({ pressed }) => [s.tab, pressed && s.pressed]}>
        {camera ? <View style={s.plus}><Icon name={tab.icon} size={20} color={colors.surface} /></View> : <>
          <Icon name={tab.icon} size={24} weight={selected ? 'fill' : 'regular'} color={selected ? colors.text : colors.muted} />
          <Text numberOfLines={1} style={[s.label, selected && s.labelOn]}>{tab.label}</Text>
          {/* 未选中也占位，切换时图标和标签不跳。 */}
          <View style={[s.dot, selected && s.dotOn]} />
        </>}
      </Pressable>;
    })}
  </Surface>;
}
const DOT = 4, DOT_GAP = 3;
const s = StyleSheet.create({
  dock: { minHeight: tabBarHeight, flexDirection: 'row', alignItems: 'center', paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  // 整列都是触控区（约 75×52dp），图标本身不必撑到 44。
  tab: { flex: 1, minWidth: 44, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.55 },
  label: { marginTop: 2, color: colors.muted, fontSize: 12, lineHeight: 16, fontWeight: '400', letterSpacing: 0.2 }, labelOn: { color: colors.text, fontWeight: '600' },
  dot: { marginTop: DOT_GAP, width: DOT, height: DOT, borderRadius: DOT / 2 }, dotOn: { backgroundColor: colors.text },
  // 底部补上与圆点行相同的 7dp，让胶囊中心对齐两侧「图标 + 标签」的中心，而不是含空圆点行的几何中心。
  plus: { width: 48, height: 32, borderRadius: radius.pill, marginBottom: DOT_GAP + DOT, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
});
