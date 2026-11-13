import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, FlatList, Image, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RECIPES, RECIPE_CATEGORIES, categoryLabel, filterRecipes, type Recipe, type RecipeCategory } from '../../domain/recipes/catalog.ts';
import { AiOrb } from '../../ui/moonlight/AiOrb.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { colors, motion, radius, rootTitleStyle, shadow } from '../../ui/oura/index.tsx';
import { BackgroundWash } from '../../ui/oura/Texture.tsx';
import { RecipeAssistantSheet } from './RecipeAssistantSheet.tsx';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';
import type { RecipeSession } from './useRecipeSession.ts';

const SIDE = 20, GAP = 12, FAB = 56, FAB_MARGIN = 16;
const NAME_LINE = 22, META_LINE = 18, CARD_TEXT_PAD = 26;
/** 菜品图在方形图片区里占的比例：四周留白，让去底的菜品浮在白卡上。 */
const DISH_SCALE = 0.86;
const CANCEL_WIDTH = 56;

/** 无描边的搜索胶囊：聚焦时变白并出现细光晕，右侧滑出「取消」。 */
function SearchField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const { reduceMotion } = useMoonlight();
  const input = useRef<ComponentRef<typeof TextInput> | null>(null);
  const [focused, setFocused] = useState(false);
  const [reveal] = useState(() => new Animated.Value(0));
  const mounted = useRef(false);
  useEffect(() => {
    // 首次挂载不动画：初始就是收起状态。
    if (!mounted.current) { mounted.current = true; return; }
    const animation = Animated.timing(reveal, { toValue: focused ? 1 : 0, duration: reduceMotion ? 0 : motion.quick + 60, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [focused, reduceMotion, reveal]);
  const cancel = () => { onChange(''); input.current?.blur(); Keyboard.dismiss(); };
  return <View style={s.searchRow}>
    <View style={[s.search, focused && s.searchOn]}>
      <Icon name="search" size={18} color={focused ? colors.text : colors.muted} />
      <TextInput ref={input} value={value} onChangeText={onChange} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        placeholder={`搜索 ${RECIPES.length} 道菜`} placeholderTextColor={colors.muted} accessibilityLabel="搜索菜名"
        returnKeyType="search" autoCorrect={false} underlineColorAndroid="transparent" selectionColor={colors.blue} style={s.searchInput} />
      {value ? <Pressable accessibilityRole="button" accessibilityLabel="清除搜索" hitSlop={10} onPress={() => onChange('')} style={s.clear}>
        <Icon name="close" size={11} strokeWidth={2.4} color={colors.surface} />
      </Pressable> : null}
    </View>
    <Animated.View style={{ width: reveal.interpolate({ inputRange: [0, 1], outputRange: [0, CANCEL_WIDTH] }), opacity: reveal, overflow: 'hidden' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="取消搜索" accessibilityElementsHidden={!focused} importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
        onPress={cancel} style={s.cancel}>
        <Text numberOfLines={1} style={s.cancelLabel}>取消</Text>
      </Pressable>
    </Animated.View>
  </View>;
}

/** 食谱首页：名称搜索、类别筛选、封面卡片。浏览完全离线；右下角圆形按钮打开 AI 推荐面板。 */
export function RecipesScreen({ session, hasKey, onOpenRecipe, onOpenKey }: {
  session: RecipeSession; hasKey: boolean; onOpenRecipe: (id: string) => void; onOpenKey: () => void;
}) {
  const inset = useSafeAreaInsets();
  const { reduceMotion } = useMoonlight();
  const { width, fontScale } = useWindowDimensions();
  const { saveFilters, savedFilters, saveScroll, savedScroll, openPanel } = session;
  const [query, setQuery] = useState(() => savedFilters().query);
  const [category, setCategory] = useState<RecipeCategory | null>(() => savedFilters().category);
  const list = useRef<ComponentRef<typeof FlatList<Recipe>> | null>(null);
  const recipes = useMemo(() => filterRecipes(query, category), [query, category]);

  const columns = width >= 840 ? 4 : width >= 560 ? 3 : 2;
  const cardWidth = Math.floor((width - SIDE * 2 - GAP * (columns - 1)) / columns);
  const dish = Math.round(cardWidth * DISH_SCALE);
  // 行高固定（文字各一行），才能在返回时准确恢复滚动位置。
  const rowHeight = cardWidth + CARD_TEXT_PAD + Math.ceil((NAME_LINE + META_LINE) * fontScale) + GAP;

  // 从详情返回时页面会重建：回到离开时的位置。
  useEffect(() => {
    const offset = savedScroll();
    if (offset > 0) list.current?.scrollToOffset({ offset, animated: false });
  }, [savedScroll]);
  const toTop = () => { saveScroll(0); list.current?.scrollToOffset({ offset: 0, animated: false }); };
  const select = (next: RecipeCategory | null) => { setCategory(next); saveFilters(query, next); toTop(); };
  const search = (text: string) => { setQuery(text); saveFilters(text, category); toTop(); };

  return <View style={[s.page, { paddingTop: inset.top + 24 }]}>
    <BackgroundWash />
    <Text accessibilityRole="header" style={s.title}>食谱</Text>
    <SearchField value={query} onChange={search} />
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.chips}>
        {[{ key: null, label: '全部' }, ...RECIPE_CATEGORIES].map(item => {
          const selected = item.key === category;
          return <Pressable key={item.key ?? 'all'} accessibilityRole="button" accessibilityLabel={`类别：${item.label}`} accessibilityState={{ selected }}
            onPress={() => select(item.key)} style={[s.chip, selected && s.chipOn]}>
            <Text style={[s.chipLabel, selected && s.chipLabelOn]}>{item.label}</Text>
          </Pressable>;
        })}
      </ScrollView>
    </View>
    <FlatList ref={list} key={columns} data={recipes} numColumns={columns} keyExtractor={recipe => recipe.id} keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag" style={s.list} columnWrapperStyle={s.row}
      // 底部留出 AI 按钮的位置：滚到底时最后一行完全露在按钮上方。
      contentContainerStyle={[s.listContent, { paddingBottom: FAB + FAB_MARGIN * 2 }]}
      getItemLayout={(_, index) => ({ length: rowHeight, offset: rowHeight * index, index })}
      onScroll={event => saveScroll(event.nativeEvent.contentOffset.y)} scrollEventThrottle={64}
      ListEmptyComponent={<View style={s.empty}><Text style={s.emptyTitle}>没有找到相关食谱</Text><Text style={s.emptyBody}>换个菜名，或切换到其他类别看看。</Text></View>}
      // 只保留视口上下各两屏的卡片：321 道菜，默认 21 屏会把大部分封面都留在内存里。
      windowSize={5}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}，${categoryLabel(item.category)}`} accessibilityHint="打开完整做法"
        onPress={() => onOpenRecipe(item.id)} style={({ pressed }) => [s.card, { width: cardWidth, height: rowHeight - GAP }, pressed && s.pressed]}>
        <View style={{ width: cardWidth, height: cardWidth, alignItems: 'center', justifyContent: 'center', paddingTop: cardWidth * 0.04 }}>
          <Image source={RECIPE_COVERS[item.id]} resizeMethod="resize" style={{ width: dish, height: dish }} accessible={false} />
        </View>
        <View style={s.cardText}>
          <Text numberOfLines={1} style={s.cardName}>{item.name}</Text>
          <View style={s.cardMeta}>
            <Text numberOfLines={1} style={s.cardCategory}>{categoryLabel(item.category)}</Text>
            {item.difficulty ? <View style={s.dots}>{[1, 2, 3, 4, 5].map(i => <View key={i} style={[s.dot, i <= item.difficulty! && s.dotOn]} />)}</View> : null}
          </View>
        </View>
      </Pressable>} />
    <Pressable accessibilityRole="button" accessibilityLabel="AI 推荐食谱" accessibilityHint="打开面板，用一句话描述需求" onPress={openPanel}
      style={({ pressed }) => [s.fab, pressed && (reduceMotion ? s.pressed : s.fabPressed)]}>
      {({ pressed }) => <AiOrb size={FAB} blink pressed={pressed} />}
    </Pressable>
    <RecipeAssistantSheet session={session} hasKey={hasKey} onOpenRecipe={onOpenRecipe} onOpenKey={onOpenKey} />
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  title: { ...rootTitleStyle, paddingHorizontal: SIDE },
  searchRow: { marginTop: 12, marginHorizontal: SIDE, flexDirection: 'row', alignItems: 'center' },
  search: { flex: 1, height: 46, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 12, borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.72)', borderWidth: 1.5, borderColor: 'transparent' },
  // 聚焦：实白底 + 品牌色细边 + 一圈很淡的同色光晕，替代系统的方框描边。
  searchOn: { backgroundColor: colors.surface, borderColor: 'rgba(65,127,232,0.55)', boxShadow: '0px 0px 0px 4px rgba(65,127,232,0.12)' },
  searchInput: { flex: 1, height: 44, paddingVertical: 0, paddingHorizontal: 0, color: colors.text, fontSize: 16, outlineWidth: 0 },
  clear: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.disabled, alignItems: 'center', justifyContent: 'center' },
  cancel: { width: CANCEL_WIDTH, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  cancelLabel: { color: colors.action, fontSize: 16, fontWeight: '600' },
  chips: { paddingHorizontal: SIDE, paddingTop: 14, paddingBottom: 12, gap: 8 },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.72)', alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.text },
  chipLabel: { color: colors.text, fontSize: 14, lineHeight: 20 },
  chipLabelOn: { color: colors.surface, fontWeight: '600' },
  list: { flex: 1 },
  listContent: { paddingHorizontal: SIDE, paddingTop: 4 },
  row: { gap: GAP, marginBottom: GAP },
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.cardEdge, backgroundColor: colors.surface, overflow: 'hidden', boxShadow: shadow },
  cardText: { paddingHorizontal: 14, paddingTop: 4, gap: 4 },
  cardName: { color: colors.text, fontSize: 16, lineHeight: NAME_LINE, fontWeight: '600' },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: META_LINE },
  cardCategory: { color: colors.muted, fontSize: 13, lineHeight: META_LINE },
  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.control },
  dotOn: { backgroundColor: colors.muted },
  pressed: { opacity: 0.7 },
  empty: { paddingTop: 72, alignItems: 'center', gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  emptyBody: { color: colors.muted, fontSize: 14, lineHeight: 22, textAlign: 'center' },
  fab: { position: 'absolute', right: FAB_MARGIN, bottom: FAB_MARGIN, width: FAB, height: FAB, borderRadius: FAB / 2 },
  fabPressed: { transform: [{ scale: 0.96 }] },
});
