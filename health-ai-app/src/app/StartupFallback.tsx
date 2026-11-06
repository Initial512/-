import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import startup from '../../assets/brand/startup.json';
import { AndroidStartupScreen } from './AndroidStartupScreen.tsx';

export function StartupFallback({ initError, onRetry }: { initError: string | null; onRetry: () => void }) {
  if (initError) return <View style={styles.center}>
    {Platform.OS === 'android' ? <StatusBar style="dark" /> : null}
    <Text style={styles.error}>本地数据库初始化失败，请重试。</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="重试初始化" style={styles.retry} onPress={onRetry}><Text>重试初始化</Text></Pressable>
  </View>;
  return Platform.OS === 'android' ? <AndroidStartupScreen /> : <View style={styles.center}><ActivityIndicator /><Text>正在打开本地数据库…</Text></View>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8, backgroundColor: Platform.OS === 'android' ? startup.backgroundColor : undefined },
  error: { color: '#9F303B' },
  retry: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1, borderRadius: 24 },
});
