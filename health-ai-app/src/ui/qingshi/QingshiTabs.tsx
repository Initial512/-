import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Surface } from '../moonlight/Surface.tsx';
import { Icon, type IconName } from '../moonlight/Icon.tsx';
import { useMoonlight } from '../moonlight/theme.tsx';
import { type PhotoSource } from '../../features/meals/photoSourceFlow.ts';
import { colors, motion, radius, tabBarHeight } from './index.tsx';
import { EdgeFade } from './premium/Motion.tsx';
export type QingshiTab = 'home' | 'records' | 'recipes' | 'me';
type TabDef = { key: QingshiTab | 'camera'; label: string; icon: IconName };
const tabs: TabDef[] = [
  { key: 'home', label: '首页', icon: 'home' }, { key: 'records', label: '饮食', icon: 'meal' },
  { key: 'camera', label: '记录一餐', icon: 'plus' }, { key: 'recipes', label: '食谱', icon: 'recipe' }, { key: 'me', label: '我的', icon: 'person' },
];
const ROW = 48, TILE_HEIGHT = 40, TILE_INSET = 3, LABEL_GAP = 5;
/**
 * 所有主页面的加号直接打开应用内相机。
 * 选中的入口展开出名字（图标 + 标签并排），下面垫一块浅色圆角块；切换时浅色块用弹簧滑过去。
 * 未选中只有描边图标，名字留给读屏。按压只降透明度，不画涟漪。「+」是 48×32 墨色胶囊。
 */
export function QingshiTabs({ active, onSelect, onPickSource, showEdgeFade = true }: {
  active: QingshiTab; onSelect: (tab: QingshiTab) => void;
  onPickSource: (source: PhotoSource) => void | Promise<void>; showEdgeFade?: boolean;
}) {
  const inset = useSafeAreaInsets();
  const { reduceMotion } = useMoonlight();
  const [width, setWidth] = useState(0);
  const segment = width / tabs.length;
  const index = tabs.findIndex(tab => tab.key === active);
  const [x] = useState(() => new Animated.Value(0));
  // 第一次量到宽度时直接就位，之后的切换才滑动。
  const placed = useRef(false);
  useEffect(() => {
    if (segment === 0) return;
    const target = index * segment;
    if (reduceMotion || !placed.current) { placed.current = true; x.setValue(target); return; }
    const spring = Animated.spring(x, { toValue: target, speed: 20, bounciness: 5, useNativeDriver: process.env.EXPO_OS !== 'web' });
    spring.start();
    return () => spring.stop();
  }, [index, segment, reduceMotion, x]);
  return <Surface radius={0} style={[s.dock, { paddingBottom: Math.max(inset.bottom, 6), paddingLeft: inset.left + 8, paddingRight: inset.right + 8 }]}>
    {/* 内容收进底栏前先渐隐，不用模糊。 */}
    {showEdgeFade ? <EdgeFade style={{ top: -18 }} /> : null}
    <View testID="tab-row" style={s.row} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {segment > 0 ? <Animated.View testID="tab-tile" pointerEvents="none" style={[s.tile, { width: segment - TILE_INSET * 2, transform: [{ translateX: x }] }]} /> : null}
      {tabs.map(tab => <TabItem key={tab.key} tab={tab} selected={tab.key === active}
        onPress={() => { if (tab.key === 'camera') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); return tab.key === 'camera' ? onPickSource('camera') : onSelect(tab.key); }} />)}
    </View>
  </Surface>;
}

function TabItem({ tab, selected, onPress }: { tab: TabDef; selected: boolean; onPress: () => void | Promise<void> }) {
  const { reduceMotion } = useMoonlight();
  const [on] = useState(() => new Animated.Value(selected ? 1 : 0));
  const [labelWidth, setLabelWidth] = useState(0);
  useEffect(() => {
    const toValue = selected ? 1 : 0;
    if (reduceMotion) { on.setValue(toValue); return; }
    const animation = Animated.timing(on, { toValue, duration: motion.quick + 40, easing: Easing.out(Easing.cubic), useNativeDriver: process.env.EXPO_OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [selected, reduceMotion, on]);
  // 标签始终占位：未选中时整组右移半个标签宽，图标正好居中；选中时回到原位，标签淡入。
  const shift = (labelWidth + LABEL_GAP) / 2;
  return <Pressable accessibilityRole="button" accessibilityLabel={tab.label} accessibilityState={{ selected }}
    onPress={onPress} style={({ pressed }) => [s.tab, pressed && s.pressed]}>
    {tab.key === 'camera' ? <View style={s.plus}><Icon name={tab.icon} size={20} color={colors.surface} /></View>
      : <Animated.View style={[s.item, { transform: [{ translateX: on.interpolate({ inputRange: [0, 1], outputRange: [shift, 0] }) }] }]}>
        <Icon name={tab.icon} size={24} weight={selected ? 'fill' : 'regular'} color={selected ? colors.text : colors.muted} />
        <Animated.Text numberOfLines={1} maxFontSizeMultiplier={1.3} onLayout={e => setLabelWidth(e.nativeEvent.layout.width)}
          style={[s.label, { opacity: on }]}>{tab.label}</Animated.Text>
      </Animated.View>}
  </Pressable>;
}
const s = StyleSheet.create({
  dock: { minHeight: tabBarHeight, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  // 隐藏标签在窄屏平移时可能越过整行，限制绘制范围而不影响栏上方的渐隐。
  row: { flexDirection: 'row', alignItems: 'center', minHeight: ROW, overflow: 'hidden' },
  // 浅色块：选中指示器底色，放在白色底栏上；不加阴影和描边。
  tile: { position: 'absolute', left: TILE_INSET, top: (ROW - TILE_HEIGHT) / 2, height: TILE_HEIGHT, borderRadius: radius.sm, backgroundColor: colors.selected },
  // 整列都是触控区（约 69×48dp），图标本身不必撑到 44。底栏贴着系统手势条，不再额外垫 8。
  tab: { flex: 1, minWidth: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.55 },
  item: { flexDirection: 'row', alignItems: 'center', gap: LABEL_GAP },
  label: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  plus: { width: 48, height: 32, borderRadius: radius.pill, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
});
