import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { recipeById } from '../../domain/recipes/catalog.ts';
import { MAX_QUESTION_CHARS } from '../../domain/recipes/recommendation.ts';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { Callout, PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { colors, radius } from '../../ui/oura/index.tsx';
import { RECIPE_ASSISTANT_HINT, RECIPE_NO_KEY_TEXT, RECIPE_SEND_NOTICE } from './assistantCopy.ts';
import { RECIPE_COVERS } from './recipeCovers.generated.ts';
import type { RecipeSession } from './useRecipeSession.ts';

/**
 * AI 推荐面板。对话状态在 useRecipeSession 里：点推荐卡进详情再返回，面板和对话原样恢复；
 * 关闭面板（关闭钮、点背景、下拉、返回键）即清除对话。
 */
export function RecipeAssistantSheet({ session, hasKey, onOpenRecipe, onOpenKey }: {
  session: RecipeSession; hasKey: boolean; onOpenRecipe: (id: string) => void; onOpenKey: () => void;
}) {
  const { panelOpen, messages, sending, send, closePanel } = session;
  const [draft, setDraft] = useState('');
  const canSend = hasKey && !sending && draft.trim().length > 0;
  const submit = () => { if (!canSend) return; void send(draft); setDraft(''); };
  const keyButton = <PillButton label="去设置 AI 密钥" icon="key" onPress={onOpenKey} />;

  return <Sheet visible={panelOpen} title="AI 推荐食谱" onClose={closePanel} keyboardAware stickToEnd footer={<View style={s.footer}>
    <Text style={s.notice}>{RECIPE_SEND_NOTICE}</Text>
    <View style={s.inputRow}>
      <TextInput testID="recipe-assistant-input" value={draft} onChangeText={setDraft} editable={hasKey} multiline maxLength={MAX_QUESTION_CHARS}
        placeholder={hasKey ? '想吃什么？' : '配置 AI 密钥后可用'} placeholderTextColor={colors.muted} accessibilityLabel="向 AI 描述你的需求" style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel="发送" accessibilityHint="发送即授权本次 AI 请求，可能产生费用" accessibilityState={{ disabled: !canSend, busy: sending }}
        disabled={!canSend} onPress={submit} style={({ pressed }) => [s.send, !canSend && s.sendOff, pressed && s.pressed]}>
        {sending ? <ActivityIndicator color={colors.surface} /> : <Text style={s.sendLabel}>发送</Text>}
      </Pressable>
    </View>
  </View>}>
    {!hasKey ? <View style={s.block}><Callout tone="warn" icon="key" body={RECIPE_NO_KEY_TEXT} />{keyButton}</View>
      : !messages.length ? <Text style={s.hint}>{RECIPE_ASSISTANT_HINT}</Text> : null}
    {messages.map(message => {
      if (message.role === 'user') return <View key={message.key} style={s.userBubble}><Text style={s.userText}>{message.text}</Text></View>;
      if (message.role === 'notice') return <View key={message.key} style={s.block}><Callout tone="warn" body={message.text} />{message.action === 'aiKey' ? keyButton : null}</View>;
      return <View key={message.key} style={s.block}>
        <Text style={s.reply}>{message.reply}</Text>
        {message.picks.map(pick => {
          const recipe = recipeById(pick.id);
          if (!recipe) return null;
          return <Pressable key={pick.id} accessibilityRole="button" accessibilityLabel={`${recipe.name}，${pick.reason}`} accessibilityHint="打开完整做法"
            onPress={() => onOpenRecipe(recipe.id)} style={({ pressed }) => [s.pick, pressed && s.pressed]}>
            <Image source={RECIPE_COVERS[recipe.id]} resizeMethod="resize" style={s.pickCover} accessible={false} />
            <View style={s.pickBody}><Text style={s.pickName}>{recipe.name}</Text><Text style={s.pickReason}>{pick.reason}</Text></View>
            <Icon name="chevron" size={18} color={colors.muted} />
          </Pressable>;
        })}
      </View>;
    })}
    {sending ? <View accessible accessibilityRole="progressbar" accessibilityLabel="正在等待 AI 回复" style={s.waiting}><ActivityIndicator color={colors.muted} /><Text style={s.waitingText}>正在等待 AI 回复…</Text></View> : null}
  </Sheet>;
}

const s = StyleSheet.create({
  footer: { gap: 8 },
  notice: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 48, maxHeight: 112, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.control, backgroundColor: colors.surface, color: colors.text, fontSize: 16, lineHeight: 22 },
  send: { minWidth: 64, height: 48, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: colors.disabled },
  sendLabel: { color: colors.surface, fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  block: { gap: 12 },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  userBubble: { alignSelf: 'flex-end', maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.md, borderBottomRightRadius: 6, backgroundColor: colors.selected },
  userText: { color: colors.text, fontSize: 16, lineHeight: 24 },
  reply: { color: colors.text, fontSize: 16, lineHeight: 24 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.control, backgroundColor: colors.surface },
  pickCover: { width: 64, height: 64, borderRadius: 12, backgroundColor: colors.track },
  pickBody: { flex: 1, gap: 2 },
  pickName: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  pickReason: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  waitingText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
});
