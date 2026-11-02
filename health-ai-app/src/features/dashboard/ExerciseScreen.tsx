import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackgroundWash } from '../../ui/oura/Texture.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { colors, rootTitleStyle } from '../../ui/oura/index.tsx';
export function ExerciseScreen() {
  const inset = useSafeAreaInsets();
  return <View style={[s.page, { paddingTop: inset.top + 24 }]}>
    <BackgroundWash /><Text accessibilityRole="header" style={s.title}>运动</Text>
    <View style={s.empty}><View style={s.mark}><Icon name="exercise" size={38} color={colors.blue} /></View>
      <Text style={s.heading}>运动数据，暂未接入</Text><Text style={s.copy}>接入后，可在这里查看运动记录与消耗。{ '\n' }目前没有可展示的运动数据。</Text>
    </View>
  </View>;
}
const s = StyleSheet.create({ page: { flex: 1, paddingHorizontal: 20, backgroundColor: colors.background }, title: rootTitleStyle, empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 70 }, mark: { width: 82, height: 82, borderRadius: 28, backgroundColor: '#EAF1FC', alignItems: 'center', justifyContent: 'center', marginBottom: 24 }, heading: { fontSize: 20, fontWeight: '700', color: colors.text }, copy: { fontSize: 14, lineHeight: 24, color: colors.muted, textAlign: 'center', marginTop: 12 } });
