import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Keyboard, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { recipeById } from '../../domain/recipes/catalog.ts';
import { MAX_QUESTION_CHARS } from '../../domain/recipes/recommendation.ts';
import { AiOrb, aiOrbShadow } from '../../ui/moonlight/AiOrb.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { shouldDismissSheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { useOptionalBackInterceptor } from '../../ui/navigation/BackContext.tsx';
import { FadeIn, colors, radius } from '../../ui/qingshi/index.tsx';
import { ThinkingWave } from '../../ui/qingshi/premium/Motion.tsx';
import { RECIPE_NO_KEY_TEXT } from './assistantCopy.ts';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';
import type { RemoteRecipeCatalog } from '../../application/deps.ts';
import type { RecipeSession } from './useRecipeSession.ts';

/** 收起时是一颗 56 的光球；展开后同一个胶囊横向拉满，光球缩到 40 留在最左边。 */
export const ASSISTANT_BAR = 56;
export const ASSISTANT_MARGIN = 16;
const ORB_INSIDE = 40;
const PANEL_MAX_HEIGHT = 0.6;
const INPUT_FONT_SIZE = 16;
const INPUT_MIN_LINE_HEIGHT = 24;

function AssistantBubble({ text, label, children }: { text: string; label?: string; children?: ReactNode }) {
  return <View style={s.assistantRow}>
    <View testID="recipe-assistant-avatar" pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <AiOrb size={30} shadow={false} />
    </View>
    <View style={s.assistantBody}>
      <View testID="recipe-assistant-bubble" style={s.assistantBubble}>
        <Text accessibilityLabel={label} style={s.reply}>{text}</Text>
      </View>
      {children}
    </View>
  </View>;
}

/** 回答逐字出现；animate=false（如从详情返回后重建）时直接显示全文。全文显示完才出现 children（推荐卡）。 */
function StreamedReply({ text, animate, children }: { text: string; animate: boolean; children: ReactNode }) {
  const { reduceMotion } = useMoonlight();
  const [count, setCount] = useState(animate && !reduceMotion ? 0 : text.length);
  useEffect(() => {
    if (count >= text.length) return;
    const timer = setTimeout(() => setCount(n => Math.min(text.length, n + 2)), 30);
    return () => clearTimeout(timer);
  }, [count, text.length]);
  const done = count >= text.length;
  return <AssistantBubble text={text.slice(0, count)} label={text}>
    {done ? animate ? <FadeIn>{children}</FadeIn> : children : null}
  </AssistantBubble>;
}

/**
 * 食谱页底部的 AI 入口：一颗居中的光球，点一下横向展开成输入框（光球留在左端），不带标题和示例问法。
 * 发出第一条后出现对话区，从顶部把手下拉即可收起。点卡片外先收键盘，再收起面板。
 */
export function RecipeAssistantDock({ session, hasKey, managed, catalog, onOpenRecipe, onOpenKey }: {
  session: RecipeSession; hasKey: boolean; managed?: boolean; onOpenRecipe: (id: string) => void; onOpenKey: () => void;
  catalog?: RemoteRecipeCatalog;
}) {
  const { panelOpen, draft, setDraft, messages, sending, send, openPanel, collapsePanel, invalidatePanel, finishClose, cancelRecovery } = session;
  const isManaged = managed ?? !!catalog;
  const inset = useSafeAreaInsets();
  const { reduceMotion } = useMoonlight();
  const { width, height, fontScale } = useWindowDimensions();
  const inputMinHeight = Math.max(36, Math.ceil(INPUT_MIN_LINE_HEIGHT * fontScale));
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const inputFocused = useRef(false);
  // 浏览器按下外部区域时可能先使输入框失焦，记住点击开始时的焦点。
  const inputWasFocusedOnPointerDown = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView> | null>(null);
  // 宽度是布局属性，只能走 JS 驱动；拖动和淡出放在外面一层，走原生驱动。
  const [expand] = useState(() => new Animated.Value(panelOpen ? 1 : 0));
  const [drag] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  const [closing, setClosing] = useState(false);
  // 重新打开时直接显示已有回复，只播放新收到的回复。
  const latestMessage = messages[messages.length - 1]?.key ?? 0;
  const [seen, setSeen] = useState(latestMessage);
  const hasConversation = messages.length > 0 || sending;
  const showsPanel = panelOpen && (hasConversation || !hasKey);
  const canSend = hasKey && !closing && !sending && draft.trim().length > 0;
  const submit = () => { if (!canSend) return; void send(draft); setDraft(''); };

  const open = () => {
    inputFocused.current = false;
    inputWasFocusedOnPointerDown.current = false;
    expand.stopAnimation();
    drag.stopAnimation();
    fade.stopAnimation();
    setClosing(false);
    setSeen(latestMessage);
    openPanel();
  };

  const mounted = useRef(false);
  const prevOpen = useRef(panelOpen);
  const wasShowingPanel = useRef(showsPanel);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      prevOpen.current = panelOpen;
      wasShowingPanel.current = showsPanel;
      return;
    }
    if (prevOpen.current === panelOpen) {
      wasShowingPanel.current = showsPanel;
      return;
    }
    prevOpen.current = panelOpen;
    expand.stopAnimation();
    drag.stopAnimation();
    fade.stopAnimation();

    if (panelOpen) {
      wasShowingPanel.current = showsPanel;
      if (reduceMotion) {
        expand.setValue(1);
        drag.setValue(0);
        fade.setValue(1);
        return;
      }
      if (showsPanel) {
        // 带消息区的面板直接按全宽底部浮起，避免从 56dp 拉宽时文字反复折行导致向上弹跳与变形。
        expand.setValue(1);
        drag.setValue(24);
        fade.setValue(0);
        const anim = Animated.parallel([
          Animated.timing(drag, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(fade, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]);
        anim.start();
        return () => anim.stop();
      }
      drag.setValue(0);
      fade.setValue(1);
      const anim = Animated.timing(expand, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: false });
      anim.start();
      return () => anim.stop();
    }

    const closedFromPanel = wasShowingPanel.current;
    wasShowingPanel.current = false;
    if (reduceMotion) {
      expand.setValue(0);
      drag.setValue(0);
      fade.setValue(1);
      return;
    }
    if (closedFromPanel) {
      expand.setValue(0);
      drag.setValue(0);
      fade.setValue(0);
      const anim = Animated.timing(fade, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true });
      anim.start();
      return () => anim.stop();
    }
    drag.setValue(0);
    fade.setValue(1);
    const anim = Animated.timing(expand, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [panelOpen, showsPanel, reduceMotion, expand, drag, fade]);

  useEffect(() => () => {
    expand.stopAnimation();
    drag.stopAnimation();
    fade.stopAnimation();
    finishClose();
  }, [drag, expand, fade, finishClose]);

  const collapseComposer = useCallback(() => {
    Keyboard.dismiss();
    collapsePanel();
  }, [collapsePanel]);

  /** 整张卡滑下去并淡出，光球在原位淡入。 */
  const slideAway = useCallback(() => {
    if (closing) return;
    Keyboard.dismiss();
    if (reduceMotion) {
      collapsePanel();
      return;
    }
    expand.stopAnimation();
    drag.stopAnimation();
    fade.stopAnimation();
    setClosing(true);
    const generation = invalidatePanel();
    Animated.parallel([
      Animated.timing(drag, { toValue: 200, duration: 190, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: 190, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finishClose(generation)) return;
      setClosing(false);
      if (!finished) {
        drag.setValue(0);
        fade.setValue(1);
      }
    });
  }, [closing, collapsePanel, drag, expand, fade, finishClose, invalidatePanel, reduceMotion]);
  const dismissPanel = hasConversation ? slideAway : collapseComposer;
  useOptionalBackInterceptor(panelOpen, dismissPanel);

  const dismissFromBackdrop = () => {
    const inputWasFocused = inputFocused.current || inputWasFocusedOnPointerDown.current;
    inputWasFocusedOnPointerDown.current = false;
    if (inputWasFocused) {
      inputFocused.current = false;
      Keyboard.dismiss();
      return;
    }
    dismissPanel();
  };

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => !closing && g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (shouldDismissSheet(g.dy, g.vy)) { slideAway(); return; }
      if (reduceMotion) { drag.setValue(0); return; }
      Animated.spring(drag, { toValue: 0, speed: 20, bounciness: 4, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => drag.setValue(0),
  }), [closing, drag, reduceMotion, slideAway]);

  const full = Math.max(ASSISTANT_BAR, width - inset.left - inset.right - ASSISTANT_MARGIN * 2);
  const keyButton = <PillButton variant="text" style={s.chatAction} label={isManaged ? '登录轻食记' : '去设置 AI 密钥'} onPress={onOpenKey} />;

  return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, s.dock, { paddingLeft: inset.left + ASSISTANT_MARGIN, paddingRight: inset.right + ASSISTANT_MARGIN }]}>
    {panelOpen ? <Pressable accessibilityRole="button" accessibilityLabel={hasConversation ? '关闭 AI 对话' : '关闭 AI 输入框'}
      onPointerDown={() => { inputWasFocusedOnPointerDown.current = inputFocused.current; }}
      onPointerCancel={() => { inputWasFocusedOnPointerDown.current = false; }}
      onPress={dismissFromBackdrop} style={StyleSheet.absoluteFill} /> : null}
    <Animated.View pointerEvents="box-none" style={[s.lift, { opacity: fade, transform: [{ translateY: drag }] }]}>
      <Animated.View testID="recipe-assistant-card" style={[s.card,
        { maxHeight: Math.round(height * PANEL_MAX_HEIGHT), width: expand.interpolate({ inputRange: [0, 1], outputRange: [ASSISTANT_BAR, full] }) }]}>
        {showsPanel ? <View style={[s.panelWrap, { width: full }]}>
          {hasConversation ? <View testID="recipe-assistant-handle" {...pan.panHandlers} style={s.handleStrip}>
            <Pressable accessibilityRole="button" accessibilityLabel="收起 AI 对话" onPress={slideAway} style={s.handleButton}>
              <View style={s.handle} />
            </Pressable>
          </View> : null}
          <ScrollView ref={scroll} testID="recipe-assistant-chat" showsVerticalScrollIndicator={false} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled"
            style={s.chat} contentContainerStyle={s.chatContent}
            onLayout={() => scroll.current?.scrollToEnd({ animated: false })}
            onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
            {!hasKey ? <AssistantBubble text={isManaged ? '登录轻食记后可使用 AI 食谱推荐。' : RECIPE_NO_KEY_TEXT}>{keyButton}</AssistantBubble> : null}
            {messages.map(message => {
              if (message.role === 'user') return <View key={message.key} testID="recipe-user-bubble" style={s.userBubble}><Text style={s.userText}>{message.text}</Text></View>;
              if (message.role === 'notice') {
                const { operationId } = message;
                const showAccessAction = (isManaged ? !!message.needsLogin : message.action === 'aiKey') && hasKey;
                return <AssistantBubble key={message.key} text={message.text}>
                  {showAccessAction ? keyButton : null}
                  {operationId ? <PillButton variant="text" style={s.chatAction} label="停止查询这条推荐" onPress={() => cancelRecovery(operationId)} /> : null}
                </AssistantBubble>;
              }
              return <StreamedReply key={message.key} text={message.reply} animate={message.key > seen}>
                  {message.picks.length ? <View style={s.picks}>{message.picks.map((pick, i) => {
                    const remote = catalog?.peek(pick.id);
                    const recipe = catalog ? remote : recipeById(pick.id);
                    if (!recipe) return null;
                    return <Pressable key={pick.id} accessibilityRole="button" accessibilityLabel={`${recipe.name}，${pick.reason}`} accessibilityHint="打开完整做法"
                      onPress={() => onOpenRecipe(recipe.id)} style={({ pressed }) => [s.pick, i > 0 && s.pickLine, pressed && s.pressed]}>
                      <Image source={catalog && remote ? { uri: catalog.cover(remote) } : RECIPE_COVERS[recipe.id]} resizeMethod="resize" style={s.pickCover} accessible={false} />
                      <View style={s.pickBody}><Text numberOfLines={1} style={s.pickName}>{recipe.name}</Text><Text style={s.pickReason}>{pick.reason}</Text></View>
                      <Icon name="chevron" size={16} color={colors.disabled} />
                    </Pressable>;
                  })}</View> : null}
              </StreamedReply>;
            })}
            {sending ? <View accessible accessibilityRole="progressbar" accessibilityLabel="正在等待 AI 回复" style={s.waiting}>
              <ThinkingWave /><Text style={s.waitingText}>正在思考…</Text>
            </View> : null}
          </ScrollView>
          <View style={s.rule} />
        </View> : null}
        <View style={s.bar}>
          <Pressable accessibilityRole="button" accessibilityLabel="AI 推荐食谱" accessibilityHint={hasConversation ? '恢复 AI 对话' : '展开输入框，用一句话描述需求'} disabled={panelOpen} onPress={open}
            accessibilityElementsHidden={panelOpen} importantForAccessibility={panelOpen ? 'no-hide-descendants' : 'auto'} style={s.orb}>
            {({ pressed }) => <Animated.View style={{ transform: [{ scale: expand.interpolate({ inputRange: [0, 1], outputRange: [1, ORB_INSIDE / ASSISTANT_BAR] }) }] }}>
              <AiOrb size={ASSISTANT_BAR} shadow={false} blink={!panelOpen} pressed={pressed} />
            </Animated.View>}
          </Pressable>
          {/* 输入区从一开始就是展开后的宽度，被卡片裁掉露不出来的部分：宽度变化时文字不重排，卡片只横向变宽、高度不动。 */}
          {panelOpen ? <Animated.View style={[s.field, { width: full - ASSISTANT_BAR, opacity: expand }]}>
            <Pressable accessible={false} disabled={!hasKey || closing} onPress={() => inputRef.current?.focus()} style={[s.inputSlot, { minHeight: inputMinHeight }]}>
              {/* Android 保留原生字体度量，并用顶部内边距补偿字形在行框中偏上的位置。 */}
              <TextInput ref={inputRef} testID="recipe-assistant-input" value={draft} onChangeText={setDraft} editable={hasKey && !closing} multiline
                numberOfLines={Platform.OS === 'web' ? 1 : undefined}
                maxLength={MAX_QUESTION_CHARS} onFocus={() => { inputFocused.current = true; }} onBlur={() => { inputFocused.current = false; }}
                placeholder={hasKey ? '想吃什么？来问问我吧！' : isManaged ? '登录后可用' : '配置 AI 密钥后可用'}
                placeholderTextColor={colors.muted}
                accessibilityLabel="向 AI 描述你的需求" underlineColorAndroid="transparent" selectionColor={colors.blue}
                textAlignVertical="center"
                style={[s.input, { maxHeight: Math.max(112, inputMinHeight) },
                  Platform.OS === 'android' && { minHeight: inputMinHeight, paddingTop: Math.round(5 * fontScale) }]} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="发送" accessibilityState={{ disabled: !canSend, busy: sending }} hitSlop={6}
              disabled={!canSend} onPress={submit} style={({ pressed }) => [s.send, pressed && s.pressed]}>
              {canSend || sending ? <AiOrb size={36} shadow={false} solid>{sending ? <ActivityIndicator size="small" color={colors.surface} />
                : <Icon name="arrowUp" size={18} strokeWidth={2.4} color={colors.surface} />}</AiOrb>
                : <View style={s.sendOff}><Icon name="arrowUp" size={18} strokeWidth={2.4} color={colors.surface} /></View>}
            </Pressable>
          </Animated.View> : null}
        </View>
      </Animated.View>
    </Animated.View>
  </View>;
}

const s = StyleSheet.create({
  dock: { justifyContent: 'flex-end', paddingTop: 8, paddingBottom: ASSISTANT_MARGIN },
  lift: { width: '100%', maxHeight: '100%', alignItems: 'center' },
  // 光球、输入框、对话面板是同一张白卡：圆角固定 28，收起时正好是一个圆。
  // 不描边：收起时卡片和光球是同一个 56 的圆，圆外不能多出一圈。
  card: { flexShrink: 1, borderRadius: ASSISTANT_BAR / 2, backgroundColor: colors.surface, overflow: 'hidden', boxShadow: aiOrbShadow },
  panelWrap: { flexShrink: 1, minHeight: 0 },
  handleStrip: { height: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  handleButton: { width: 64, height: '100%', alignItems: 'center', justifyContent: 'center' },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D5DDE7' },
  chat: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  chatContent: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 20 },
  rule: { height: StyleSheet.hairlineWidth, flexShrink: 0, backgroundColor: colors.control },
  // 输入栏：单行时总高 56，多行最多长到约 5 行；光球和发送钮贴底对齐。
  bar: { flexDirection: 'row', alignItems: 'flex-end', minHeight: ASSISTANT_BAR, flexShrink: 0 },
  orb: { width: ASSISTANT_BAR, height: ASSISTANT_BAR },
  field: { flexDirection: 'row', alignItems: 'flex-end', paddingVertical: 10, paddingRight: 10 },
  inputSlot: { flex: 1, minWidth: 0, justifyContent: 'center' },
  input: { width: '100%', margin: 0, padding: 0, paddingVertical: 0, paddingTop: 0, paddingBottom: 0, includeFontPadding: true, color: colors.text, fontSize: INPUT_FONT_SIZE, textAlignVertical: 'center', outlineStyle: 'solid', outlineWidth: 0 },
  send: { width: 36, height: 36, marginLeft: 8 },
  sendOff: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.control, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  assistantRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  assistantBody: { flex: 1, minWidth: 0, gap: 8 },
  assistantBubble: { alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: '#EDF3F8', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, borderTopLeftRadius: 6 },
  chatAction: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 10, marginTop: -4 },
  userBubble: { alignSelf: 'flex-end', maxWidth: '84%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderBottomRightRadius: 6, backgroundColor: colors.mistBlue },
  userText: { color: colors.surface, fontSize: 15, lineHeight: 22 },
  reply: { color: colors.text, fontSize: 15, lineHeight: 24 },
  // 推荐卡合成一张卡分行，和 App 里列表的写法一致。
  picks: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.cardEdge, backgroundColor: colors.surface, overflow: 'hidden' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 8, paddingRight: 14 },
  pickLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.control },
  pickCover: { width: 56, height: 56 },
  pickBody: { flex: 1, gap: 2 },
  pickName: { color: colors.text, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  pickReason: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  waitingText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
});
