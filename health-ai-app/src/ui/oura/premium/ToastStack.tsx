import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../index.tsx';
import { useMoonlight } from '../../moonlight/theme.tsx';

export type ToastItem = { id: string; message: string; actionLabel?: string };

const ROW = 47;
const DEPTH = 10;
const INSET = 13;
const MAX_VISIBLE = 3;

/**
 * 底部可撤销提示。toasts[0] 是最新一条；只露出三层，更早的靠 onExpire 移除。
 * 是否自动消失由调用方传 duration 决定（0 表示不自动消失，交给用户操作）。
 */
export function ToastStack({ toasts, onAction, onExpire, duration = 4400, bottom = 0 }: {
  toasts: readonly ToastItem[];
  onAction?: (id: string) => void;
  onExpire?: (id: string) => void;
  duration?: number;
  bottom?: number;
}) {
  const visible = toasts.slice(0, MAX_VISIBLE);
  const height = ROW + Math.max(0, visible.length - 1) * DEPTH;
  return <View pointerEvents="box-none" style={[s.host, { bottom: bottom + 12 }]}>
    <View pointerEvents="box-none" style={{ height, width: '100%' }}>
      {visible.map((item, index) => <ToastRow key={item.id} item={item} index={index}
        onAction={onAction} onExpire={duration > 0 ? onExpire : undefined} duration={duration} />)}
    </View>
  </View>;
}

function ToastRow({ item, index, onAction, onExpire, duration }: {
  item: ToastItem; index: number; onAction?: (id: string) => void; onExpire?: (id: string) => void; duration: number;
}) {
  const { reduceMotion } = useMoonlight();
  const [enter] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const [drain] = useState(() => new Animated.Value(0));
  const front = index === 0;

  useEffect(() => {
    const entrance = Animated.timing(enter, { toValue: 1, duration: reduceMotion ? 0 : 240, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    entrance.start();
    return () => entrance.stop();
  }, [enter, reduceMotion]);

  useEffect(() => {
    if (!front || !onExpire) return;
    const run = Animated.timing(drain, { toValue: 1, duration: reduceMotion ? 0 : duration, easing: Easing.linear, useNativeDriver: false });
    run.start();
    const timer = setTimeout(() => onExpire(item.id), duration);
    return () => { run.stop(); clearTimeout(timer); };
  }, [drain, duration, front, item.id, onExpire, reduceMotion]);

  return <Animated.View pointerEvents={front ? 'box-none' : 'none'}
    style={[s.row, front ? s.front : s.back, {
      top: index * DEPTH,
      left: index * INSET,
      right: index * INSET,
      zIndex: MAX_VISIBLE - index,
      opacity: enter.interpolate({ inputRange: [0, 1], outputRange: [0, front ? 1 : index === 1 ? 0.72 : 0.4] }),
      transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
    }]}>
    <View style={s.line}>
      <Text numberOfLines={1} style={s.message}>{item.message}</Text>
      {front && item.actionLabel && onAction ? <Pressable accessibilityRole="button" hitSlop={10} onPress={() => onAction(item.id)}>
        <Text style={s.action}>{item.actionLabel}</Text>
      </Pressable> : null}
    </View>
    {front ? <View style={s.track}>
      <Animated.View style={[s.bar, { transform: [{ scaleX: drain.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }] }]} />
    </View> : null}
  </Animated.View>;
}

const s = StyleSheet.create({
  host: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  row: { position: 'absolute', height: ROW, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: 'rgba(23,36,59,0.06)', paddingHorizontal: 14, paddingVertical: 12, overflow: 'hidden' },
  front: { boxShadow: '0px 2px 6px rgba(16,24,40,0.05), 0px 12px 32px rgba(16,24,40,0.10)' },
  back: { backgroundColor: '#FBFDFF', borderColor: '#E6EDF6' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  message: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.text, fontWeight: '600' },
  action: { fontSize: 12.5, lineHeight: 18, color: colors.action, fontWeight: '700' },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: '#EDF2F8' },
  bar: { flex: 1, backgroundColor: '#CFE0F7', transformOrigin: 'left' },
});
