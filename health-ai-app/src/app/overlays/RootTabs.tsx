import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { QingshiTabs, type QingshiTab } from '../../ui/qingshi/QingshiTabs.tsx';
import type { Route } from '../navigation/stack.ts';
import { TAB_ROUTES } from '../routes.ts';
import type { useNavigation } from '../useNavigation.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

export const RootTabs = memo(function RootTabs({ route, dispatch, pick, homeDate }: Pick<ReturnType<typeof useNavigation>, 'route' | 'dispatch'> & {
  homeDate: string | null;
  pick: ReturnType<typeof usePhotoCapture>['actions']['pick'];
}) {
  // 食谱详情盖在列表上面：底栏留在原位被详情盖住，进出详情时不会先空一块再出现。此时它不占布局、不接收触摸、对读屏隐藏。
  const under = route.name === 'recipe';
  const active = (under ? 'recipes' : route.name) as QingshiTab;
  return TAB_ROUTES.includes(route.name) || under ? <View pointerEvents={under ? 'none' : 'auto'} style={under ? s.under : undefined}
    accessibilityElementsHidden={under} importantForAccessibility={under ? 'no-hide-descendants' : 'auto'}>
    <QingshiTabs active={active} showEdgeFade={active !== 'recipes'}
    onSelect={(tab) => { const next: Route = tab === 'records' ? { name: 'records', date: route.name === 'home' ? homeDate : null } : { name: tab }; dispatch({ type: 'reset', stack: tab === 'home' ? [next] : [{ name: 'home' }, next] }); }}
    onPickSource={(source) => pick(source, route.name === 'records' ? 'records' : 'home')} />
  </View> : null;
});

const s = StyleSheet.create({ under: { position: 'absolute', left: 0, right: 0, bottom: 0 } });
