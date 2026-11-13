import { QingshiTabs, type QingshiTab } from '../../ui/qingshi/QingshiTabs.tsx';
import type { Route } from '../navigation/stack.ts';
import { TAB_ROUTES } from '../routes.ts';
import type { useNavigation } from '../useNavigation.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

export function RootTabs({ route, dispatch, pick, homeDate }: Pick<ReturnType<typeof useNavigation>, 'route' | 'dispatch'> & {
  homeDate: string | null;
  pick: ReturnType<typeof usePhotoCapture>['actions']['pick'];
}) {
  return TAB_ROUTES.includes(route.name) ? <QingshiTabs active={route.name as QingshiTab}
    onSelect={(tab) => { const next: Route = tab === 'records' ? { name: 'records', date: route.name === 'home' ? homeDate : null } : { name: tab }; dispatch({ type: 'reset', stack: tab === 'home' ? [next] : [{ name: 'home' }, next] }); }}
    onPickSource={(source) => pick(source, route.name === 'records' ? 'records' : 'home')} /> : null;
}
