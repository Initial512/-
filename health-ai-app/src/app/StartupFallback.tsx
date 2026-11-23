import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import startup from '../../assets/brand/startup.json';
import { AndroidStartupScreen } from './AndroidStartupScreen.tsx';

export function StartupFallback({ initError, onRetry }: { initError: string | null; onRetry: () => void }) {
  if (initError) return <View style={styles.center}>
    {Platform.OS === 'android' ? <StatusBar style="dark" /> : null}
    <Text style={styles.error}>本地数据库初始化失败，请重试。</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="重试初始化" style={styles.retry} onPress={onRetry}><Text>重试初始化</Text></Pressable>
  </View>;
  return Platform.OS === 'android' ? <AndroidStartupScreen /> : <View style={styles.center}>
    <Image source={require('../../assets/brand/foreground.png')} resizeMode="contain" style={styles.artwork} accessible={false} />
    <Text accessibilityRole="header" style={styles.brand}>轻食记</Text>
    <Text style={styles.tagline}>拍一张照片，记下这一餐。</Text>
    <ActivityIndicator color="#17243B" />
  </View>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8, backgroundColor: startup.backgroundColor },
  artwork: { width: 112, height: 112, marginBottom: 8 },
  brand: { color: '#17243B', fontSize: 32, lineHeight: 42, fontWeight: '800' },
  tagline: { color: '#53647A', fontSize: 16, lineHeight: 24, marginBottom: 16 },
  error: { color: '#9F303B' },
  retry: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1, borderRadius: 24 },
});
