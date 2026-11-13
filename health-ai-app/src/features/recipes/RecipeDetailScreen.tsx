import { useMemo, useState, type ReactNode } from 'react';
import { Animated, Image, StyleSheet, Text, View, useWindowDimensions, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { categoryLabel, recipeById } from '../../domain/recipes/catalog.ts';
import { structureRecipe, type IngredientEntry, type StepEntry } from '../../domain/recipes/structure.ts';
import type { TutorialBlock, TutorialSpan } from '../../domain/recipes/tutorial.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { EmptyState, PageScaffold } from '../../ui/moonlight/Page.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { colors, radius, shadow } from '../../ui/qingshi/index.tsx';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';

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

/** 完整做法：去底菜品悬浮在浅色渐变上，下面按简介、用料、步骤、小贴士分卡。内容随 App 发布，不联网。 */
export function RecipeDetailScreen({ recipeId, onBack }: { recipeId: string; onBack: () => void }) {
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const recipe = recipeById(recipeId);
  const view = useMemo(() => (recipe ? structureRecipe(recipe.tutorial, recipe.name) : null), [recipe]);
  const [scrollY] = useState(() => new Animated.Value(0));
  if (!recipe || !view) return <PageScaffold title="食谱" onBack={onBack}><EmptyState icon="recipe" title="没有找到这份食谱" body="它可能已在新版本中调整，请返回食谱列表重新选择。" /></PageScaffold>;
  const cover = Math.round(Math.min(width * 0.7, 320));
  const heroBottom = inset.top + 52 + cover;
  // 滚过首屏后淡入顶栏（底色 + 菜名），返回钮不再直接压在正文上。
  const barOpacity = scrollY.interpolate({ inputRange: [heroBottom - 120, heroBottom - 40], outputRange: [0, 1], extrapolate: 'clamp' });

  return <View style={s.page}>
    <Animated.ScrollView contentContainerStyle={{ paddingBottom: inset.bottom + 40 }} scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}>
      <View style={[s.hero, { paddingTop: inset.top + 52 }]}>
        <BackgroundWash />
        <Image source={RECIPE_COVERS[recipe.id]} style={{ width: cover, height: cover }} accessibilityLabel={`${recipe.name}的成品图`} />
      </View>
      <View style={s.content}>
        <View style={s.titleBlock}>
          <Text accessibilityRole="header" style={s.title}>{recipe.name}</Text>
          <View style={s.metaRow}>
            <View style={s.chip}><Text style={s.chipText}>{categoryLabel(recipe.category)}</Text></View>
            {recipe.difficulty ? <DifficultyDots stars={recipe.difficulty} /> : null}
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
      </View>
    </Animated.ScrollView>
    <Animated.View pointerEvents="none" style={[s.bar, { height: inset.top + 64, paddingTop: inset.top, opacity: barOpacity }]}>
      <Text numberOfLines={1} style={s.barTitle}>{recipe.name}</Text>
    </Animated.View>
    <View style={[s.back, { top: inset.top + 8 }]}><SurfaceIconButton icon="back" label="返回上一页" onPress={onBack} /></View>
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  gap: { gap: 10 },
  back: { position: 'absolute', left: 12 },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, justifyContent: 'center', paddingLeft: 76, paddingRight: 24,
    backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  barTitle: { color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  hero: { alignItems: 'center', paddingBottom: 8 },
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
