import { StatusBar } from 'expo-status-bar';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import startup from '../../assets/brand/startup.json';

export function StartupFallback({ initError, onRetry }: { initError: string | null; onRetry: () => void }) {
  if (initError) return <View style={styles.center}>
    {Platform.OS === 'android' ? <StatusBar style="dark" /> : null}
    <Text style={styles.error}>本地数据库初始化失败，请重试。</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="重试初始化" style={styles.retry} onPress={onRetry}><Text>重试初始化</Text></Pressable>
  </View>;
  return <View style={styles.center} accessible accessibilityLabel="正在打开本地数据库">
    {Platform.OS === 'android' ? <StatusBar style="dark" /> : null}
    <Image testID="startup-art" source={require('../../assets/brand/splash-icon.png')} resizeMode="contain" fadeDuration={0} style={styles.artwork} accessible={false} />
  </View>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8, backgroundColor: startup.backgroundColor },
  artwork: { width: startup.imageWidth, height: startup.imageWidth },
  error: { color: '#9F303B' },
  retry: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1, borderRadius: 24 },
});
