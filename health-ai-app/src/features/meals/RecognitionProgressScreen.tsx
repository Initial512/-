import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { PageScaffold, PillButton, useTextStyles } from '../../ui/moonlight/Page.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { ThinkingWave } from '../../ui/qingshi/premium/Motion.tsx';

export function RecognitionProgressScreen({ title, photoUri, photoLabel, status, detail, busy, error, returnLabel, onReturn, onBack = onReturn, children }: {
  title: string; photoUri: string | null; photoLabel: string;
  status: string; detail?: string; busy?: boolean; error?: boolean;
  returnLabel: string; onBack?: () => void; onReturn: () => void; children?: ReactNode;
}) {
  const text = useTextStyles();
  const { colors } = useMoonlight();
  const { height } = useWindowDimensions();
  return <PageScaffold title={title} onBack={onBack}
    footer={<PillButton label={returnLabel} variant="primary" onPress={onReturn} style={s.footerButton} />}>
    <View style={s.content}>
      {photoUri ? <Image source={{ uri: photoUri }} accessibilityLabel={photoLabel} resizeMode="cover"
        style={[s.photo, { maxHeight: Math.round(height * 0.48), backgroundColor: colors.tint }]} /> : null}
      <View style={s.status}>
        <View style={s.statusRow}>
          {busy ? <ThinkingWave /> : null}
          <Text accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
            style={[text.body, s.statusText]}>{status}</Text>
        </View>
        {detail ? <Text style={text.note}>{detail}</Text> : null}
      </View>
      {children}
    </View>
  </PageScaffold>;
}

const s = StyleSheet.create({
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 18 },
  footerButton: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 20 },
  status: { gap: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusText: { fontSize: 18, lineHeight: 26, fontWeight: '700' },
});
