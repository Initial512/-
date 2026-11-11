import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RECIPE_CATEGORIES, categoryLabel, filterRecipes, type Recipe, type RecipeCategory } from '../../domain/recipes/catalog.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { colors, radius, rootTitleStyle, shadow, shadowFloat } from '../../ui/oura/index.tsx';
import { BackgroundWash } from '../../ui/oura/Texture.tsx';
import { RecipeAssistantSheet } from './RecipeAssistantSheet.tsx';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';
import type { RecipeSession } from './useRecipeSession.ts';

const SIDE = 20, GAP = 12, FAB = 56, FAB_MARGIN = 16;
const NAME_LINE = 22, META_LINE = 18, CARD_TEXT_PAD = 22;

/** 食谱首页：名称搜索、类别筛选、封面卡片。浏览完全离线；右下角圆形按钮打开 AI 推荐面板。 */
export function RecipesScreen({ session, hasKey, onOpenRecipe, onOpenKey }: {
  session: RecipeSession; hasKey: boolean; onOpenRecipe: (id: string) => void; onOpenKey: () => void;
}) {
  const inset = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const { query, setQuery, category, setCategory, saveScroll, savedScroll, openPanel } = session;
  const list = useRef<ComponentRef<typeof FlatList<Recipe>> | null>(null);
  const recipes = useMemo(() => filterRecipes(query, category), [query, category]);

  const columns = width >= 840 ? 4 : width >= 560 ? 3 : 2;
  const cardWidth = Math.floor((width - SIDE * 2 - GAP * (columns - 1)) / columns);
  // 行高固定（文字各一行），才能在返回时准确恢复滚动位置。
  const rowHeight = cardWidth + CARD_TEXT_PAD + Math.ceil((NAME_LINE + META_LINE) * fontScale) + GAP;

  // 从详情返回时页面会重建：回到离开时的位置。
  useEffect(() => {
    const offset = savedScroll();
    if (offset > 0) list.current?.scrollToOffset({ offset, animated: false });
  }, [savedScroll]);
  const toTop = () => { saveScroll(0); list.current?.scrollToOffset({ offset: 0, animated: false }); };
  const select = (next: RecipeCategory | null) => { setCategory(next); toTop(); };
  const search = (text: string) => { setQuery(text); toTop(); };

  return <View style={[s.page, { paddingTop: inset.top + 24 }]}>
    <BackgroundWash />
    <Text accessibilityRole="header" style={s.title}>食谱</Text>
    <View style={s.search}>
      <TextInput value={query} onChangeText={search} placeholder="搜索菜名" placeholderTextColor={colors.muted} accessibilityLabel="搜索菜名"
        returnKeyType="search" autoCorrect={false} style={s.searchInput} />
      {query ? <Pressable accessibilityRole="button" accessibilityLabel="清除搜索" hitSlop={8} onPress={() => search('')} style={s.clear}><Icon name="close" size={18} color={colors.muted} /></Pressable> : null}
    </View>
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
      style={s.list} columnWrapperStyle={s.row}
      // 底部留出 AI 按钮的位置：滚到底时最后一行完全露在按钮上方。
      contentContainerStyle={[s.listContent, { paddingBottom: FAB + FAB_MARGIN * 2 }]}
      getItemLayout={(_, index) => ({ length: rowHeight, offset: rowHeight * index, index })}
      onScroll={event => saveScroll(event.nativeEvent.contentOffset.y)} scrollEventThrottle={64}
      ListEmptyComponent={<View style={s.empty}><Text style={s.emptyTitle}>没有找到相关食谱</Text><Text style={s.emptyBody}>换个菜名，或切换到其他类别看看。</Text></View>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}，${categoryLabel(item.category)}`} accessibilityHint="打开完整做法"
        onPress={() => onOpenRecipe(item.id)} style={({ pressed }) => [s.card, { width: cardWidth, height: rowHeight - GAP }, pressed && s.pressed]}>
        <Image source={RECIPE_COVERS[item.id]} resizeMethod="resize" style={{ width: cardWidth, height: cardWidth }} accessible={false} />
        <View style={s.cardText}>
          <Text numberOfLines={1} style={s.cardName}>{item.name}</Text>
          <Text numberOfLines={1} style={s.cardMeta}>{categoryLabel(item.category)}{item.difficulty ? ` · ${'★'.repeat(item.difficulty)}` : ''}</Text>
        </View>
      </Pressable>} />
    <Pressable accessibilityRole="button" accessibilityLabel="AI 推荐食谱" accessibilityHint="打开面板，用一句话描述需求" onPress={openPanel}
      style={({ pressed }) => [s.fab, pressed && s.pressed]}>
      <Icon name="sparkles" size={26} color={colors.surface} />
    </Pressable>
    <RecipeAssistantSheet session={session} hasKey={hasKey} onOpenRecipe={onOpenRecipe} onOpenKey={onOpenKey} />
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  title: { ...rootTitleStyle, paddingHorizontal: SIDE },
  search: { marginTop: 12, marginHorizontal: SIDE, flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.control, backgroundColor: colors.surface },
  searchInput: { flex: 1, minHeight: 48, paddingHorizontal: 14, paddingVertical: 10, color: colors.text, fontSize: 16 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chips: { paddingHorizontal: SIDE, paddingVertical: 12, gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.control, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.text, borderColor: colors.text },
  chipLabel: { color: colors.text, fontSize: 14, lineHeight: 20 },
  chipLabelOn: { color: colors.surface, fontWeight: '600' },
  list: { flex: 1 },
  listContent: { paddingHorizontal: SIDE, paddingTop: 4 },
  row: { gap: GAP, marginBottom: GAP },
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.cardEdge, backgroundColor: colors.surface, overflow: 'hidden', boxShadow: shadow },
  cardText: { paddingHorizontal: 12, paddingTop: 10 },
  cardName: { color: colors.text, fontSize: 16, lineHeight: NAME_LINE, fontWeight: '600' },
  cardMeta: { color: colors.muted, fontSize: 13, lineHeight: META_LINE },
  pressed: { opacity: 0.7 },
  empty: { paddingTop: 72, alignItems: 'center', gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  emptyBody: { color: colors.muted, fontSize: 14, lineHeight: 22, textAlign: 'center' },
  fab: { position: 'absolute', right: FAB_MARGIN, bottom: FAB_MARGIN, width: FAB, height: FAB, borderRadius: FAB / 2, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center', boxShadow: shadowFloat },
});
