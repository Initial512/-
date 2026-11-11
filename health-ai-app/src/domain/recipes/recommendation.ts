/**
 * AI 食谱推荐的本地规则：结果校验和酒类限制。纯函数。
 * AI 只能推荐本地目录里真实存在的食谱；校验不过的条目直接丢弃，不展示。
 */
import { recipeById, type Recipe } from './catalog.ts';

export const MAX_RECOMMENDATIONS = 3;
export const MAX_QUESTION_CHARS = 300;
/** 连续追问时带上的最近几轮成功对话。 */
export const MAX_HISTORY_EXCHANGES = 6;
const MAX_REPLY_CHARS = 300;
const MAX_REASON_CHARS = 120;

export interface RecipePick { id: string; reason: string }
export interface RecipeAnswer { reply: string; picks: RecipePick[] }
export interface RecipeExchange { question: string; answer: RecipeAnswer }

export const NO_RELIABLE_RESULT = '食谱库里没有找到可靠匹配的做法，可以换个说法，或直接搜索、按类别浏览。';

/** 用户是否明确提到想喝酒或调酒。做菜用的料酒、啤酒鸭这类说法不算。 */
export function mentionsAlcohol(questions: readonly string[]): boolean {
  return questions.some(question => /酒|cocktail|微醺|小酌/i.test(question.replace(/料酒|黄酒|花雕|啤酒鸭|酒酿|醪糟/g, '')));
}

/** 酒类饮品只有在用户明确要酒，或直接点名这款饮品时才允许出现在推荐里。 */
export function alcoholAllowed(recipe: Recipe, questions: readonly string[]): boolean {
  if (!recipe.alcoholic) return true;
  if (mentionsAlcohol(questions)) return true;
  // 「Mojito莫吉托」这样的名字，说出中文或英文任一部分都算点名。
  const parts = (recipe.name.toLowerCase().match(/[a-z0-9]+|[^a-z0-9\s（）()]+/g) ?? []).filter(part => part.length >= 2);
  return questions.some(question => parts.some(part => question.toLowerCase().includes(part)));
}

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value);

/**
 * 校验模型返回的内容。返回 null 表示内容不是约定的 JSON，整条结果不可用。
 * 标识不在本地目录、重复、缺理由或违反酒类限制的条目会被丢弃；最多保留 3 条。
 */
export function parseRecommendation(content: string, questions: readonly string[]): RecipeAnswer | null {
  let value: unknown;
  try { value = JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { reply, recommendations } = value as { reply?: unknown; recommendations?: unknown };
  if (typeof reply !== 'string' || !Array.isArray(recommendations)) return null;
  const picks: RecipePick[] = [];
  let dropped = false;
  for (const entry of recommendations as unknown[]) {
    const id = (entry as { id?: unknown } | null)?.id;
    const reason = (entry as { reason?: unknown } | null)?.reason;
    const recipe = typeof id === 'string' ? recipeById(id) : undefined;
    if (!recipe || typeof reason !== 'string' || !reason.trim() || picks.some(pick => pick.id === recipe.id) || !alcoholAllowed(recipe, questions)) { dropped = true; continue; }
    if (picks.length < MAX_RECOMMENDATIONS) picks.push({ id: recipe.id, reason: clip(reason.trim(), MAX_REASON_CHARS) });
  }
  // 推荐被本地规则全部丢弃时，模型的总述不再可信，换成固定说明。
  if (!picks.length && (dropped || !reply.trim())) return { reply: NO_RELIABLE_RESULT, picks };
  return { reply: clip(reply.trim(), MAX_REPLY_CHARS), picks };
}
