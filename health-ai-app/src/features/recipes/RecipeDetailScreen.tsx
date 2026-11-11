import { useMemo } from 'react';
import { Image, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { categoryLabel, difficultyLabel, recipeById } from '../../domain/recipes/catalog.ts';
import { parseTutorial, type TutorialBlock, type TutorialSpan } from '../../domain/recipes/tutorial.ts';
import { EmptyState, PageScaffold } from '../../ui/moonlight/Page.tsx';
import { colors, radius } from '../../ui/oura/index.tsx';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';

const SPAN_STYLE: Record<NonNullable<TutorialSpan['style']>, TextStyle> = {
  bold: { fontWeight: '700' }, em: { fontWeight: '600' }, strike: { textDecorationLine: 'line-through', color: colors.muted },
};
const Spans = ({ spans }: { spans: TutorialSpan[] }) => <>{spans.map((span, i) => (span.style ? <Text key={i} style={SPAN_STYLE[span.style]}>{span.text}</Text> : span.text))}</>;

function Block({ block }: { block: TutorialBlock }) {
  switch (block.type) {
    case 'heading': return <Text accessibilityRole="header" style={block.level <= 2 ? s.h2 : s.h3}><Spans spans={block.spans} /></Text>;
    case 'paragraph': return <Text style={s.body}><Spans spans={block.spans} /></Text>;
    case 'quote': return <View style={s.quote}><Text style={s.quoteText}><Spans spans={block.spans} /></Text></View>;
    case 'item': return <View style={[s.item, { paddingLeft: block.depth * 18 }]}>
      <Text style={s.marker}>{block.marker}</Text><Text style={[s.body, s.flex]}><Spans spans={block.spans} /></Text>
    </View>;
    case 'table': return <View style={s.table}>{block.rows.map((row, r) => <View key={r} style={[s.tableRow, r > 0 && s.tableRowLine]}>
      {row.map((cell, c) => <Text key={c} style={[s.cell, r === 0 && s.cellHead]}>{cell}</Text>)}
    </View>)}</View>;
    case 'code': return <View style={s.code}><Text style={s.codeText}>{block.text}</Text></View>;
  }
}

/** 完整教程：封面、类别与难度、清理后的正文。内容随 App 发布，不联网。 */
export function RecipeDetailScreen({ recipeId, onBack }: { recipeId: string; onBack: () => void }) {
  const recipe = recipeById(recipeId);
  const blocks = useMemo(() => (recipe ? parseTutorial(recipe.tutorial) : []), [recipe]);
  if (!recipe) return <PageScaffold title="食谱" onBack={onBack}><EmptyState icon="recipe" title="没有找到这份食谱" body="它可能已在新版本中调整，请返回食谱列表重新选择。" /></PageScaffold>;
  return <PageScaffold title={recipe.name} onBack={onBack}>
    <Image source={RECIPE_COVERS[recipe.id]} style={s.cover} accessibilityLabel={`${recipe.name}的成品图`} />
    <Text style={s.meta}>{[categoryLabel(recipe.category), difficultyLabel(recipe.difficulty)].filter(Boolean).join(' · ')}</Text>
    {blocks.map((block, i) => <Block key={i} block={block} />)}
  </PageScaffold>;
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  cover: { width: '100%', maxWidth: 480, aspectRatio: 1, alignSelf: 'center', borderRadius: radius.card, backgroundColor: colors.track },
  meta: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  h2: { color: colors.text, fontSize: 20, lineHeight: 28, fontWeight: '700', marginTop: 12 },
  h3: { color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '700', marginTop: 4 },
  body: { color: colors.text, fontSize: 16, lineHeight: 26 },
  item: { flexDirection: 'row', gap: 8 },
  marker: { color: colors.muted, fontSize: 16, lineHeight: 26, minWidth: 14 },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.control, paddingLeft: 12 },
  quoteText: { color: colors.muted, fontSize: 15, lineHeight: 24 },
  table: { borderWidth: 1, borderColor: colors.control, borderRadius: radius.sm, backgroundColor: colors.surface, overflow: 'hidden' },
  tableRow: { flexDirection: 'row' },
  tableRowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.control },
  cell: { flex: 1, paddingHorizontal: 8, paddingVertical: 8, color: colors.text, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  cellHead: { fontWeight: '700', backgroundColor: colors.surfaceRaised },
  code: { padding: 12, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised },
  codeText: { color: colors.text, fontSize: 13, lineHeight: 20, fontFamily: 'monospace' },
});
