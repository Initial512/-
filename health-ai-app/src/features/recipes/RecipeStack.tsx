import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { EdgeFade } from '../../ui/qingshi/premium/Motion.tsx';
import { BackScope } from '../../ui/navigation/BackContext.tsx';
import { RecipeDetailScreen, type DishOrigin } from './RecipeDetailScreen.tsx';
import { RecipesScreen } from './RecipesScreen.tsx';
import type { RecipeSession } from './useRecipeSession.ts';
import type { RemoteRecipeCatalog } from '../../application/deps.ts';

/**
 * 食谱列表 + 盖在它上面的详情。打开详情时列表不卸载：菜品图从卡片飞到详情顶部，退出时飞回原来那张卡片，
 * 飞行期间下面始终是真实的列表。详情打开后这一层占满整屏（底栏留在原位、被详情盖住），列表按打开前的高度冻住，
 * 不跟着变高；冻住的列表下方是透明的，露出底栏。
 */
export const RecipeStack = memo(function RecipeStack({ session, hasKey, managed, recipeId, catalog, online, onOpenRecipe, onBack, onOpenKey, showAssistant = true }: {
  session: RecipeSession; hasKey: boolean; managed?: boolean; recipeId: string | null; onOpenRecipe: (id: string) => void; onBack: () => void; onOpenKey: () => void;
  catalog?: RemoteRecipeCatalog; online?: boolean | null; showAssistant?: boolean;
}) {
  const root = useRef<ComponentRef<typeof View> | null>(null);
  const [origin, setOrigin] = useState<{ id: string; rect: DishOrigin } | null>(null);
  // 详情里的菜品图加载好之后，才把卡片上的那一张藏起来：两张不同时出现，也不会都不在。
  const [takenId, setTakenId] = useState<string | null>(null);
  const [closingRecipeId, setClosingRecipeId] = useState<string | null>(null);
  const [frozen, setFrozen] = useState(0);
  useEffect(() => {
    if (!recipeId) setTakenId(null);
  }, [recipeId]);
  const open = useCallback((id: string, rect?: DishOrigin) => {
    // 卡片给的是窗口坐标，换成相对这一层的坐标。
    const base = (root.current as { getBoundingClientRect?: () => { x: number; y: number } } | null)?.getBoundingClientRect?.();
    setTakenId(null);
    setClosingRecipeId(null);
    setOrigin(rect ? { id, rect: { ...rect, x: rect.x - (base?.x ?? 0), y: rect.y - (base?.y ?? 0) } } : null);
    onOpenRecipe(id);
  }, [onOpenRecipe]);
  const handleDishTaken = useCallback((taken: boolean) => {
    setTakenId(taken ? recipeId : null);
  }, [recipeId]);
  const handleExitStart = useCallback(() => setClosingRecipeId(recipeId), [recipeId]);
  return <View ref={root} style={s.root}>
    <View style={recipeId && frozen ? { height: frozen } : s.flex} onLayout={event => { if (!recipeId) setFrozen(event.nativeEvent.layout.height); }}
      pointerEvents={recipeId ? 'none' : 'auto'}
      accessibilityElementsHidden={!!recipeId} importantForAccessibility={recipeId ? 'no-hide-descendants' : 'auto'}>
      <BackScope active={!recipeId}>
        <RecipesScreen session={session} hasKey={hasKey} managed={managed} catalog={catalog} online={online} onOpenRecipe={open} onOpenKey={onOpenKey}
          showAssistant={showAssistant && (!recipeId || !session.panelOpen || closingRecipeId === recipeId)}
          hiddenRecipeId={recipeId && takenId === recipeId ? recipeId : null} />
      </BackScope>
      {/* 渐隐跟随列表层，详情把整个页面抬到底栏上方时，渐隐依然盖在列表内容上。 */}
      <EdgeFade style={s.edgeFade} />
    </View>
    {recipeId ? <View style={StyleSheet.absoluteFill}>
      <RecipeDetailScreen key={recipeId} recipeId={recipeId} catalog={catalog} online={online} origin={origin?.id === recipeId ? origin.rect : undefined}
        onDishTaken={handleDishTaken} onExitStart={handleExitStart} onBack={onBack} />
    </View> : null}
  </View>;
});

const s = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  edgeFade: { bottom: 0 },
});
