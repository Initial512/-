/**
 * W1-03：月白共享组件（VISUAL_SPEC §5、§6、§12、§13）。整页框架、设置行、开关行、提示条、空状态、
 * 胶囊按钮、状态小标签、确认框。只用 ink / muted / outline / warning / error 与实底白卡与深色主按钮。
 *
 * F-02（W1-04）：整页分两段——可滚动内容区 + 独立占位的底部动作区（不是悬浮在内容上面），
 * 任何字号下内容的底边都在动作区上方。
 */
import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SurfaceIconButton, Surface, MoonlightScene } from './Surface.tsx';
import { colors as qingshi, radius as radii, FadeIn, rootTitleStyle, shadow, shadowFloat } from '../qingshi/index.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { useMoonlight } from './theme.tsx';
import { EdgeFade } from '../qingshi/premium/Motion.tsx';

export function useTextStyles() {
  const { colors } = useMoonlight();
  return {
    body: { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 },
    note: { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 },
    small: { color: colors.muted, fontSize: 13, lineHeight: 18 },
    title: { color: colors.ink, fontSize: 24, lineHeight: 32, fontWeight: '700' as const },
    big: { color: colors.ink, fontSize: 36, lineHeight: 46, fontWeight: '700' as const, textAlign: 'center' as const },
  };
}

/** 整页：返回钮 + 粗体标题；内容滚动；底部动作区独立占位。 */
export function PageScaffold({ title, onBack, backLabel = '返回上一页', right, footer, children, hideBack = false, rootTitle = false, compactFooter = false, onContentEntered }: {
  title: string; onBack?: () => void; backLabel?: string; right?: ReactNode; footer?: ReactNode; children: ReactNode; hideBack?: boolean; rootTitle?: boolean;
  /** 底部还有导航栏时用：上下各 8，不再叠加系统底部安全区。 */
  compactFooter?: boolean;
  /** 启用滚动内容的入场动效，并在结束后调用。 */
  onContentEntered?: () => void;
}) {
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const t = useTextStyles();
  const side = width < 360 ? 16 : 24;
  const content = <ScrollView style={s.flex} contentContainerStyle={[s.content, { paddingHorizontal: side, paddingBottom: footer ? 16 : inset.bottom + 24 }]}
    keyboardShouldPersistTaps="handled">
    {children}
  </ScrollView>;
  return <MoonlightScene>
    <View style={{ flex: 1, paddingTop: inset.top }}>
      <View style={[s.header, { paddingHorizontal: rootTitle ? 20 : side, ...(rootTitle ? { paddingTop: 8, paddingBottom: 4, minHeight: 52 } : {}) }]}>
        {!hideBack && onBack ? <SurfaceIconButton icon="back" label={backLabel} onPress={onBack} /> : null}
        <Text accessibilityRole="header" style={[t.title, rootTitle && rootTitleStyle, s.flex]}>{title}</Text>
        {right}
      </View>
      {onContentEntered ? <FadeIn style={s.flex} onEntered={onContentEntered}>{content}</FadeIn> : content}
      {footer ? <View style={[s.footer, { paddingHorizontal: side, paddingBottom: compactFooter ? 8 : inset.bottom + 16 }, compactFooter && { paddingTop: 8 }]}><EdgeFade style={{ top: -18 }} />{footer}</View> : null}
    </View>
  </MoonlightScene>;
}

/** 列表面板：与首页营养卡同一套白卡（18 圆角、1px 卡片边、柔影），行在里面用细线分开。 */
export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <Surface radius={radii.card} style={[s.panel, style]}>{children}</Surface>;
}

export function SectionTitle({ children }: { children: string }) {
  const t = useTextStyles();
  return <Text accessibilityRole="header" style={[t.note, { marginTop: 8 }]}>{children}</Text>;
}

/** 设置行：行高 56（带图标 60）；右侧状态字 + ›；危险行用错误色。 */
export function SettingsRow({ label, detail, value, icon, onPress, danger = false, last = false, hint, disabled = false }: {
  label: string; detail?: string | null; value?: string | null; icon?: IconName; onPress?: () => void; danger?: boolean; last?: boolean; hint?: string; disabled?: boolean;
}) {
  const { colors } = useMoonlight();
  const t = useTextStyles();
  const tint = danger ? colors.error : icon === 'shield' || icon === 'document' ? '#32B982' : icon === 'calendar' || icon === 'details' ? '#9B77E7' : '#417FE8';
  const content = <>
    {icon ? <View style={[s.rowIcon, { backgroundColor: `${tint}1A` }]}><Icon name={icon} color={tint} size={20} /></View> : null}
    <View style={s.flex}>
      <Text style={[t.body, { color: danger ? colors.error : colors.ink }]}>{label}</Text>
      {detail ? <Text style={t.note}>{detail}</Text> : null}
    </View>
    {value ? <Text style={[t.note, { maxWidth: '45%', textAlign: 'right' }]}>{value}</Text> : null}
    {onPress ? <Icon name="chevron" color={tint} size={20} /> : null}
  </>;
  const style = [s.row, { minHeight: icon ? 60 : 56, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderColor: colors.rule }];
  if (!onPress) return <View accessible accessibilityLabel={[label, detail, value].filter(Boolean).join('，')} style={style}>{content}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={[label, value].filter(Boolean).join('，')} accessibilityHint={hint}
    accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [...style, { opacity: disabled ? 0.45 : 1, backgroundColor: pressed ? colors.pressed : 'transparent' }]}>{content}</Pressable>;
}

/** 提示条：粗体写结论，后面写原因；警示为浅暖色底 + 警示色图标。 */
export function Callout({ title, body, tone = 'normal', icon }: { title?: string; body?: string | null; tone?: 'normal' | 'warn' | 'error'; icon?: IconName }) {
  const { colors } = useMoonlight();
  const t = useTextStyles();
  const accent = tone === 'warn' ? colors.warning : tone === 'error' ? colors.error : colors.ink;
  const bg = tone === 'normal' ? colors.tint : '#FFF8EC';
  return <View accessible accessibilityRole={tone === 'normal' ? undefined : 'alert'} style={[s.callout, { backgroundColor: bg, borderColor: tone === 'normal' ? colors.edge : accent }]}>
    {icon || tone !== 'normal' ? <Icon name={icon ?? 'warning'} color={accent} size={20} /> : null}
    <Text style={[t.note, s.flex, { color: colors.ink }]}>{title ? <Text style={{ fontWeight: '600' }}>{title}</Text> : null}{title && body ? ' ' : ''}{body}</Text>
  </View>;
}

/** 空状态：一句话 + 一个动作。 */
export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  const { colors } = useMoonlight();
  const t = useTextStyles();
  return <View style={s.empty}>
    <View style={s.emptyIcon}><Icon name={icon} color={colors.muted} size={26} /></View>
    <Text style={[t.title, { fontSize: 17, lineHeight: 24, textAlign: 'center' }]}>{title}</Text>
    {body ? <Text style={[t.note, { textAlign: 'center' }]}>{body}</Text> : null}
    {action}
  </View>;
}

/**
 * 胶囊按钮：主（深色实底）/ 次（白底 + 控件描边）/ 危险（淡红底红字）/ 破坏性确认（红色实底，只给确认框的最终删除）/ 文字。
 * 主、次、危险同为 52 高的完整胶囊，并排时高度和圆角对齐。不可用默认降低不透明度，读屏报「不可用」。
 */
export function PillButton({ label, onPress, variant = 'secondary', disabled = false, busy = false, hint, icon, disabledOpacity = 0.45, style, numberOfLines }: {
  label: string; onPress: () => void; variant?: 'brand' | 'primary' | 'secondary' | 'danger' | 'destructive' | 'text'; disabled?: boolean; busy?: boolean; hint?: string; icon?: IconName; disabledOpacity?: number;
  style?: StyleProp<ViewStyle>; numberOfLines?: number;
}) {
  const { colors } = useMoonlight();
  const off = disabled || busy;
  const brand = variant === 'brand';
  const solid = variant === 'primary' || variant === 'destructive';
  // brand 只给欢迎 / 登录 / 注册：墨蓝实底、56 高、带一层柔影，和建档页主按钮同色同高；不可用时退成浅灰底灰字，不再是发闷的灰蓝。
  const color = brand ? (disabled ? '#8796A8' : qingshi.surface)
    : solid ? '#FFFFFF' : variant === 'danger' ? colors.error : variant === 'text' ? qingshi.action : colors.ink;
  const base: ViewStyle = brand ? { minHeight: 56, borderRadius: radii.pill }
    : variant === 'primary' ? { minHeight: 52, borderRadius: 26, borderWidth: 1, borderColor: colors.ink, backgroundColor: colors.ink }
    : variant === 'destructive' ? { minHeight: 52, borderRadius: 26, borderWidth: 1, borderColor: colors.error, backgroundColor: colors.error }
      : variant === 'text' ? { minHeight: 48 }
        : variant === 'danger' ? { minHeight: 52, borderRadius: 26, borderWidth: 1, borderColor: qingshi.dangerTint, backgroundColor: qingshi.dangerTint }
          : { minHeight: 52, borderRadius: 26, borderWidth: 1, borderColor: qingshi.control, backgroundColor: colors.surface };
  const pressedFill = variant === 'primary' ? '#283B58' : variant === 'destructive' ? '#9C333A' : variant === 'danger' ? '#F6DEE0' : colors.pressed;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled: off, busy }}
    disabled={off} onPress={onPress}
    style={({ pressed }) => [s.pill, base, style, brand
      ? disabled ? { backgroundColor: '#E3E9F0' } : { backgroundColor: pressed || busy ? '#2A3B57' : qingshi.text, boxShadow: brandShadow, transform: [{ scale: pressed ? 0.985 : 1 }] }
      : [{ opacity: off ? disabledOpacity : 1 }, pressed && { backgroundColor: pressedFill }]]}>
    {busy ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} color={color} size={20} /> : null}
    <Text numberOfLines={numberOfLines} ellipsizeMode="tail" style={{ color, fontSize: variant === 'text' ? 15 : 16, lineHeight: 22, fontWeight: variant === 'secondary' ? '500' : '600', letterSpacing: brand ? 1 : undefined, textAlign: 'center', flexShrink: 1 }}>{label}</Text>
  </Pressable>;
}

/** 状态小标签：已验证（白底深色描边 + 勾）/ 未验证（浅暖色底 + 三角）。 */
export function StatusTag({ label, tone }: { label: string; tone: 'ok' | 'warn' }) {
  const { colors } = useMoonlight();
  return <View style={[s.tag, tone === 'ok' ? { borderColor: colors.ink, backgroundColor: colors.tint } : { borderColor: colors.warning, backgroundColor: '#FFF8EC' }]}>
    <Icon name={tone === 'ok' ? 'check' : 'warning'} color={tone === 'ok' ? colors.ink : colors.warning} size={16} />
    <Text style={{ color: tone === 'ok' ? colors.ink : colors.warning, fontSize: 13, lineHeight: 18 }}>{label}</Text>
  </View>;
}

/** 确认框：不透明、取消在左；返回键 = 取消（进行中不能关）。 */
export function ConfirmDialog({ visible, title, paragraphs, cancelLabel, confirmLabel, onCancel, onConfirm, destructive = false, busy = false, input, error, compact = false }: {
  visible: boolean; title: string; paragraphs: (string | null | false | undefined)[]; cancelLabel: string; confirmLabel: string;
  onCancel: () => void; onConfirm: () => void; destructive?: boolean; busy?: boolean; input?: ReactNode; error?: string | null; compact?: boolean;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const t = useTextStyles();
  const buttonSlot = compact ? s.compactDialogButton : s.dialogButton;
  const buttonStyle = compact ? s.compactDialogPill : undefined;
  return <Modal transparent visible={visible} statusBarTranslucent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={() => { if (!busy) onCancel(); }}>
    <View style={[s.scrim]}>
      <View accessibilityViewIsModal style={[s.dialog, { backgroundColor: '#FFFFFF' }]}>
        <ScrollView style={compact ? s.compactDialogContent : undefined} contentContainerStyle={{ gap: 12 }}>
          <Text accessibilityRole="header" style={[t.title, { fontSize: 20, lineHeight: 28, letterSpacing: -0.3 }]}>{title}</Text>
          {paragraphs.filter((p): p is string => !!p).map((p, i) => <Text key={i} style={t.body}>{p}</Text>)}
          {input}
          {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[t.body, { color: colors.error }]}>{error}</Text> : null}
        </ScrollView>
        <View style={[s.dialogActions, compact && s.compactDialogActions]}>
          <View style={buttonSlot}><PillButton label={cancelLabel} onPress={onCancel} disabled={busy} style={buttonStyle} /></View>
          <View style={buttonSlot}><PillButton label={confirmLabel} onPress={onConfirm} busy={busy} variant={destructive ? 'destructive' : 'primary'} style={buttonStyle} /></View>
        </View>
      </View>
    </View>
  </Modal>;
}

const brandShadow = '0px 1px 2px rgba(23,36,59,0.10), 0px 10px 24px rgba(23,36,59,0.18)';
const s = StyleSheet.create({
  flex: { flex: 1 },
  header: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  content: { gap: 12, paddingTop: 8 },
  footer: { gap: 12, paddingTop: 12 },
  panel: { paddingHorizontal: 16, borderWidth: 1, borderColor: qingshi.cardEdge, boxShadow: shadow },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  callout: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 14, borderRadius: 18, borderWidth: 1 },
  empty: { alignItems: 'center', gap: 10, padding: 24, backgroundColor: qingshi.surface, borderRadius: radii.card, borderWidth: 1, borderColor: qingshi.cardEdge, boxShadow: shadow },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: qingshi.surfaceRaised, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 10 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 30, borderRadius: 15, borderWidth: 1, paddingHorizontal: 10, alignSelf: 'flex-start' },
  scrim: { flex: 1, backgroundColor: 'rgba(12,18,36,0.34)', justifyContent: 'center', paddingHorizontal: 16 },
  dialog: { borderRadius: 24, padding: 24, gap: 24, maxHeight: '86%', boxShadow: shadowFloat },
  dialogActions: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  // 2 倍字体时两个按钮放不下就换行，取消仍在前面
  dialogButton: { flexGrow: 1, flexBasis: 140 },
  compactDialogContent: { flexGrow: 0 },
  compactDialogActions: { flexWrap: 'nowrap' },
  compactDialogButton: { flex: 1, minWidth: 0 },
  compactDialogPill: { flexGrow: 1, paddingHorizontal: 12 },
});
