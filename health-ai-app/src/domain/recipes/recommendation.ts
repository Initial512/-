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

/** 只用当前用户输入决定酒类许可；历史仍供模型对话使用，不能作为当前许可。 */
const currentClauses = (questions: readonly string[]): string[] => (questions.at(-1) ?? '')
  .toLowerCase().split(/[，,。.!！?？;；\n]/);
const withoutCookingAlcohol = (clause: string) => clause.replace(/料酒|黄酒|花雕|啤酒鸭|酒酿|醪糟/g, '');
const alcoholWords = /酒|cocktail|\balcohol(?:ic)?\b|微醺|小酌/i;
// 同一分句有否定、禁忌或不确定信号时不授予酒类许可，宁可少推荐。
const restrictive = /不|没|别|勿|无(?:酒精|醇)|零(?:酒精|醇)|戒|忌|拒绝|避免|过敏|禁|能否|是否|可以吗|\b(?:no|not|without|avoid|don['’]t|non-alcoholic|alcohol-free)\b/i;
const requestsAlcohol = /(?:想|要|来|推荐|需要|教|制作|做|调|喝).{0,16}(?:酒|cocktail|微醺|小酌)|(?:酒|cocktail)(?:怎么|如何)(?:做|调)/i;

/** 当前明确要求酒类才允许；只提到「酒」不算，做菜用酒也不算。 */
export function mentionsAlcohol(questions: readonly string[]): boolean {
  const clauses = currentClauses(questions).map(withoutCookingAlcohol);
  if (clauses.some(clause => alcoholWords.test(clause) && restrictive.test(clause))) return false;
  return clauses.some(clause => !restrictive.test(clause) && requestsAlcohol.test(clause));
}

/** 酒类限制先于通用许可及点名许可；非酒类食谱沿用原有校验。 */
export function alcoholAllowed(recipe: Recipe, questions: readonly string[]): boolean {
  if (!recipe.alcoholic) return true;
  // 「Mojito莫吉托」这样的名字，中文或英文任一部分都算点名。
  const parts = (recipe.name.toLowerCase().match(/[a-z0-9]+|[^a-z0-9\s（）()]+/g) ?? []).filter(part => part.length >= 2);
  const named = (clause: string) => parts.some(part => clause.includes(part));
  const clauses = currentClauses(questions);
  if (clauses.some(clause => restrictive.test(clause) && (alcoholWords.test(withoutCookingAlcohol(clause)) || named(clause)))) return false;
  return mentionsAlcohol(questions) || clauses.some(clause => named(clause) && !restrictive.test(clause));
}

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value);

/**
 * 校验模型返回的内容。返回 null 表示内容不是约定的 JSON，整条结果不可用。
 * 标识不在本地目录、重复、缺理由或违反酒类限制的条目会被丢弃；最多保留 3 条。
 */
export function parseRecommendation(content: string, questions: readonly string[], resolveRecipe = recipeById): RecipeAnswer | null {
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
    const recipe = typeof id === 'string' ? resolveRecipe(id) : undefined;
    if (!recipe || typeof reason !== 'string' || !reason.trim() || picks.some(pick => pick.id === recipe.id) || !alcoholAllowed(recipe, questions)) { dropped = true; continue; }
    if (picks.length < MAX_RECOMMENDATIONS) picks.push({ id: recipe.id, reason: clip(reason.trim(), MAX_REASON_CHARS) });
  }
  // 推荐被本地规则全部丢弃时，模型的总述不再可信，换成固定说明。
  if (!picks.length && (dropped || !reply.trim())) return { reply: NO_RELIABLE_RESULT, picks };
  return { reply: clip(reply.trim(), MAX_REPLY_CHARS), picks };
}
