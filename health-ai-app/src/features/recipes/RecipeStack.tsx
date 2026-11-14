import { useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../../ui/qingshi/index.tsx';
import { RecipeDetailScreen, type DishOrigin } from './RecipeDetailScreen.tsx';
import { RecipesScreen } from './RecipesScreen.tsx';
import type { RecipeSession } from './useRecipeSession.ts';

/**
 * 食谱列表 + 盖在它上面的详情。打开详情时列表不卸载：菜品图从卡片飞到详情顶部，退出时飞回原来那张卡片，
 * 飞行期间下面始终是真实的列表。详情打开后底栏会消失、这一页变高，列表按打开前的高度冻住，免得在详情淡入时跳一下。
 */
export function RecipeStack({ session, hasKey, recipeId, onOpenRecipe, onBack, onOpenKey }: {
  session: RecipeSession; hasKey: boolean; recipeId: string | null; onOpenRecipe: (id: string) => void; onBack: () => void; onOpenKey: () => void;
}) {
  const root = useRef<ComponentRef<typeof View> | null>(null);
  const [origin, setOrigin] = useState<{ id: string; rect: DishOrigin } | null>(null);
  // 详情里的菜品图加载好之后，才把卡片上的那一张藏起来：两张不同时出现，也不会都不在。
  const [takenId, setTakenId] = useState<string | null>(null);
  const [frozen, setFrozen] = useState(0);
  const open = (id: string, rect?: DishOrigin) => {
    // 卡片给的是窗口坐标，换成相对这一层的坐标。
    const base = (root.current as { getBoundingClientRect?: () => { x: number; y: number } } | null)?.getBoundingClientRect?.();
    setOrigin(rect ? { id, rect: { ...rect, x: rect.x - (base?.x ?? 0), y: rect.y - (base?.y ?? 0) } } : null);
    onOpenRecipe(id);
  };
  return <View ref={root} style={s.root}>
    <View style={recipeId && frozen ? { height: frozen } : s.flex} onLayout={event => { if (!recipeId) setFrozen(event.nativeEvent.layout.height); }}
      accessibilityElementsHidden={!!recipeId} importantForAccessibility={recipeId ? 'no-hide-descendants' : 'auto'}>
      <RecipesScreen session={session} hasKey={hasKey} onOpenRecipe={open} onOpenKey={onOpenKey} hiddenRecipeId={recipeId && takenId === recipeId ? recipeId : null} />
    </View>
    {recipeId ? <View style={StyleSheet.absoluteFill}>
      <RecipeDetailScreen key={recipeId} recipeId={recipeId} origin={origin?.id === recipeId ? origin.rect : undefined}
        onDishTaken={taken => setTakenId(taken ? recipeId : null)} onBack={onBack} />
    </View> : null}
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
});
