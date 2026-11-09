import { StyleSheet, Text, View } from 'react-native';
import { Card, colors } from '../../ui/oura/index.tsx';
import { StepProgress } from '../../ui/oura/premium/StepProgress.tsx';
import { recognitionStatus, type RecognitionStatusInput } from './recognitionStatus.ts';

export function RecognitionStatusCard({ input, placement, error }: { input: RecognitionStatusInput; placement?: string; error?: string | null }) {
  const status = recognitionStatus(input);
  return <View testID="recognition-status-card"><Card style={s.card}>
    <Text accessibilityRole={error ? 'alert' : 'header'} accessibilityLiveRegion="polite" style={s.title}>{error ?? '识别状态'}</Text>
    {!error ? <StepProgress steps={status.steps} progress={null} /> : null}
    <Text style={s.note}>{status.intake}</Text>
    {placement ? <Text style={s.note}>保存在本机 · {placement}</Text> : null}
  </Card></View>;
}
const s = StyleSheet.create({
  card: { padding: 20, gap: 12 },
  title: { color: colors.text, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  note: { color: colors.muted, fontSize: 14, lineHeight: 22 },
});
