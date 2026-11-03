import { Image, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import startup from '../../assets/brand/startup.json';

/** Same artwork and bounds as the native splash; no additional delay or animation. */
export function AndroidStartupScreen() {
  return <View style={styles.screen} accessible accessibilityLabel="正在打开本地数据库">
    <StatusBar style="dark" />
    <Image testID="android-startup-art" source={require('../../assets/brand/foreground.png')} resizeMode="contain" style={styles.image} accessible={false} />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: startup.backgroundColor },
  image: { width: startup.imageWidth, height: startup.imageWidth },
});
