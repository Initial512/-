import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { categoryLabel, recipeById } from '../../domain/recipes/catalog.ts';
import { structureRecipe, type IngredientEntry, type StepEntry } from '../../domain/recipes/structure.ts';
import type { TutorialBlock, TutorialSpan } from '../../domain/recipes/tutorial.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { EmptyState, PageScaffold, PillButton } from '../../ui/moonlight/Page.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { useOptionalBackInterceptor } from '../../ui/navigation/BackContext.tsx';
import { colors, radius, shadow } from '../../ui/qingshi/index.tsx';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';
import type { RemoteRecipeCatalog } from '../../application/deps.ts';
import { useRecipeResource } from './useRecipeResource.ts';

const SIDE = 20;
const SPAN_STYLE: Record<NonNullable<TutorialSpan['style']>, TextStyle> = {
  bold: { fontWeight: '700', color: colors.text }, em: { fontWeight: '600' }, strike: { textDecorationLine: 'line-through', color: colors.muted },
};
const Spans = ({ spans }: { spans: TutorialSpan[] }) => <>{spans.map((span, i) => (span.style ? <Text key={i} style={SPAN_STYLE[span.style]}>{span.text}</Text> : span.text))}</>;

/** 卡片内的通用内容：小节里不属于用料、步骤清单的段落、表格、引用等。 */
function Block({ block }: { block: TutorialBlock }) {
  switch (block.type) {
    case 'heading': return <Text accessibilityRole="header" style={s.blockHeading}><Spans spans={block.spans} /></Text>;
    case 'paragraph': return <Text style={s.body}><Spans spans={block.spans} /></Text>;
    case 'quote': return <View style={s.quote}><Text style={s.note}><Spans spans={block.spans} /></Text></View>;
    case 'item': return <View style={[s.bullet, { paddingLeft: block.depth * 16 }]}>
      <Text style={s.bulletMark}>{block.marker === '•' ? '·' : block.marker}</Text><Text style={[s.body, s.flex]}><Spans spans={block.spans} /></Text>
    </View>;
    case 'table': return <View style={s.table}>{block.rows.map((row, r) => <View key={r} style={[s.tableRow, r > 0 && s.hairlineTop]}>
      {row.map((cell, c) => <Text key={c} style={[s.cell, r === 0 && s.cellHead]}>{cell}</Text>)}
    </View>)}</View>;
    case 'code': return <View style={s.code}><Text style={s.codeText}>{block.text}</Text></View>;
  }
}

function Card({ title, accessory, tone = 'plain', icon, children }: { title: string; accessory?: string | null; tone?: 'plain' | 'tint'; icon?: 'sparkles'; children: ReactNode }) {
  return <View style={[s.card, tone === 'tint' && s.cardTint]}>
    <View style={s.cardHeader}>
      {icon ? <Icon name={icon} size={18} color={colors.action} /> : null}
      <Text accessibilityRole="header" style={s.cardTitle}>{title}</Text>
      {accessory ? <Text style={s.cardAccessory}>{accessory}</Text> : null}
    </View>
    {children}
  </View>;
}

function DifficultyDots({ stars }: { stars: number }) {
  return <View accessible accessibilityLabel={`难度 ${stars}/5`} style={s.dots}>
    <Text style={s.metaText}>难度</Text>
    {[1, 2, 3, 4, 5].map(i => <View key={i} style={[s.dot, i <= stars && s.dotOn]} />)}
  </View>;
}

const OptionalTag = () => <View style={s.optional}><Text style={s.optionalText}>可选</Text></View>;

function GroupLabel({ title, first }: { title: string; first: boolean }) {
  return <View style={[s.group, first && { marginTop: 4 }]}>
    <View style={s.groupMark} /><Text accessibilityRole="header" style={s.groupTitle}>{title}</Text>
  </View>;
}

/** 名称在左、用量右对齐；名称较长时用量换到下一行，不把右栏挤成两行。没写用量的显示「适量」。 */
function Ingredients({ entries }: { entries: IngredientEntry[] }) {
  return <View>{entries.map((entry, i) => {
    if (entry.kind === 'group') return <GroupLabel key={i} title={entry.title} first={i === 0} />;
    const divider = entries[i - 1]?.kind === 'item';
    const amount = entry.amount || '适量';
    const stacked = [...entry.name].length + [...amount].length > 18;
    return <View key={i} accessible accessibilityLabel={`${entry.name}${entry.optional ? '，可选' : ''}，${amount}`}
      style={[s.ingredient, stacked && s.ingredientStacked, divider && s.hairlineTop, entry.depth > 0 && { paddingLeft: 14 * entry.depth }]}>
      <View style={[s.ingredientNameRow, !stacked && s.flexShrink]}>
        <Text style={[s.ingredientName, entry.depth > 0 && s.ingredientSub]}>{entry.name}</Text>
        {entry.optional ? <OptionalTag /> : null}
      </View>
      <Text style={[s.ingredientAmount, !entry.amount && s.ingredientVague, stacked && s.ingredientAmountStacked]}>{amount}</Text>
    </View>;
  })}</View>;
}

function Steps({ entries }: { entries: StepEntry[] }) {
  return <View>{entries.map((entry, i) => {
    // 相邻两步之间画细线；分组标题和穿插的段落前后不画。
    const divider = entry.kind === 'step' && entries[i - 1]?.kind === 'step';
    if (entry.kind === 'group') return <GroupLabel key={i} title={entry.title} first={i === 0} />;
    if (entry.kind === 'block') return <View key={i} style={s.stepBlock}><Block block={entry.block} /></View>;
    return <View key={i} style={[s.step, divider && s.hairlineTop]} accessible accessibilityLabel={`第 ${entry.number} 步${entry.optional ? '，可选' : ''}`}>
      <Text style={s.stepNumber}>{String(entry.number).padStart(2, '0')}</Text>
      <View style={s.flex}>
        {entry.optional ? <View style={s.stepTag}><OptionalTag /></View> : null}
        <Text style={s.body}><Spans spans={entry.spans} /></Text>
        {entry.notes.map((note, n) => <Text key={n} style={s.stepNote}><Spans spans={note} /></Text>)}
      </View>
    </View>;
  })}</View>;
}

const RecipeBody = memo(function RecipeBody({ name, category, difficulty, cached, view }: {
  name: string; category: Parameters<typeof categoryLabel>[0]; difficulty?: number | null; cached?: boolean;
  view: ReturnType<typeof structureRecipe>;
}) {
  return <>
    <View style={s.titleBlock}>
      <Text accessibilityRole="header" style={s.title}>{name}</Text>
      {cached ? <Text style={s.body}>正在显示已保存的做法</Text> : null}
      <View style={s.metaRow}>
        <View style={s.chip}><Text style={s.chipText}>{categoryLabel(category)}</Text></View>
        {difficulty ? <DifficultyDots stars={difficulty} /> : null}
        {view.duration ? <View accessible accessibilityLabel={`用时${view.duration}`} style={s.duration}>
          <Icon name="clock" size={14} color={colors.muted} /><Text style={s.metaText}>{view.duration}</Text>
        </View> : null}
      </View>
      {view.intro.map((block, i) => <View key={i}>{block.type === 'paragraph' ? <Text style={s.intro}><Spans spans={block.spans} /></Text> : <Block block={block} />}</View>)}
    </View>

    <Card title="用料" accessory={view.servings}>
      <Ingredients entries={view.ingredients} />
      {view.tools.length ? <View style={s.tools}>
        <Text style={s.toolsLabel}>还需准备</Text>
        <View style={s.toolChips}>{view.tools.map(tool => <View key={tool} style={s.toolChip}><Text style={s.toolText}>{tool}</Text></View>)}</View>
      </View> : null}
    </Card>

    <Card title="步骤"><Steps entries={view.steps} /></Card>

    {view.tips.length ? <Card title="小贴士" tone="tint" icon="sparkles"><View style={s.gap}>{view.tips.map((block, i) => <Block key={i} block={block} />)}</View></Card> : null}
    {view.extras.map(extra => <Card key={extra.title} title={extra.title}><View style={s.gap}>{extra.blocks.map((block, i) => <Block key={i} block={block} />)}</View></Card>)}
  </>;
});

/** 完整做法：去底菜品悬浮在浅色渐变上，下面按简介、用料、步骤、小贴士分卡。内容随 App 发布，不联网。 */
/** 卡片上菜品图在详情这一层里的位置（正方形）。 */
export interface DishOrigin { x: number; y: number; size: number }

const NATIVE_DRIVER = process.env.EXPO_OS !== 'web';
const TRANSITION_EASING = Easing.bezier(0.2, 0.8, 0.2, 1);

/**
 * 已有详情数据时，给了 origin 就从卡片的位置飞到顶部，页面底色先铺开，标题和各张卡随后上浮淡入；
 * 退出时反过来，菜品图缩回卡片。没有 origin（从 AI 推荐打开）或者菜品图已经滚出屏幕时，整页淡入淡出。
 * 入场最多等封面 120ms。显示过加载页时直接显示实底详情，等封面真正就绪才允许飞回卡片。
 */
export function RecipeDetailScreen({ recipeId, catalog, online = null, onBack, origin, onDishTaken, onExitStart }: {
  recipeId: string; onBack: () => void; origin?: DishOrigin; onDishTaken?: (taken: boolean) => void;
  onExitStart?: () => void;
  catalog?: RemoteRecipeCatalog; online?: boolean | null;
}) {
  const inset = useSafeAreaInsets();
  const { reduceMotion } = useMoonlight();
  const { width } = useWindowDimensions();
  const load = useCallback((force: boolean, signal: AbortSignal, onCached: NonNullable<Parameters<RemoteRecipeCatalog['detail']>[3]>) => catalog!.detail(recipeId, force, signal, onCached), [catalog, recipeId]);
  const resource = useRecipeResource(catalog ? load : null, online);
  const remote = resource.value ?? catalog?.peek(recipeId);
  const recipe = catalog ? remote : recipeById(recipeId);
  const view = useMemo(() => (recipe ? structureRecipe(recipe.tutorial, recipe.name) : null), [recipe]);
  const [openedWithLoading] = useState(() => !recipe);
  const scrollRef = useRef<ComponentRef<typeof Animated.ScrollView> | null>(null);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [t] = useState(() => new Animated.Value(reduceMotion || openedWithLoading ? 1 : 0));
  // 退出时正文可能滚动过：菜品图要多走这一段才能回到卡片上。
  const [scrolled] = useState(() => new Animated.Value(0));
  const [flight, setFlight] = useState(!!origin);
  const [closing, setClosing] = useState(false);
  const [heroWidth, setHeroWidth] = useState(0);
  const offset = useRef(0);
  const phase = useRef<'waiting' | 'open' | 'closing'>('waiting');
  const openedAt = useRef(0);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const startTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffFrame = useRef<number | null>(null);
  const mounted = useRef(true);
  const taken = useRef(onDishTaken);
  useEffect(() => { taken.current = onDishTaken; }, [onDishTaken]);
  useEffect(() => () => {
    mounted.current = false;
    animRef.current?.stop();
    if (startTimer.current != null) clearTimeout(startTimer.current);
    if (handoffFrame.current != null) cancelAnimationFrame(handoffFrame.current);
  }, []);
  const cover = Math.round(Math.min(width * 0.7, 320));
  useEffect(() => { const id = scrollY.addListener(({ value }) => { offset.current = value; }); return () => scrollY.removeListener(id); }, [scrollY]);

  const enterDuration = origin ? 440 : 280;
  const start = useCallback(() => {
    if (phase.current !== 'waiting') return;
    phase.current = 'open';
    if (openedWithLoading) return;
    openedAt.current = Date.now();
    if (startTimer.current != null) { clearTimeout(startTimer.current); startTimer.current = null; }
    if (origin) taken.current?.(true);
    if (reduceMotion) return;
    const anim = Animated.timing(t, { toValue: 1, duration: enterDuration, easing: TRANSITION_EASING, useNativeDriver: NATIVE_DRIVER });
    animRef.current = anim;
    anim.start();
  }, [enterDuration, openedWithLoading, origin, reduceMotion, t]);
  useEffect(() => {
    if (!recipe || openedWithLoading) return;
    startTimer.current = setTimeout(start, 120);
    return () => {
      if (startTimer.current != null) { clearTimeout(startTimer.current); startTimer.current = null; }
    };
  }, [start, recipe, openedWithLoading]);

  const close = useCallback(() => {
    if (phase.current === 'closing') return;
    const wasWaiting = phase.current === 'waiting';
    phase.current = 'closing';
    if (startTimer.current != null) { clearTimeout(startTimer.current); startTimer.current = null; }
    animRef.current?.stop();
    animRef.current = null;
    if (!recipe || reduceMotion) {
      taken.current?.(false);
      onBack();
      return;
    }
    onExitStart?.();
    setClosing(true);
    // 菜品图大半已经滚出屏幕：不飞了，卡片上的图先还回去，整页淡出。
    const fly = !!origin && !wasWaiting && offset.current < cover * 0.6;
    if (fly) {
      if (openedWithLoading) taken.current?.(true);
      scrolled.setValue(offset.current);
      // 冻结当前滚动位置，防止惯性滚动在退出期间让菜品图偏离卡片。
      scrollRef.current?.scrollTo({ y: offset.current, animated: false });
    } else {
      setFlight(false);
      taken.current?.(false);
    }
    const elapsed = openedAt.current ? Date.now() - openedAt.current : enterDuration;
    const progress = !openedWithLoading && wasWaiting ? 0.25 : Math.min(1, Math.max(0.25, elapsed / enterDuration));
    const duration = Math.round((fly ? 320 : 220) * progress);
    const anim = Animated.timing(t, { toValue: 0, duration, easing: TRANSITION_EASING, useNativeDriver: NATIVE_DRIVER });
    animRef.current = anim;
    anim.start(({ finished }) => {
      if (!finished || !mounted.current) return;
      if (!fly) { onBack(); return; }
      // 菜品图已精确落回卡片位置：先还原卡片封面并等一帧绘制完成，再卸载详情层，避免交接闪烁。
      taken.current?.(false);
      handoffFrame.current = requestAnimationFrame(() => {
        handoffFrame.current = null;
        if (mounted.current) onBack();
      });
    });
  }, [cover, enterDuration, onBack, onExitStart, openedWithLoading, origin, recipe, reduceMotion, scrolled, t]);
  useOptionalBackInterceptor(true, close);

  if (!recipe || !view) return <PageScaffold title="食谱" onBack={onBack}>
    <EmptyState icon="recipe" title={resource.loading ? '正在读取做法…' : catalog ? '暂时无法读取这份食谱' : '没有找到这份食谱'}
      body={resource.loading ? '请稍候。' : catalog ? '请联网后重试。' : '请返回食谱列表重新选择。'} />
    {catalog && !resource.loading ? <PillButton label="重试" onPress={resource.retry} /> : null}
  </PageScaffold>;
  const heroTop = inset.top + 52;
  const heroBottom = heroTop + cover;
  const centerX = (heroWidth || width) / 2;
  // 滚过首屏后淡入顶栏（底色 + 菜名），返回钮不再直接压在正文上。
  const barOpacity = scrollY.interpolate({ inputRange: [heroBottom - 120, heroBottom - 40], outputRange: [0, 1], extrapolate: 'clamp' });
  const flying = origin && flight ? origin : null;
  const backdrop = t.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' });
  const content = { opacity: t.interpolate({ inputRange: [0.3, 1], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }] };
  // 菜品图：从卡片上那张图的中心和大小，过渡到详情顶部的位置和大小。
  const dish = flying ? { transform: [
    { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [flying.x + flying.size / 2 - centerX, 0] }) },
    { translateY: Animated.add(t.interpolate({ inputRange: [0, 1], outputRange: [flying.y + flying.size / 2 - (heroTop + cover / 2), 0] }), Animated.multiply(t.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), scrolled)) },
    { scale: t.interpolate({ inputRange: [0, 1], outputRange: [flying.size / cover, 1] }) },
  ] } : content;

  return <View style={s.page}>
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.backdrop, { opacity: backdrop }]} />
    <Animated.ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} scrollEnabled={!closing} pointerEvents={closing ? 'none' : 'auto'}
      contentContainerStyle={{ paddingBottom: inset.bottom + 40 }} scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE_DRIVER })}>
      <View style={[s.hero, { paddingTop: heroTop }]} onLayout={e => { const next = e.nativeEvent.layout.width; setHeroWidth(prev => prev === next ? prev : next); }}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: backdrop }]}><BackgroundWash /></Animated.View>
        <Animated.Image source={catalog && remote ? { uri: catalog.cover(remote) } : RECIPE_COVERS[recipe.id]} onLoad={start}
          style={[{ width: cover, height: cover }, dish]} accessibilityLabel={`${recipe.name}的成品图`} />
      </View>
      <Animated.View style={[s.content, content]}>
        <RecipeBody name={recipe.name} category={recipe.category} difficulty={recipe.difficulty} cached={resource.cached} view={view} />
      </Animated.View>
    </Animated.ScrollView>
    <Animated.View pointerEvents="none" style={[s.bar, { height: inset.top + 64, paddingTop: inset.top, opacity: Animated.multiply(barOpacity, t) }]}>
      <Text numberOfLines={1} style={s.barTitle}>{recipe.name}</Text>
    </Animated.View>
    <Animated.View pointerEvents={closing ? 'none' : 'auto'} style={[s.back, { top: inset.top + 8, opacity: t }]}><SurfaceIconButton icon="back" label="返回上一页" onPress={close} /></Animated.View>
  </View>;
}

const s = StyleSheet.create({
  // 底色单独一层，转场时先于内容淡入；这一层本身透明，飞行期间能看到下面的列表。
  page: { flex: 1 },
  backdrop: { backgroundColor: colors.background },
  flex: { flex: 1 },
  gap: { gap: 10 },
  back: { position: 'absolute', left: 12 },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, justifyContent: 'center', paddingLeft: 76, paddingRight: 24,
    backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  barTitle: { color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  // 菜品图飞行时要盖在标题和卡片上面。
  hero: { alignItems: 'center', paddingBottom: 8, zIndex: 1 },
  content: { paddingHorizontal: SIDE, gap: 16 },
  titleBlock: { gap: 10, paddingBottom: 4 },
  title: { color: colors.text, fontSize: 28, lineHeight: 36, fontWeight: '700', letterSpacing: -0.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.selected },
  chipText: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  metaText: { color: colors.muted, fontSize: 13, lineHeight: 18, marginRight: 2 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.control },
  dotOn: { backgroundColor: colors.text },
  intro: { color: colors.muted, fontSize: 15, lineHeight: 24 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.cardEdge, boxShadow: shadow, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8 },
  cardTint: { backgroundColor: colors.surfaceRaised, boxShadow: 'none', paddingBottom: 16 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  cardTitle: { flex: 1, color: colors.text, fontSize: 18, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2 },
  cardAccessory: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  hairlineTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.control },
  flexShrink: { flexShrink: 1 },
  ingredient: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 11 },
  ingredientStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 2 },
  ingredientNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ingredientName: { flexShrink: 1, color: colors.text, fontSize: 15, lineHeight: 22 },
  ingredientSub: { color: colors.muted, fontSize: 14 },
  ingredientAmount: { flex: 1, color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'right', fontVariant: ['tabular-nums'] },
  ingredientAmountStacked: { textAlign: 'left', fontSize: 14, lineHeight: 20 },
  ingredientVague: { color: colors.disabled },
  optional: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised },
  optionalText: { color: colors.muted, fontSize: 11, lineHeight: 16, fontWeight: '600' },
  duration: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tools: { gap: 8, paddingTop: 12, paddingBottom: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.control },
  toolsLabel: { color: colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  toolChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toolChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised },
  toolText: { color: colors.text, fontSize: 13, lineHeight: 18 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18, marginBottom: 2 },
  groupMark: { width: 3, height: 14, borderRadius: 1.5, backgroundColor: colors.blue },
  groupTitle: { color: colors.text, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  step: { flexDirection: 'row', gap: 14, paddingVertical: 14 },
  stepTag: { flexDirection: 'row', marginTop: 3, marginBottom: 4 },
  stepNumber: { width: 30, color: colors.blue, fontSize: 20, lineHeight: 26, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  stepNote: { marginTop: 6, color: colors.muted, fontSize: 14, lineHeight: 22 },
  stepBlock: { paddingVertical: 8 },
  blockHeading: { color: colors.text, fontSize: 15, lineHeight: 22, fontWeight: '700', marginTop: 4 },
  body: { color: colors.text, fontSize: 16, lineHeight: 26 },
  note: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  bullet: { flexDirection: 'row', gap: 8 },
  bulletMark: { color: colors.muted, fontSize: 16, lineHeight: 26, minWidth: 10, fontWeight: '700' },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.control, paddingLeft: 12 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.control, borderRadius: radius.sm, overflow: 'hidden', marginVertical: 4, backgroundColor: colors.surface },
  tableRow: { flexDirection: 'row' },
  cell: { flex: 1, paddingHorizontal: 8, paddingVertical: 9, color: colors.text, fontSize: 14, lineHeight: 20, textAlign: 'center', fontVariant: ['tabular-nums'] },
  cellHead: { fontWeight: '700', backgroundColor: colors.surfaceRaised },
  code: { padding: 12, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised },
  codeText: { color: colors.text, fontSize: 13, lineHeight: 20, fontFamily: 'monospace' },
});
