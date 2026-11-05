import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '../index.tsx';

/**
 * 空状态的线稿沿用 Icon.tsx 的 1.8 线宽，只用描边，不填充色块。
 * 出现条件应保持「确实没有任何记录」，不要把加载失败画成空状态。
 */
export function EmptyState({ title, body, actionLabel, onAction, size = 132 }: {
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
  size?: number;
}) {
  return <View style={s.wrap}>
    <Svg width={size} height={size} viewBox="0 0 120 120" fill="none" accessible={false}>
      <Circle cx="60" cy="60" r="44" stroke="#DFE8F3" strokeWidth="1.9" />
      <Circle cx="60" cy="60" r="34" stroke="#BFD0E2" strokeWidth="1.9" strokeDasharray="4 6" strokeLinecap="round" />
      <Circle cx="60" cy="60" r="10.5" stroke={colors.blue} strokeOpacity="0.28" strokeWidth="1.6" />
      <Path d="M60 54.5v11M54.5 60h11" stroke={colors.blue} strokeWidth="1.8" strokeLinecap="round" />
      <Circle cx="30" cy="38" r="1.8" fill="#D5DEE9" />
      <Circle cx="93" cy="80" r="1.8" fill="#D5DEE9" />
      <Circle cx="82" cy="30" r="1.2" fill="#D5DEE9" />
    </Svg>
    <Text accessibilityRole="header" style={s.title}>{title}</Text>
    {body ? <Text style={s.body}>{body}</Text> : null}
    {actionLabel && onAction ? <Pressable accessibilityRole="button" onPress={onAction}
      style={({ pressed }) => [s.action, pressed && s.pressed]}>
      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" accessible={false}>
        <Path d="M12 5v14M5 12h14" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </Svg>
      <Text style={s.actionText}>{actionLabel}</Text>
    </Pressable> : null}
  </View>;
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: 26, paddingHorizontal: 20 },
  title: { fontSize: 15.5, lineHeight: 22, color: colors.text, fontWeight: '700', marginTop: 10 },
  body: { fontSize: 13, lineHeight: 20, color: colors.muted, marginTop: 5, textAlign: 'center', maxWidth: 260 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, paddingHorizontal: 18, borderRadius: 999, backgroundColor: colors.text, marginTop: 18, minWidth: 132, justifyContent: 'center' },
  pressed: { opacity: 0.86 },
  actionText: { fontSize: 13.5, lineHeight: 18, color: '#FFFFFF', fontWeight: '700' },
});
