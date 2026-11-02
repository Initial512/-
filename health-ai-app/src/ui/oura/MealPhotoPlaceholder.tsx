import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon } from '../moonlight/Icon.tsx';
import { useMoonlight } from '../moonlight/theme.tsx';
import { colors } from './index.tsx';

/** 与饮食记录一致的无照片 / 照片读取失败占位。 */
export function MealPhotoPlaceholder({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: theme } = useMoonlight();
  return <View style={[styles.placeholder, style]}><Icon name="meal" color={theme.muted} size={22} /></View>;
}

const styles = StyleSheet.create({
  placeholder: { width: 56, height: 56, borderRadius: 14, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
});
