/**
 * 详情页的文字清理规则。纯函数。
 * 原教程是写给「会算的人」看的：用料里夹着括号备注、公式（份数 * 200g、3 个/人）、份量说明段落，
 * 简介里夹着「预计备菜 7 分钟，总计 17 分钟」。这里把它们收敛成「名称 | 用量」「2 人份」「约 17 分钟」。
 */

/** 「这半句是说明，不是用量」的词表；clean.ts 和 structure.ts 共用这一份。 */
export const ADVICE = /根据|口味|可以|建议|喜好|若|如果|看|酌情|视|推荐|最好|最为|合适|即可|额外|品牌|市场|超市|切/;
const QTY_START = /^(?:约|大约|大概|适量|少许|少量|若干|半|[\d０-９.~～\-–一二两三四五六七八九十几数])/;
const CN_DIGIT: Record<string, string> = { 一: '1', 二: '2', 两: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9', 十: '10' };

/** 去掉中英文括号及其内容（含嵌套、缺右括号），同时记下「可选」和写在括号里的用量。 */
export function stripNotes(text: string): { text: string; optional: boolean; inlineAmount: string } {
  let optional = false;
  let inlineAmount = '';
  let rest = text;
  const inner = /[（(]([^（()）]*)[)）]/;
  for (let match = inner.exec(rest); match; match = inner.exec(rest)) {
    const note = match[1]!.trim();
    if (/^(?:可选|可无|选用|非必须|非必需)/.test(note)) optional = true;
    const qty = note.split(/[,，;；]/)[0]!.replace(/^(?:大约|大概)/, '约').trim();
    if (!inlineAmount && qty.length <= 12 && QTY_START.test(qty) && /\d|[半一二两三四五六七八九十]/.test(qty) && !/人|份数/.test(qty)) inlineAmount = qty;
    rest = rest.slice(0, match.index) + '\u0000' + rest.slice(match.index + match[0].length);
  }
  // 括号夹在两个汉字之间（「白（红）糖」）直接拼上，其余位置留一个空格（「清水（蒸锅用）2000ml」）。
  rest = rest.replace(/([\u4e00-\u9fa5])\u0000+([\u4e00-\u9fa5])/g, '$1$2').replace(/\u0000/g, ' ')
    .replace(/[（(][^)）]*$/, ' ') // 缺右括号：删到行尾
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s*(?:\*\s*注|PS)[:：\s].*$/i, '');
  return { text: rest.replace(/\s+/g, ' ').trim(), optional, inlineAmount };
}

/** 「盐的用量为」「茄子数量」「肉量」→ 名称本身。 */
export function cleanName(name: string): string {
  return name.trim()
    .replace(/(?:的)?(?:用量|数量|份量)(?:通常来说|一般)?为?$/, '')
    .replace(/^(.{1,6}?)(?<![适少足分重质])量$/, '$1')
    .replace(/的$/, '')
    .replace(/[：:=＝,，、。\s]+$/, '')
    .trim();
}

/** 公式用量按 1 份展开：去掉「* 份数」「/人」「向下取整」等；结果里仍有公式的交给人工重整。 */
export function cleanAmount(amount: string): { amount: string; perPerson: boolean; perServing: boolean } {
  let a = amount.trim();
  const perPerson = /\/\s*(?:人|男人|女人)|每人/.test(a);
  const perServing = /份数/.test(a);
  a = a.replace(/\s*[*×]\s*份数/g, '').replace(/份数\s*[*×]\s*/g, '')
    .replace(/\s*\/\s*人/g, '').replace(/每人/g, '')
    .replace(/[,，]?\s*向[上下]取整/g, '');
  // 「75g = 15g * 5」：保留等号左边的结果。
  if (/[=＝]/.test(a) && /[*×]/.test(a.split(/[=＝]/)[1] ?? '')) a = a.split(/[=＝]/)[0]!;
  // 「5，6 个」是「5–6 个」。
  a = a.replace(/^(\d+)\s*[，,、]\s*(\d+)\s*([^\d\s,，]+)$/, '$1–$2 $3');
  // 用量后面跟着的处理说明（「2 根 切段备用」「4 颗 ,拍散备用」）删掉。
  a = a.replace(/\s+[^\s,，]*(?:切|备用|拍|剁|洗净|泡发|腌)[\s\S]*$/, '').replace(/\s+\d+$/, '');
  // 逗号后面的：处理说明、口味建议（「拍散备用」「根据个人口味加减 ±5g」）删掉，另一种用料（「红椒 1 条」）保留。
  const [head, ...tail] = a.split(/\s*[,，;；]\s*/);
  a = [head!, ...tail.filter(part => /\d/.test(part) && !ADVICE.test(part))].join('，');
  // 「两根中等大小的芹菜」只留「两根」。
  a = a.replace(/^([一二两三四五六七八九十半几]+[个根片瓣颗只条块头把勺斤包袋盒碗杯张])[\u4e00-\u9fa5]{3,}$/, '$1');
  a = a.split('。')[0]!.replace(/^没过(.+?)的量[\s\S]*$/, '没过$1');
  // 数量后面空一格接着一句说明（「200 毫升 普通袋装牛奶即可」「5g 如果不喜欢糖」）只留数量。
  const prose = /^([^\s]*\d[^\s]*(?:\s+[a-zA-Z\u4e00-\u9fa5]{1,2})?)\s+([\u4e00-\u9fa5][^\d]{3,})$/.exec(a);
  if (prose && (ADVICE.test(prose[2]!) || /即|的|大概|价/.test(prose[2]!))) a = prose[1]!;
  a = a.replace(/[。.]+$/, '').replace(/\s+/g, ' ').trim();
  return { amount: a, perPerson, perServing };
}

const PEOPLE = /(\d+(?:\.\d+)?(?:\s*[-~～–]\s*\d+)?|[一二两三四五六七八九十])\s*个?\s*人(?:份|量|吃|食用|一起吃|版本|的量)/g;
const normalizeCount = (raw: string) => raw.replace(/[一二两三四五六七八九十]/g, c => CN_DIGIT[c]!).replace(/\s*[-~～–]\s*/, '–');

/** 从「一份正好够 2 个人吃」「约莫 2~3 人份」「每份：两人量」这类说明里读出「2 人份」。读不出返回 null。 */
export function parseServings(text: string): string | null {
  const matches = [...text.matchAll(PEOPLE)];
  if (!matches.length) return null;
  // 「1 人份 * 2 顿 = 2 人份」取最后一个；其余写法通常只有一个。
  return `${normalizeCount(matches.at(-1)![1]!)} 人份`;
}

const HOURS_WORD: Record<string, number> = { 半: 0.5, 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 十: 10, 十五: 15, 二十: 20 };
const NUM = String.raw`(\d+(?:\.\d+)?(?:\s*[-~～–]\s*\d+(?:\.\d+)?)?|十五|二十|[半一两二三四五十])`;
const DURATION = new RegExp(String.raw`(?<![第每])${NUM}\s*(?:个)?\s*(半)?\s*(小时|分钟|天)(?:\s*(\d+)\s*分钟?)?|(半)\s*(?:个)?\s*小时`);

function toRange(raw: string): [number, number] {
  const parts = raw.split(/\s*[-~～–]\s*/).map(p => HOURS_WORD[p] ?? Number(p));
  return [parts[0]!, parts[1] ?? parts[0]!];
}

function formatMinutes(lo: number, hi: number): string {
  const one = (m: number) => {
    if (m < 60) return { n: `${Math.round(m)}`, unit: '分钟' };
    if (m % 30 === 0) return { n: `${m / 60}`, unit: '小时' };
    return { n: `${Math.floor(m / 60)} 小时 ${Math.round(m % 60)}`, unit: '分钟' };
  };
  const a = one(lo), b = one(hi);
  if (lo === hi) return `约 ${a.n} ${a.unit}`;
  return a.unit === b.unit ? `${a.n}–${b.n} ${b.unit}` : `${a.n} ${a.unit}–${b.n} ${b.unit}`;
}

/** 一段文字里的时长 →「约 17 分钟」「1–2 小时」。优先取「总计 / 总耗时 / 总时长」后面的那个。 */
export function parseDuration(text: string): string | null {
  const total = /(?:总计|总耗时|总时长|总共)[:：]?\s*/.exec(text);
  const scope = total ? text.slice(total.index) : text;
  const m = DURATION.exec(scope);
  if (!m) return null;
  if (m[5]) return formatMinutes(30, 30);
  const [lo, hi] = toRange(m[1]!);
  if (m[3] === '天') return lo === hi ? `约 ${lo} 天` : `${lo}–${hi} 天`;
  const scale = m[3] === '小时' ? 60 : 1;
  const extra = (m[2] ? 30 : 0) + (m[4] ? Number(m[4]) : 0);
  return formatMinutes(lo * scale + extra, hi * scale + extra);
}

/**
 * 简介段落去掉讲时长的分句（以及「这是一道中等难度的菜品」这类和难度点重复的话），返回剩下的文字；整段都是时长时返回空串。
 * 只在这一段确实读出了时长时才动它。
 */
export function stripDurationClauses(text: string): string {
  const cleaned = text.replace(/[（(][^（()）]*(?:分钟|小时|冷藏|时间|操作)[^（()）]*[)）]/g, '');
  const sentences = cleaned.match(/[^。！!？?]+[。！!？?]?/g) ?? [];
  return sentences.map(sentence => {
    const end = /[。！!？?]$/.test(sentence) ? sentence.at(-1)! : '';
    const body = end ? sentence.slice(0, -1) : sentence;
    const clauses = body.split(/[，,；;]/).map(c => c.trim()).filter(Boolean)
      .filter(c => !DURATION.test(c) && !/一道\S{0,4}难度的菜品?$/.test(c) && !/^(?:制作|烹饪)(?:总)?时[间长]$/.test(c));
    return clauses.length ? clauses.join('，') + end : '';
  }).join('').trim();
}

/** 工具胶囊：去括号，按顿号逗号拆开。 */
export function splitTools(text: string): string[] {
  if (/^\s*注[:：]/.test(text)) return [];
  return stripNotes(text).text.split(/[,，、+＋]/)
    .map(t => t.replace(/^[^：:]{1,6}[：:]\s*/, '').replace(/[：:。]$/, '')
      // 工具胶囊不带用量：「清水 2000ml」「1 袋 半成品意大利面」。
      .replace(/^\d[\d.]*\s*(?:ml|g|kg|个|袋|包|盒|片)\s+/i, '').replace(/\s+\d[\d.\-~～–]*\s*(?:ml|mL|g|kg|克|毫升|升|个)?$/, '').trim())
    .filter(t => t && t.length <= 16 && !/^注|^可|^需|请|尽量|如果|建议|即可/.test(t));
}
