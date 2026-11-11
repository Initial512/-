import { useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { RECIPES, recipeById } from '../../domain/recipes/catalog.ts';
import { MAX_QUESTION_CHARS } from '../../domain/recipes/recommendation.ts';
import { AiOrb } from '../../ui/moonlight/AiOrb.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Callout, PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { colors, radius } from '../../ui/oura/index.tsx';
import { RECIPE_NO_KEY_TEXT, RECIPE_SUGGESTIONS } from './assistantCopy.ts';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';
import type { RecipeSession } from './useRecipeSession.ts';

/** 标题左侧的圆章：和食谱页右下角的 AI 光球同一个外观。 */
const Badge = () => <AiOrb size={40} shadow={false} />;

/**
 * AI 推荐面板：标题区（圆章 + 标题 + 一句说明）、对话区、底部输入栏（发送钮收在输入框里）。
 * 刚打开时对话区给几条示例问法，点一下只是填进输入框，发送仍由用户自己点。
 * 对话状态在 useRecipeSession 里：进详情再返回会恢复，关闭面板即清除。
 */
export function RecipeAssistantSheet({ session, hasKey, onOpenRecipe, onOpenKey }: {
  session: RecipeSession; hasKey: boolean; onOpenRecipe: (id: string) => void; onOpenKey: () => void;
}) {
  const { panelOpen, messages, sending, send, closePanel } = session;
  const input = useRef<ComponentRef<typeof TextInput> | null>(null);
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const canSend = hasKey && !sending && draft.trim().length > 0;
  const submit = () => { if (!canSend) return; void send(draft); setDraft(''); };
  const suggest = (text: string) => { setDraft(text); input.current?.focus(); };

  const composer = <View style={[s.composer, focused && s.composerOn, !hasKey && s.composerOff]}>
    <TextInput ref={input} testID="recipe-assistant-input" value={draft} onChangeText={setDraft} editable={hasKey} multiline maxLength={MAX_QUESTION_CHARS}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      placeholder={hasKey ? '描述想吃的，或手边有的食材' : '配置 AI 密钥后可用'} placeholderTextColor={colors.muted} accessibilityLabel="向 AI 描述你的需求"
      underlineColorAndroid="transparent" selectionColor={colors.blue} textAlignVertical="center" style={s.input} />
    <Pressable accessibilityRole="button" accessibilityLabel="发送" accessibilityState={{ disabled: !canSend, busy: sending }} hitSlop={6}
      disabled={!canSend} onPress={submit} style={({ pressed }) => [s.send, pressed && s.pressed]}>
      {canSend || sending ? <AiOrb size={36} shadow={false} solid>{sending ? <ActivityIndicator size="small" color={colors.surface} />
        : <Icon name="arrowUp" size={18} strokeWidth={2.4} color={colors.surface} />}</AiOrb>
        : <View style={s.sendOff}><Icon name="arrowUp" size={18} strokeWidth={2.4} color={colors.surface} /></View>}
    </Pressable>
  </View>;
  const keyButton = <PillButton label="去设置 AI 密钥" icon="key" onPress={onOpenKey} />;

  return <Sheet visible={panelOpen} title="AI 推荐食谱" subtitle={`从 ${RECIPES.length} 道食谱里帮你挑`} lead={<Badge />}
    onClose={closePanel} keyboardAware stickToEnd footer={composer}>
    {!hasKey ? <View style={s.block}><Callout tone="warn" icon="key" body={RECIPE_NO_KEY_TEXT} />{keyButton}</View>
      : !messages.length ? <View style={s.suggestions}>
        <Text style={s.suggestLabel}>试试这样问</Text>
        <View style={s.chips}>{RECIPE_SUGGESTIONS.map(text => <Pressable key={text} accessibilityRole="button" accessibilityLabel={`填入：${text}`}
          onPress={() => suggest(text)} style={({ pressed }) => [s.chip, pressed && s.pressed]}>
          <Text style={s.chipText}>{text}</Text>
        </Pressable>)}</View>
      </View> : null}
    {messages.map(message => {
      if (message.role === 'user') return <View key={message.key} style={s.userBubble}><Text style={s.userText}>{message.text}</Text></View>;
      if (message.role === 'notice') return <View key={message.key} style={s.block}><Callout tone="warn" body={message.text} />{message.action === 'aiKey' ? keyButton : null}</View>;
      return <View key={message.key} style={s.block}>
        <Text style={s.reply}>{message.reply}</Text>
        {message.picks.length ? <View style={s.picks}>{message.picks.map((pick, i) => {
          const recipe = recipeById(pick.id);
          if (!recipe) return null;
          return <Pressable key={pick.id} accessibilityRole="button" accessibilityLabel={`${recipe.name}，${pick.reason}`} accessibilityHint="打开完整做法"
            onPress={() => onOpenRecipe(recipe.id)} style={({ pressed }) => [s.pick, i > 0 && s.pickLine, pressed && s.pressed]}>
            <Image source={RECIPE_COVERS[recipe.id]} resizeMethod="resize" style={s.pickCover} accessible={false} />
            <View style={s.pickBody}><Text numberOfLines={1} style={s.pickName}>{recipe.name}</Text><Text style={s.pickReason}>{pick.reason}</Text></View>
            <Icon name="chevron" size={16} color={colors.disabled} />
          </Pressable>;
        })}</View> : null}
      </View>;
    })}
    {sending ? <View accessible accessibilityRole="progressbar" accessibilityLabel="正在等待 AI 回复" style={s.waiting}>
      <ActivityIndicator size="small" color={colors.muted} /><Text style={s.waitingText}>正在从食谱库里挑…</Text>
    </View> : null}
  </Sheet>;
}

const s = StyleSheet.create({
  // 输入栏：白底细边的胶囊，发送钮收在右侧；单行时总高 48，多行最多长到约 5 行。
  composer: { flexDirection: 'row', alignItems: 'flex-end', minHeight: 48, paddingLeft: 16, paddingRight: 6, paddingVertical: 6,
    borderRadius: 24, borderWidth: 1, borderColor: colors.control, backgroundColor: colors.surface },
  composerOn: { borderColor: 'rgba(65,127,232,0.55)', boxShadow: '0px 0px 0px 4px rgba(65,127,232,0.12)' },
  composerOff: { backgroundColor: colors.surfaceRaised, borderColor: 'transparent' },
  input: { flex: 1, minHeight: 36, maxHeight: 112, paddingTop: 7, paddingBottom: 7, paddingHorizontal: 0, color: colors.text,
    fontSize: 16, lineHeight: 22, includeFontPadding: false, outlineWidth: 0 },
  send: { width: 36, height: 36, marginLeft: 8 },
  sendOff: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.control, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  block: { gap: 12 },
  suggestions: { gap: 10 },
  suggestLabel: { color: colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised },
  chipText: { color: colors.text, fontSize: 14, lineHeight: 20 },
  userBubble: { alignSelf: 'flex-end', maxWidth: '84%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderBottomRightRadius: 6, backgroundColor: colors.text },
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
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  waitingText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
});
