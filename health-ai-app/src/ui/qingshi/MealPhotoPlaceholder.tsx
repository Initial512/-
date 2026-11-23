import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon } from '../moonlight/Icon.tsx';
import { useMoonlight } from '../moonlight/theme.tsx';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useId } from 'react';
import { colors } from './index.tsx';

/** 与饮食记录一致的无照片 / 照片读取失败占位。 */
export function MealPhotoPlaceholder({ style }: { style?: StyleProp<ViewStyle> }) {
  const id = `placeholder${useId().replace(/\W/g, '')}`;
  const { colors: theme } = useMoonlight();
  return <View style={[styles.placeholder, style]}><Svg width="100%" height="100%" style={StyleSheet.absoluteFill} accessible={process.env.EXPO_OS === 'web' ? undefined : false}><Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#E4EFFC" /><Stop offset="1" stopColor="#F4F8FD" /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#${id})`} /></Svg><View style={{ zIndex: 1 }}><Icon name="meal" color={theme.muted} size={22} /></View></View>;
}

const styles = StyleSheet.create({
  placeholder: { width: 56, height: 56, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
});
