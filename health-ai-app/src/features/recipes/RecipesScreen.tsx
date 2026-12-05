import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Easing, FlatList, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RECIPE_CATEGORIES, categoryLabel, filterRecipes, normalizeRecipeCategory, type Recipe, type RecipeCategory } from '../../domain/recipes/catalog.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { FadeIn, colors, mistBlueTheme, motion, quietCardShadow, radius, rootTitleStyle } from '../../ui/qingshi/index.tsx';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { ASSISTANT_BAR, ASSISTANT_MARGIN, RecipeAssistantDock } from './RecipeAssistantDock.tsx';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';
import type { DishOrigin } from './RecipeDetailScreen.tsx';
import type { RecipeChipBox, RecipeSession } from './useRecipeSession.ts';
import type { CatalogRow, RemoteRecipeCatalog } from '../../application/deps.ts';
import { useRecipeResource } from './useRecipeResource.ts';
import { PillButton } from '../../ui/moonlight/Page.tsx';

const SIDE = 20, GAP = 12;
const NAME_LINE = 22, META_LINE = 18, CARD_TEXT_PAD = 18;
const EMPTY_RECIPES: readonly (Recipe | CatalogRow)[] = [];
const recipeKeyExtractor = (recipe: Recipe | CatalogRow) => recipe.id;
/** 保持菜品展示大小，只收紧图片区留白。 */
const DISH_SCALE = 0.86;
const CANCEL_WIDTH = 56;
const CHIPS_HEIGHT = 54;
const CHIPS_SCROLL_THRESHOLD = 8;
const SEARCH_BORDER_WIDTH = 1.5;
const SEARCH_GLOW_SPREAD = 4;
const SEARCH_GLOW_COLOR = 'rgba(65,127,232,0.12)';

/** 搜索胶囊：聚焦时显示细边框和淡蓝光晕，右侧滑出「取消」。 */
function SearchField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const { reduceMotion } = useMoonlight();
  const legacyAndroid = Platform.OS === 'android' && Platform.Version < 28;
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
    <View style={[s.search, focused && s.searchOn, focused && !legacyAndroid && s.searchGlow]}>
      {focused && legacyAndroid ? <View pointerEvents="none" style={s.searchGlowFallback} /> : null}
      <Icon name="search" size={18} color={focused ? colors.text : colors.muted} />
      <TextInput ref={input} value={value} onChangeText={onChange} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        placeholder="今天想吃什么？" placeholderTextColor={colors.muted} accessibilityLabel="搜索菜名"
        returnKeyType="search" autoCorrect={false} underlineColorAndroid="transparent" selectionColor={colors.blue}
        style={[s.searchInput, Platform.OS === 'android' && s.searchInputAndroid]} />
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

const CATEGORY_CHIPS: readonly { id: string; key: RecipeCategory | null; label: string }[] =
  [{ id: 'all', key: null, label: '全部' }, ...RECIPE_CATEGORIES.map(item => ({ id: item.key, key: item.key, label: item.label }))];
type Box = RecipeChipBox;
type MeasuredChip = { id: string; key: RecipeCategory | null; label: string; box: Box };

/**
 * 选中胶囊：首帧直接以目标位置初始化 Animated.Value（不从 0 跳起、不闪空白），
 * 仅在 category 变化（用户主动切换分类）时播放弹簧滑动，布局复测或切回页面时不重播动画。
 */
const CategoryPill = memo(function CategoryPill({ category, active, measured, span }: {
  category: RecipeCategory | null; active: Box; measured: readonly MeasuredChip[]; span: number;
}) {
  const { reduceMotion } = useMoonlight();
  const toLeft = active.x;
  const toRight = active.x + active.width;
  const [left] = useState(() => new Animated.Value(toLeft));
  const [right] = useState(() => new Animated.Value(toRight));
  const prevCategory = useRef(category);
  const lastBox = useRef({ left: toLeft, right: toRight });

  useEffect(() => {
    const categoryChanged = prevCategory.current !== category;
    prevCategory.current = category;
    const boxChanged = lastBox.current.left !== toLeft || lastBox.current.right !== toRight;
    lastBox.current = { left: toLeft, right: toRight };
    if (!categoryChanged) {
      if (!boxChanged) return;
      left.stopAnimation();
      right.stopAnimation();
      left.setValue(toLeft);
      right.setValue(toRight);
      return;
    }
    if (reduceMotion) {
      left.stopAnimation();
      right.stopAnimation();
      left.setValue(toLeft);
      right.setValue(toRight);
      return;
    }
    const spring = Animated.parallel([
      Animated.spring(left, { toValue: toLeft, speed: 20, bounciness: 5, useNativeDriver: process.env.EXPO_OS !== 'web' }),
      Animated.spring(right, { toValue: toRight, speed: 20, bounciness: 5, useNativeDriver: process.env.EXPO_OS !== 'web' }),
    ]);
    spring.start();
    return () => spring.stop();
  }, [category, toLeft, toRight, reduceMotion, left, right]);

  const outerX = useMemo(() => Animated.subtract(right, span), [right, span]);
  const innerX = useMemo(() => Animated.add(Animated.subtract(left, right), span), [left, right, span]);
  const labelX = useMemo(() => Animated.multiply(left, -1), [left]);

  return <Animated.View testID="category-pill" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[s.pillClip, { top: active.y, width: span, height: active.height, transform: [{ translateX: outerX }] }]}>
    <Animated.View style={[s.pillClip, s.pillInk, { width: span, height: active.height, transform: [{ translateX: innerX }] }]}>
      <Animated.View style={{ transform: [{ translateX: labelX }] }}>
        {measured.map(item => <View key={item.id} style={[s.pillLabel, { left: item.box.x, width: item.box.width, height: active.height }]}>
          <Text numberOfLines={1} style={[s.chipLabel, s.chipLabelOn]}>{item.label}</Text>
        </View>)}
      </Animated.View>
    </Animated.View>
  </Animated.View>;
});

/**
 * 类别筛选：墨色胶囊从旧类别滑到新类别，宽度跟着变，经过的文字随之反白。
 * 胶囊由两层裁剪叠出来（外层定右边、内层定左边），只动 translateX，全程走原生驱动，列表重排时也不掉帧。
 */
const CategoryChips = memo(function CategoryChips({ category, initialBoxes, initialScrollX, onSelect, onScrollX, onBoxesReady }: {
  category: RecipeCategory | null;
  initialBoxes?: Record<string, Box>;
  initialScrollX: number;
  onSelect: (next: RecipeCategory | null) => void;
  onScrollX: (x: number) => void;
  onBoxesReady: (boxes: Record<string, Box>) => void;
}) {
  const [boxes, setBoxes] = useState<Record<string, Box>>(() => (initialBoxes ? { ...initialBoxes } : {}));
  const [initialContentOffset] = useState(() => (initialScrollX > 0 ? { x: initialScrollX, y: 0 } : undefined));
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const restoredScroll = useRef(initialScrollX <= 0);
  const activeCategory = normalizeRecipeCategory(category);
  const active = boxes[CATEGORY_CHIPS.find(item => item.key === activeCategory)?.id ?? 'all'];
  const measured = useMemo<MeasuredChip[]>(() => CATEGORY_CHIPS.flatMap(item => { const box = boxes[item.id]; return box ? [{ ...item, box }] : []; }), [boxes]);
  const ready = measured.length === CATEGORY_CHIPS.length;
  const span = useMemo(() => (ready ? Math.max(...measured.map(item => item.box.width)) : 0), [ready, measured]);

  useEffect(() => {
    if (ready) onBoxesReady(boxes);
  }, [ready, boxes, onBoxesReady]);

  // 切回页面时在首帧绘制前恢复横向滚动位置（Web/原生兜底，iOS/Android 同时由 contentOffset 首帧定位）。
  useLayoutEffect(() => {
    if (initialScrollX > 0) {
      scrollRef.current?.scrollTo({ x: initialScrollX, y: 0, animated: false });
    }
  }, [initialScrollX]);

  const handleContentSizeChange = useCallback((contentWidth: number) => {
    if (!restoredScroll.current && initialScrollX > 0 && contentWidth > 0) {
      restoredScroll.current = true;
      scrollRef.current?.scrollTo({ x: initialScrollX, y: 0, animated: false });
    }
  }, [initialScrollX]);

  return <ScrollView ref={scrollRef} testID="recipe-category-scroll" horizontal showsHorizontalScrollIndicator={false}
    keyboardShouldPersistTaps="handled" contentContainerStyle={s.chips}
    contentOffset={initialContentOffset}
    onContentSizeChange={handleContentSizeChange}
    onScrollBeginDrag={() => { restoredScroll.current = true; }}
    onScroll={event => {
      const x = event.nativeEvent.contentOffset.x;
      if (!restoredScroll.current && initialScrollX > 0 && x === 0) return;
      restoredScroll.current = true;
      onScrollX(x);
    }}
    scrollEventThrottle={16}>
    {CATEGORY_CHIPS.map(item => {
      const selected = item.key === activeCategory;
      return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`类别：${item.label}`} accessibilityState={{ selected }}
        onLayout={e => {
          const { x, y, width, height } = e.nativeEvent.layout;
          setBoxes(prev => {
            const cur = prev[item.id];
            if (cur && cur.x === x && cur.y === y && cur.width === width && cur.height === height) return prev;
            return { ...prev, [item.id]: { x, y, width, height } };
          });
        }}
        // 量到位置之前先用静态的选中样式，避免首帧没有选中态。
        onPress={() => onSelect(item.key)} style={[s.chip, !ready && selected && s.chipOn]}>
        <Text style={[s.chipLabel, !ready && selected && s.chipLabelOn]}>{item.label}</Text>
      </Pressable>;
    })}
    {ready && active ? <CategoryPill category={activeCategory} active={active} measured={measured} span={span} /> : null}
  </ScrollView>;
});

/** 分类在搜索下方裁剪，列表的大小和偏移基准保持固定。 */
function FoldingChips({ collapse, height, hidden, wash, onHeight, children }: {
  collapse: Animated.Value; height: number; hidden: boolean; wash: { top: number; height: number };
  onHeight: (height: number) => void; children: ReactNode;
}) {
  const distance = useMemo(() => Animated.multiply(collapse, height), [collapse, height]);
  const translateY = useMemo(() => Animated.multiply(distance, -1), [distance]);
  return <View style={s.fold} pointerEvents="box-none">
    <Animated.View testID="recipe-categories" pointerEvents={hidden ? 'none' : 'auto'} accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      onLayout={e => { const height = e.nativeEvent.layout.height; if (height > 0) onHeight(height); }}
      style={{ overflow: 'hidden', transform: [{ translateY }] }}>
      {/* 保持这一段背景与整页渐变对齐。 */}
      {wash.height > 0 ? <Animated.View pointerEvents="none"
        style={[s.washSlot, { top: -wash.top, height: wash.height, transform: [{ translateY: distance }] }]}>
        <BackgroundWash />
      </Animated.View> : null}
      {children}
    </Animated.View>
  </View>;
}

const RecipeCard = memo(function RecipeCard({ item, cardWidth, dish, imageHeight, rowHeight, catalog, hidden, onOpenRecipe }: {
  item: Recipe | CatalogRow; cardWidth: number; dish: number; imageHeight: number; rowHeight: number; catalog?: RemoteRecipeCatalog;
  hidden: boolean; onOpenRecipe: (id: string, rect?: DishOrigin) => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}，${categoryLabel(item.category)}`} accessibilityHint="打开完整做法"
    onPress={event => {
      // 从实际卡片位置推算居中封面的位置，保持进入详情的动画对齐。
      const box = (event?.currentTarget as { getBoundingClientRect?: () => { x: number; y: number; width: number } } | undefined)?.getBoundingClientRect?.();
      onOpenRecipe(item.id, box?.width ? { x: box.x + (box.width - dish) / 2, y: box.y + 1 + (imageHeight - dish) / 2, size: dish } : undefined);
    }} style={({ pressed }) => [s.card, { width: cardWidth, height: rowHeight - GAP }, pressed && s.pressed]}>
    <View style={[s.cardImage, { height: imageHeight }]}>
      <Image source={catalog && 'cover_revision' in item ? { uri: catalog.cover(item) } : RECIPE_COVERS[item.id]} resizeMethod="resize" style={{ width: dish, height: dish, opacity: hidden ? 0 : 1 }} accessible={false} />
    </View>
    <View style={s.cardText}>
      <Text numberOfLines={1} style={s.cardName}>{item.name}</Text>
      <View style={s.cardMeta}>
        <Text numberOfLines={1} style={s.cardCategory}>{categoryLabel(item.category)}</Text>
        {item.difficulty ? <View style={s.dots}>{[1, 2, 3, 4, 5].map(i => <View key={i} style={[s.dot, i <= item.difficulty! && s.dotOn]} />)}</View> : null}
      </View>
    </View>
  </Pressable>;
});

/** 收起的 AI 入口重新挂载时淡入，展开的对话随列表直接显示。 */
function AssistantSlot({ animate, top, children }: { animate: boolean; top: number; children: ReactNode }) {
  const { reduceMotion } = useMoonlight();
  const shouldAnimate = animate && !reduceMotion;
  const [opacity] = useState(() => new Animated.Value(shouldAnimate ? 0 : 1));
  useEffect(() => {
    if (!shouldAnimate) { opacity.setValue(1); return; }
    const anim = Animated.timing(opacity, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: process.env.EXPO_OS !== 'web' });
    anim.start();
    return () => anim.stop();
  }, [opacity, shouldAnimate]);
  return <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, s.assistantSlot, { top, opacity }]}>{children}</Animated.View>;
}

/** 食谱首页：名称搜索、类别筛选、封面卡片。浏览完全离线；底部居中的 AI 光球展开成输入框。 */
export function RecipesScreen({ session, hasKey, managed, onOpenRecipe, onOpenKey, catalog, online = null, hiddenRecipeId = null, showAssistant = true }: {
  session: RecipeSession; hasKey: boolean; managed?: boolean; onOpenKey: () => void;
  catalog?: RemoteRecipeCatalog; online?: boolean | null;
  showAssistant?: boolean;
  /** rect：被点卡片上菜品图在窗口里的位置，给详情页做飞入的起点；量不到就不传。 */
  onOpenRecipe: (id: string, rect?: DishOrigin) => void;
  /** 这道菜的图正在详情页里，卡片上先不画。 */
  hiddenRecipeId?: string | null;
}) {
  const inset = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const { reduceMotion } = useMoonlight();
  const [assistantReturned, setAssistantReturned] = useState(!showAssistant);
  if (!showAssistant && !assistantReturned) setAssistantReturned(true);
  const { saveFilters, savedFilters, saveScroll, savedScroll, saveChipScroll, savedChipScroll, saveChipLayout, savedChipLayout } = session;
  const [query, setQuery] = useState(() => savedFilters().query);
  const [category, setCategory] = useState<RecipeCategory | null>(() => normalizeRecipeCategory(savedFilters().category));
  const [initialScroll] = useState(() => savedScroll());
  const [initialChipScroll] = useState(() => savedChipScroll());
  const [cachedLayout] = useState(() => {
    const layout = savedChipLayout();
    return layout && layout.fontScale === fontScale ? layout : null;
  });
  const [chipsHeight, setChipsHeight] = useState(CHIPS_HEIGHT);
  const [chipsHidden, setChipsHidden] = useState(false);
  const [chipsCollapse] = useState(() => new Animated.Value(0));
  const collapseFraction = useRef(0);
  const [wash, setWash] = useState({ top: 0, height: 0 });
  const list = useRef<ComponentRef<typeof FlatList<Recipe | CatalogRow>> | null>(null);
  const load = useCallback((force: boolean, signal: AbortSignal) => catalog!.list(query, category, force, signal), [catalog, query, category]);
  const resource = useRecipeResource(catalog ? load : null, online, query ? 250 : 0);
  const localRecipes = useMemo(() => (catalog ? [] : filterRecipes(query, category)), [catalog, query, category]);
  const recipes = catalog ? resource.value?.recipes ?? EMPTY_RECIPES : localRecipes;

  const columns = width >= 840 ? 4 : width >= 560 ? 3 : 2;
  const cardWidth = Math.floor((width - SIDE * 2 - GAP * (columns - 1)) / columns);
  const dish = Math.round(cardWidth * DISH_SCALE);
  const imageHeight = dish + 8;
  // 行高固定（文字各一行），才能在返回时准确恢复滚动位置。
  const rowHeight = imageHeight + CARD_TEXT_PAD + Math.ceil((NAME_LINE + META_LINE) * fontScale) + GAP;

  // 避免切回时列表第一次报告的零偏移覆盖待恢复的位置。
  const restoringScroll = useRef(initialScroll > 0);
  useEffect(() => {
    if (initialScroll > 0) list.current?.scrollToOffset({ offset: initialScroll, animated: false });
  }, [initialScroll]);
  const handleBoxesReady = useCallback((boxes: Record<string, Box>) => {
    saveChipLayout({ fontScale, boxes });
  }, [fontScale, saveChipLayout]);
  const setChipsCollapse = useCallback((next: number) => {
    const previous = collapseFraction.current;
    if (next === previous) return;
    collapseFraction.current = next;
    chipsCollapse.setValue(next);
    if ((previous === 1) !== (next === 1)) setChipsHidden(next === 1);
  }, [chipsCollapse]);
  useEffect(() => {
    if (reduceMotion) setChipsCollapse(Math.round(collapseFraction.current));
  }, [reduceMotion, setChipsCollapse]);
  const lastY = useRef(initialScroll);
  const onListScroll = useCallback((y: number, contentHeight: number, viewportHeight: number) => {
    // 回弹不算反向滚动，避免滚到底时分类栏意外出现。
    const offset = Math.max(0, Math.min(y, contentHeight - viewportHeight));
    if (restoringScroll.current) {
      if (offset === 0) return;
      restoringScroll.current = false;
      if (Math.abs(offset - initialScroll) <= 24) {
        lastY.current = offset;
        saveScroll(offset);
        return;
      }
    }
    saveScroll(offset);
    if (offset === 0) {
      lastY.current = 0;
      setChipsCollapse(0);
      return;
    }
    const delta = offset - lastY.current;
    const progress = collapseFraction.current;
    // 完全展开或收起时，累积微小反向位移，避免回弹和轻微抖动触发收展。
    if ((reduceMotion || progress === 0 || progress === 1) && Math.abs(delta) <= CHIPS_SCROLL_THRESHOLD) {
      if (progress === 0 ? delta < 0 : delta > 0) lastY.current = offset;
      return;
    }
    lastY.current = offset;
    const next = Math.max(0, Math.min(chipsHeight, progress * chipsHeight + delta)) / chipsHeight;
    setChipsCollapse(reduceMotion ? (delta > 0 ? 1 : 0) : next);
  }, [initialScroll, saveScroll, chipsHeight, reduceMotion, setChipsCollapse]);
  const toTop = useCallback(() => {
    restoringScroll.current = false;
    lastY.current = 0;
    saveScroll(0);
    setChipsCollapse(0);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [saveScroll, setChipsCollapse]);
  const select = useCallback((next: RecipeCategory | null) => {
    const valid = normalizeRecipeCategory(next);
    setCategory(valid);
    saveFilters(query, valid);
    toTop();
  }, [query, saveFilters, toTop]);
  const search = useCallback((text: string) => {
    setQuery(text);
    saveFilters(text, category);
    toTop();
  }, [category, saveFilters, toTop]);

  const handleScrollBeginDrag = useCallback(() => { restoringScroll.current = false; }, []);
  const handleListScroll = useCallback((event: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    onListScroll(contentOffset.y, contentSize.height, layoutMeasurement.height);
  }, [onListScroll]);
  const listContentStyle = useMemo(() => [s.listContent, { paddingTop: chipsHeight }], [chipsHeight]);
  const getRecipeItemLayout = useCallback((_: unknown, index: number) => ({
    length: rowHeight, offset: chipsHeight + rowHeight * index, index,
  }), [chipsHeight, rowHeight]);
  const retryRef = useRef(resource.retry);
  useLayoutEffect(() => { retryRef.current = resource.retry; });
  const handleRetry = useCallback(() => retryRef.current(), []);
  const listEmpty = useMemo(() => (
    <View style={s.empty}><Text style={s.emptyTitle} accessibilityLiveRegion="polite">
      {resource.loading ? '正在读取食谱…' : resource.error ? '暂时无法读取食谱' : '没有找到相关食谱'}
    </Text>{resource.error ? <><Text style={s.emptyBody}>请检查网络后重试。</Text><PillButton label="重试" onPress={handleRetry} /></>
      : resource.loading ? null : <Text style={s.emptyBody}>换个菜名，或切换到其他类别看看。</Text>}</View>
  ), [resource.loading, resource.error, handleRetry]);
  const renderRecipeCard = useCallback(({ item }: { item: Recipe | CatalogRow }) => (
    <RecipeCard item={item} cardWidth={cardWidth} dish={dish} imageHeight={imageHeight} rowHeight={rowHeight}
      catalog={catalog} hidden={item.id === hiddenRecipeId} onOpenRecipe={onOpenRecipe} />
  ), [cardWidth, dish, imageHeight, rowHeight, catalog, hiddenRecipeId, onOpenRecipe]);

  return <View style={s.page} onLayout={e => {
    const { height } = e.nativeEvent.layout;
    setWash(prev => prev.height === height ? prev : { ...prev, height });
  }}>
    <BackgroundWash />
    <View style={[s.fixedHeader, { paddingTop: inset.top + 8 }]} onLayout={e => {
      const top = e.nativeEvent.layout.height;
      setWash(prev => prev.top === top ? prev : { ...prev, top });
    }}>
      {/* 页名和搜索框同一行。 */}
      <View style={s.top}>
        <Text accessibilityRole="header" style={s.title}>食谱</Text>
        <SearchField value={query} onChange={search} />
      </View>
    </View>
    {/* 只避让键盘与内容区重叠的部分，搜索和分类留在顶部。 */}
    <KeyboardAvoidingView behavior="padding" style={s.list}>
      <View testID="recipe-content" style={s.list}>
        {/* 只有卡片区播放入场动画。 */}
        <FadeIn style={s.list}><FlatList ref={list} testID="recipe-list" key={columns} data={recipes} numColumns={columns} keyExtractor={recipeKeyExtractor} keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} style={s.list} columnWrapperStyle={s.row}
          // 底部留出 AI 按钮的位置：滚到底时最后一行完全露在按钮上方。
          contentContainerStyle={listContentStyle}
          getItemLayout={getRecipeItemLayout}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScroll={handleListScroll} scrollEventThrottle={16}
          ListEmptyComponent={listEmpty}
          // 只保留视口上下各两屏的卡片：321 道菜，默认 21 屏会把大部分封面都留在内存里。
          windowSize={5} extraData={hiddenRecipeId}
          renderItem={renderRecipeCard} /></FadeIn>
        {/* 分类栏收起时也保留这条裁剪边界，方向变化时不会盖住对话。 */}
        {showAssistant ? <AssistantSlot animate={assistantReturned && !session.panelOpen} top={chipsHeight}>
          <RecipeAssistantDock session={session} hasKey={hasKey} managed={managed} catalog={catalog} onOpenRecipe={onOpenRecipe} onOpenKey={onOpenKey} />
        </AssistantSlot> : null}
      </View>
      <FoldingChips collapse={chipsCollapse} height={chipsHeight} hidden={chipsHidden} wash={wash} onHeight={setChipsHeight}>
        <CategoryChips category={category} initialBoxes={cachedLayout?.boxes} initialScrollX={initialChipScroll}
          onSelect={select} onScrollX={saveChipScroll} onBoxesReady={handleBoxesReady} />
      </FoldingChips>
    </KeyboardAvoidingView>
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background, zIndex: 0 },
  // 分类栏收展时会向上移动，搜索光晕需绘制在它的背景之上。
  fixedHeader: { flexShrink: 0, zIndex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, paddingHorizontal: SIDE, paddingBottom: 6 },
  title: rootTitleStyle,
  searchRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  search: { flex: 1, height: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 12, borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.72)', borderWidth: SEARCH_BORDER_WIDTH, borderColor: 'transparent' },
  searchOn: { backgroundColor: colors.surface, borderColor: 'rgba(65,127,232,0.55)' },
  searchGlow: { boxShadow: `0px 0px 0px ${SEARCH_GLOW_SPREAD}px ${SEARCH_GLOW_COLOR}` },
  // Android 9 以下不绘制外阴影。绝对定位从搜索框边框内侧计算，需额外抵消边框宽度。
  searchGlowFallback: { position: 'absolute', inset: -(SEARCH_GLOW_SPREAD + SEARCH_BORDER_WIDTH), borderRadius: radius.pill,
    borderWidth: SEARCH_GLOW_SPREAD, borderColor: SEARCH_GLOW_COLOR },
  searchInput: { flex: 1, height: 38, paddingVertical: 0, paddingHorizontal: 0, color: colors.text, fontSize: 16, outlineStyle: 'solid', outlineWidth: 0 },
  searchInputAndroid: { paddingTop: 5 },
  clear: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.disabled, alignItems: 'center', justifyContent: 'center' },
  cancel: { width: CANCEL_WIDTH, height: 40, alignItems: 'flex-end', justifyContent: 'center' },
  cancelLabel: { color: mistBlueTheme.primary, fontSize: 16, fontWeight: '600' },
  chips: { paddingHorizontal: SIDE, paddingTop: 6, paddingBottom: 12, gap: 8 },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.72)', alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.text },
  chipLabel: { color: colors.text, fontSize: 14, lineHeight: 20 },
  chipLabelOn: { color: colors.surface, fontWeight: '600' },
  pillClip: { position: 'absolute', left: 0, top: 0, borderRadius: radius.pill, overflow: 'hidden' },
  pillInk: { backgroundColor: colors.text },
  pillLabel: { position: 'absolute', top: 0, alignItems: 'center', justifyContent: 'center' },
  list: { flex: 1, minHeight: 0 },
  listContent: { paddingHorizontal: SIDE, paddingBottom: ASSISTANT_BAR + ASSISTANT_MARGIN * 2 },
  fold: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden', zIndex: 1 },
  washSlot: { position: 'absolute', left: 0, right: 0 },
  assistantSlot: { overflow: 'hidden' },
  row: { gap: GAP, marginBottom: GAP },
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.cardEdge, backgroundColor: colors.surface, overflow: 'hidden', boxShadow: quietCardShadow },
  cardImage: { alignItems: 'center', justifyContent: 'center' },
  cardText: { paddingHorizontal: 14, paddingTop: 4, gap: 3 },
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
});
