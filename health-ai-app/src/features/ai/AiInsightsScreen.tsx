import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import type { DashboardState } from '../dashboard/dashboardState.ts';
import { colors } from '../../ui/oura/index.tsx';
/** 兼容旧组件入口；跳转到完整饮食页，不发起 AI 请求。App 的旧路由直接渲染饮食页。 */
export function AiInsightsScreen({ onRecords }: {
  state: DashboardState; hasKey: boolean | null; pauseReason: string | null; onBack: () => void; onAiKey: () => void;
  onOpenMeal: (id: string) => void; onRecords: () => void; onRefresh: () => void;
}) {
  useEffect(() => { onRecords(); }, [onRecords]);
  return <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center' }}><ActivityIndicator color={colors.blue} accessibilityLabel="正在打开饮食" /></View>;
}
