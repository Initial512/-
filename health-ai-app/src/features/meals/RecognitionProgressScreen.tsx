import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { RecognitionStatusCard } from './RecognitionStatusCard.tsx';
import type { RecognitionStatusInput } from './recognitionStatus.ts';

export function RecognitionProgressScreen({ title, photoUri, photoLabel, status, detail, error, recognition, placement, returnLabel, onReturn, children }: {
  title: string; photoUri: string | null; photoLabel: string;
  status?: string; detail?: string; busy?: boolean; error?: boolean; recognition?: RecognitionStatusInput; placement?: string;
  returnLabel: string; onReturn: () => void; children?: ReactNode;
}) {
  const text = useTextStyles();
  const { colors } = useMoonlight();
  const { height } = useWindowDimensions();
  return <PageScaffold title={title} onBack={onReturn}
    footer={<PillButton label={returnLabel} variant="primary" onPress={onReturn} style={s.footerButton} />}>
    <View style={s.content}>
      {photoUri ? <Image source={{ uri: photoUri }} accessibilityLabel={photoLabel} resizeMode="cover"
        style={[s.photo, { maxHeight: Math.round(height * 0.48), backgroundColor: colors.tint }]} /> : null}
      {recognition ? <RecognitionStatusCard input={recognition} placement={placement} error={error ? status : null} /> : <View style={s.status}>
        <Text accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite" style={[text.body, s.statusText]}>{status}</Text>
        {detail ? <Text style={text.note}>{detail}</Text> : null}
      </View>}
      {children}
    </View>
  </PageScaffold>;
}

const s = StyleSheet.create({
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 18 },
  footerButton: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 20 },
  status: { gap: 4 },
  statusText: { fontSize: 18, lineHeight: 26, fontWeight: '700' },
});
