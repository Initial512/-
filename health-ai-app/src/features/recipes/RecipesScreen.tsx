import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Animated, Easing, FlatList, Image, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RECIPE_CATEGORIES, categoryLabel, filterRecipes, type Recipe, type RecipeCategory } from '../../domain/recipes/catalog.ts';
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
/** 保持菜品展示大小，只收紧图片区留白。 */
const DISH_SCALE = 0.86;
const CANCEL_WIDTH = 56;

/** 搜索胶囊：聚焦时显示细边框，右侧滑出「取消」。 */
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
        placeholder="今天想吃什么？" placeholderTextColor={colors.muted} accessibilityLabel="搜索菜名"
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
  const active = boxes[CATEGORY_CHIPS.find(item => item.key === category)!.id];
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
      const selected = item.key === category;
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
    {ready && active ? <CategoryPill category={category} active={active} measured={measured} span={span} /> : null}
  </ScrollView>;
});

/** 类别栏的高度：上 6 + 胶囊 36 + 下 12；实际高度量到后以量到的为准（大字号）。 */
const CHIPS_HEIGHT = 54;
type FoldingChipsHandle = { setHidden: (hidden: boolean) => void };

/**
 * 盖在列表顶上的类别栏。收起/展开只动透明度和 8dp 的位移（原生驱动），列表的位置和高度都不变，所以滚动时不会跳。
 * 底下垫一段和页面同位置的底纹，展开时盖住滚到它下面的卡片。收起后不接收触摸，也对读屏隐藏。
 */
function FoldingChips({ ref, wash, onHeight, children }: {
  ref: Ref<FoldingChipsHandle>; wash: { top: number; height: number }; onHeight: (height: number) => void; children: ReactNode;
}) {
  const { reduceMotion } = useMoonlight();
  const [hidden, setHidden] = useState(false);
  const [show] = useState(() => new Animated.Value(1));
  const mounted = useRef(false);
  useImperativeHandle(ref, () => ({ setHidden }), []);
  useEffect(() => {
    // 首次进入直接完整显示，不播放多余入场动画。
    if (!mounted.current) { mounted.current = true; return; }
    const toValue = hidden ? 0 : 1;
    if (reduceMotion) { show.setValue(toValue); return; }
    const animation = Animated.timing(show, { toValue, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: process.env.EXPO_OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [hidden, reduceMotion, show]);
  const translateY = useMemo(() => show.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }), [show]);
  return <Animated.View testID="recipe-categories" pointerEvents={hidden ? 'none' : 'auto'} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
    onLayout={e => { const height = e.nativeEvent.layout.height; if (height > 0) onHeight(height); }}
    style={[s.fold, { opacity: show, transform: [{ translateY }] }]}>
    <View pointerEvents="none" style={[s.washSlot, wash.height ? { top: -wash.top, height: wash.height } : null]}>
      {wash.height ? <BackgroundWash /> : null}
    </View>
    {children}
  </Animated.View>;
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

/** 从详情返回时 AI 入口重新挂载：柔和淡入，避免退出动画尾帧突然闪现；首次进入列表直接显示。 */
function AssistantSlot({ animate, children }: { animate: boolean; children: ReactNode }) {
  const { reduceMotion } = useMoonlight();
  const shouldAnimate = animate && !reduceMotion;
  const [opacity] = useState(() => new Animated.Value(shouldAnimate ? 0 : 1));
  useEffect(() => {
    if (!shouldAnimate) return;
    const anim = Animated.timing(opacity, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: process.env.EXPO_OS !== 'web' });
    anim.start();
    return () => anim.stop();
  }, [opacity, shouldAnimate]);
  return <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { opacity }]}>{children}</Animated.View>;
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
  const [assistantReturned, setAssistantReturned] = useState(!showAssistant);
  if (!showAssistant && !assistantReturned) setAssistantReturned(true);
  const { saveFilters, savedFilters, saveScroll, savedScroll, saveChipScroll, savedChipScroll, saveChipLayout, savedChipLayout } = session;
  const [query, setQuery] = useState(() => savedFilters().query);
  const [category, setCategory] = useState<RecipeCategory | null>(() => savedFilters().category);
  const [initialScroll] = useState(() => savedScroll());
  const [initialChipScroll] = useState(() => savedChipScroll());
  const [cachedLayout] = useState(() => {
    const layout = savedChipLayout();
    return layout && layout.fontScale === fontScale ? layout : null;
  });
  const list = useRef<ComponentRef<typeof FlatList<Recipe | CatalogRow>> | null>(null);
  const load = useCallback((force: boolean, signal: AbortSignal) => catalog!.list(query, category, force, signal), [catalog, query, category]);
  const resource = useRecipeResource(catalog ? load : null, online, query ? 250 : 0);
  const localRecipes = useMemo(() => (catalog ? [] : filterRecipes(query, category)), [catalog, query, category]);
  const recipes = catalog ? resource.value?.recipes ?? [] : localRecipes;

  const columns = width >= 840 ? 4 : width >= 560 ? 3 : 2;
  const cardWidth = Math.floor((width - SIDE * 2 - GAP * (columns - 1)) / columns);
  const dish = Math.round(cardWidth * DISH_SCALE);
  const imageHeight = dish + 8;
  // 行高固定（文字各一行），才能在返回时准确恢复滚动位置。
  const rowHeight = imageHeight + CARD_TEXT_PAD + Math.ceil((NAME_LINE + META_LINE) * fontScale) + GAP;

  // 切回食谱页时回到离开时的列表位置；恢复期间不收起分类栏。
  const restoringScroll = useRef(initialScroll > 0);
  useEffect(() => {
    if (initialScroll > 0) list.current?.scrollToOffset({ offset: initialScroll, animated: false });
  }, [initialScroll]);
  // 手指上滑（列表往下看）收起类别栏，下滑或回到顶部再展开。类别栏是盖在列表顶上的浮层，收放不改任何布局，也不重渲染这一页。
  const chips = useRef<FoldingChipsHandle | null>(null);
  const [chipsHeight, setChipsHeight] = useState(() => cachedLayout?.height ?? CHIPS_HEIGHT);
  const [wash, setWash] = useState(() => cachedLayout?.wash ?? { top: 0, height: 0 });
  const layoutMeta = useRef({ fontScale, height: chipsHeight, wash });
  const chipBoxes = useRef<Record<string, Box> | null>(cachedLayout?.boxes ?? null);
  useEffect(() => {
    layoutMeta.current = { fontScale, height: chipsHeight, wash };
    if (chipBoxes.current) saveChipLayout({ ...layoutMeta.current, boxes: chipBoxes.current });
  }, [fontScale, chipsHeight, wash, saveChipLayout]);
  const handleBoxesReady = useCallback((boxes: Record<string, Box>) => {
    chipBoxes.current = boxes;
    saveChipLayout({ ...layoutMeta.current, boxes });
  }, [saveChipLayout]);
  const handleChipsHeight = useCallback((height: number) => {
    setChipsHeight(prev => (prev === height ? prev : height));
  }, []);
  const lastY = useRef(initialScroll);
  const onListScroll = (y: number) => {
    if (restoringScroll.current) {
      if (y <= 0) return;
      restoringScroll.current = false;
      if (Math.abs(y - initialScroll) <= 24) {
        lastY.current = y;
        saveScroll(y);
        return;
      }
    }
    saveScroll(y);
    const delta = y - lastY.current;
    // 小于 8 的抖动不算换方向。
    if (y <= 0) chips.current?.setHidden(false);
    else if (delta > 8) chips.current?.setHidden(true);
    else if (delta < -8) chips.current?.setHidden(false);
    if (y <= 0 || Math.abs(delta) > 8) lastY.current = Math.max(0, y);
  };
  const toTop = useCallback(() => {
    restoringScroll.current = false;
    lastY.current = 0;
    saveScroll(0);
    chips.current?.setHidden(false);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [saveScroll]);
  const select = useCallback((next: RecipeCategory | null) => {
    setCategory(next);
    saveFilters(query, next);
    toTop();
  }, [query, saveFilters, toTop]);
  const search = useCallback((text: string) => {
    setQuery(text);
    saveFilters(text, category);
    toTop();
  }, [category, saveFilters, toTop]);

  // 键盘弹出时用 padding 避让，内层 flex 容器与底部的 AI 面板一起平滑上移，避免 Android behavior="height" 抖动。
  return <KeyboardAvoidingView behavior="padding" style={s.page}
    onLayout={e => { const height = e.nativeEvent.layout.height; if (height > 0) setWash(prev => prev.height === height ? prev : { ...prev, height }); }}>
    <BackgroundWash />
    <View style={[s.content, { paddingTop: inset.top + 8 }]}>
      {/* 页名和搜索框同一行。 */}
      <View style={s.top}>
        <Text accessibilityRole="header" style={s.title}>食谱</Text>
        <SearchField value={query} onChange={search} />
      </View>
      {/* 和首页、「我的」同一个入场：卡片区淡入并上浮 8dp，标题和筛选不动。 */}
      <View style={s.list} onLayout={e => { const top = e.nativeEvent.layout.y; setWash(prev => prev.top === top ? prev : { ...prev, top }); }}>
      <FadeIn style={s.list}><FlatList ref={list} testID="recipe-list" key={columns} data={recipes} numColumns={columns} keyExtractor={recipe => recipe.id} keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} style={s.list} columnWrapperStyle={s.row}
        // 底部留出 AI 按钮的位置：滚到底时最后一行完全露在按钮上方。
        contentContainerStyle={[s.listContent, { paddingTop: chipsHeight, paddingBottom: ASSISTANT_BAR + ASSISTANT_MARGIN * 2 }]}
        getItemLayout={(_, index) => ({ length: rowHeight, offset: chipsHeight + rowHeight * index, index })}
        onScrollBeginDrag={() => { restoringScroll.current = false; }}
        onScroll={event => onListScroll(event.nativeEvent.contentOffset.y)} scrollEventThrottle={64}
        ListEmptyComponent={<View style={s.empty}><Text style={s.emptyTitle} accessibilityLiveRegion="polite">
          {resource.loading ? '正在读取食谱…' : resource.error ? '暂时无法读取食谱' : '没有找到相关食谱'}
        </Text>{resource.error ? <><Text style={s.emptyBody}>请检查网络后重试。</Text><PillButton label="重试" onPress={resource.retry} /></>
          : resource.loading ? null : <Text style={s.emptyBody}>换个菜名，或切换到其他类别看看。</Text>}</View>}
        // 只保留视口上下各两屏的卡片：321 道菜，默认 21 屏会把大部分封面都留在内存里。
        windowSize={5} extraData={hiddenRecipeId}
        renderItem={({ item }) => <RecipeCard item={item} cardWidth={cardWidth} dish={dish} imageHeight={imageHeight} rowHeight={rowHeight}
          catalog={catalog} hidden={item.id === hiddenRecipeId} onOpenRecipe={onOpenRecipe} />} /></FadeIn>
      <FoldingChips ref={chips} wash={wash} onHeight={handleChipsHeight}>
        <CategoryChips category={category} initialBoxes={cachedLayout?.boxes} initialScrollX={initialChipScroll}
          onSelect={select} onScrollX={saveChipScroll} onBoxesReady={handleBoxesReady} />
      </FoldingChips>
      </View>
      {showAssistant ? <AssistantSlot animate={assistantReturned}>
        <RecipeAssistantDock session={session} hasKey={hasKey} managed={managed} catalog={catalog} online={online} onOpenRecipe={onOpenRecipe} onOpenKey={onOpenKey} />
      </AssistantSlot> : null}
    </View>
  </KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, paddingHorizontal: SIDE, paddingBottom: 6 },
  title: rootTitleStyle,
  searchRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  search: { flex: 1, height: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 12, borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.72)', borderWidth: 1.5, borderColor: 'transparent' },
  searchOn: { backgroundColor: colors.surface, borderColor: mistBlueTheme.focus },
  searchInput: { flex: 1, height: 38, paddingVertical: 0, paddingHorizontal: 0, color: colors.text, fontSize: 16, outlineStyle: 'solid', outlineWidth: 0 },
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
  list: { flex: 1 },
  listContent: { paddingHorizontal: SIDE },
  fold: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden', zIndex: 1 },
  washSlot: { position: 'absolute', left: 0, right: 0, top: 0, height: 0 },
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
