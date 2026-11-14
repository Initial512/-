/**
 * 把一份教程整理成详情页用的结构：简介、时长、份量、用料（名称 / 用量，可分组）、还需准备、步骤、小贴士和其余小节。纯函数。
 * 原文的四个固定小节（必备原料和工具、计算、操作、附加内容）各自变成一张卡；其余小节按原顺序保留。
 *
 * 有意删掉的内容（见 clean.ts）：
 * - 用料和工具里的括号备注、公式写法；「计算」里的说明段落（份量读出来放到卡片右上角，其余不再展示）。
 * - 简介里讲时长的分句（改为时长标签）和「预估烹饪难度」一行（改为难度点）。
 * 规则讲不清的菜在 overrides.ts 里人工整理，优先使用。
 */
import { ADVICE, cleanAmount, cleanName, parseDuration, parseServings, splitTools, stripDurationClauses, stripNotes } from './clean.ts';
import { RECIPE_OVERRIDES } from './overrides.ts';
import { parseTutorial, type TutorialBlock, type TutorialSpan } from './tutorial.ts';

export interface IngredientRow { kind: 'item'; name: string; amount: string; optional: boolean; depth: number }
export type IngredientEntry = IngredientRow | { kind: 'group'; title: string };
export type StepEntry =
  | { kind: 'step'; number: number; spans: TutorialSpan[]; notes: TutorialSpan[][]; optional: boolean }
  | { kind: 'group'; title: string }
  | { kind: 'block'; block: TutorialBlock };
export interface StructuredRecipe {
  intro: TutorialBlock[];
  /** 「约 17 分钟」「1–2 小时」；简介里没写就是 null。 */
  duration: string | null;
  /** 「2 人份」「1 人份」「每份」；读不出就是 null。 */
  servings: string | null;
  ingredients: IngredientEntry[];
  tools: string[];
  steps: StepEntry[];
  tips: TutorialBlock[];
  extras: { title: string; blocks: TutorialBlock[] }[];
}

const SECTIONS = { tools: '必备原料和工具', calc: '计算', steps: '操作', tips: '附加内容' } as const;
export const spanText = (spans: readonly TutorialSpan[]) => spans.map(span => span.text).join('');
const normalize = (text: string) => text.replace(/[（(][^）)]*[）)]/g, '').replace(/[\s*_`]/g, '').toLowerCase();
const UNIT = String.raw`(?:ml|mL|ML|l|L|g|kg|克|千克|毫升|升|颗|个|片|根|勺|小勺|大勺|汤匙|茶匙|杯|只|条|瓣|块|包|罐|袋|把|斤)`;
const AMOUNT_FIRST = new RegExp(String.raw`^(\d[\d./~～\-–]*\s*${UNIT}|\d[\d./~～\-–]*(?=\s))\s*([^\d\s个根片瓣颗只条块克].*)$`);

/** 只有数量、没有名称：「20-30g」「3个」「200」。 */
const BARE_AMOUNT = new RegExp(String.raw`^\d[\d./~～\-–]*\s*${UNIT}?$`);

/** 用料行拆成名称和用量：先认「名称：用量」「名称 = 用量」，再认「名称 数字…」「名称 约…」，再认「数字单位 名称」。拆不开就整行作为名称。 */
export function splitIngredient(text: string): { name: string; amount: string } {
  const line = text.trim();
  const separated = /^([^：:=＝\d]{1,14}?)\s*[：:=＝]\s*(.*)$/.exec(line);
  if (separated) return { name: separated[1]!.trim(), amount: separated[2]!.trim() };
  const spaced = /^(\S(?:.*?\S)?)\s+((?:约|大约|适量|少许|少量|若干|足量|没过|半|[\d０-９.~～\-一二两三四五六七八九十几数]).*)$/.exec(line);
  // 「20-30g 五花肉」：左边只是数量、右边的中文数字其实是菜名开头（五花肉、三文鱼、四季豆），交给数量在前的规则。
  const amountFirst = spaced && BARE_AMOUNT.test(spaced[1]!) && /^[一二两三四五六七八九十几数]/.test(spaced[2]!);
  if (spaced && spaced[1]!.length <= 12 && !amountFirst) return { name: spaced[1]!, amount: spaced[2]! };
  const first = AMOUNT_FIRST.exec(line);
  if (first) return { name: first[2]!.trim(), amount: first[1]!.trim() };
  return { name: line.replace(/[：:]\s*$/, ''), amount: '' };
}

interface Flags { perPerson: boolean; perServing: boolean }

/** 一行用料：先摘括号（记下可选和括号里的用量），再拆名称用量，最后收敛名称和公式。 */
export function cleanIngredient(text: string, depth = 0, flags?: Flags): IngredientRow | null {
  const { text: line, optional, inlineAmount } = stripNotes(text);
  if (!line) return null;
  const split = splitIngredient(line);
  // 「黑鳕鱼，带皮，2 片，450g」「大蒜半个，切碎为蒜末」：逗号前是名称，后面带数字的是用量，其余是处理说明。
  if (!split.amount && /[，,]/.test(split.name)) {
    const [head, ...parts] = split.name.split(/\s*[，,]\s*/);
    const again = splitIngredient(head!);
    split.name = again.name;
    split.amount = again.amount || parts.filter(part => /\d/.test(part) && !ADVICE.test(part)).join(' ');
  }
  // 「鸭肉半只」「大蒜四五瓣」「两瓣大蒜」：名称首尾的中文数量拆到右栏。
  if (!split.amount) {
    const tail = /^(.{1,8}?)((?:[一二两三四五六七八九十半几]+|\d+)\s*[个根片瓣颗只条块头把勺斤两包袋盒碗杯张升珠株朵]+)$/.exec(split.name);
    const head = /^([一二两三四五六七八九十半几]+[个根片瓣颗只条块头把勺斤包袋盒碗杯张升珠株朵])(.{1,8})$/.exec(split.name);
    if (tail) { split.name = tail[1]!; split.amount = tail[2]!; } else if (head) { split.name = head[2]!; split.amount = head[1]!; }
  }
  const amount = cleanAmount(split.amount);
  if (flags) { flags.perPerson ||= amount.perPerson; flags.perServing ||= amount.perServing; }
  const name = cleanName(split.name);
  // 「1 汤匙 = 15ml」这类换算说明不是用料。
  if (!name || /^\d+\s*(?:汤匙|茶匙|勺|小勺|大勺|杯)$/.test(name)) return null;
  return { kind: 'item', name, amount: amount.amount || cleanAmount(inlineAmount).amount, optional, depth };
}

function splitSections(blocks: TutorialBlock[]) {
  const intro: TutorialBlock[] = [];
  const sections: { title: string; blocks: TutorialBlock[] }[] = [];
  for (const block of blocks) {
    if (block.type === 'heading' && block.level <= 2) { sections.push({ title: spanText(block.spans).trim(), blocks: [] }); continue; }
    (sections.at(-1)?.blocks ?? intro).push(block);
  }
  return { intro, sections };
}

const isDifficulty = (block: TutorialBlock) => block.type === 'paragraph' && /^预估烹饪难度/.test(spanText(block.spans).trim());
const EQUIPMENT = /(?:锅|微波炉|烤箱|温度计|容器|模具|工具|纱布|量杯|秤|手套|油纸|电饭煲|搅拌棒|搅拌器|打蛋器|刀|砧板|筷子|吸管|碗)$/;
const isToolGroup = (title: string) => /工具|器具|厨具|器材/.test(title);

/**
 * 把一个小节里的清单整理成用料：小标题、紧跟清单的短标签段落成为分组；「工具」分组下的条目归到工具；
 * 表头像「原料 | 数量 | 单位」的表格展开成用料行；其余说明段落只用来读份量，不再展示。
 */
function collectIngredients(blocks: TutorialBlock[], flags: Flags) {
  const entries: IngredientEntry[] = [];
  const tools: string[] = [];
  const notes: string[] = [];
  let toToolsGroup = false;
  blocks.forEach((block, i) => {
    const next = blocks[i + 1];
    const label = block.type === 'heading' ? spanText(block.spans)
      : block.type === 'paragraph' && next?.type === 'item' ? spanText(block.spans) : null;
    if (label !== null) {
      const title = stripNotes(label).text.replace(/[：:]$/, '').trim();
      if (block.type === 'paragraph' && (title.length > 8 || /[。\d]/.test(title) || /份|人/.test(title))) { notes.push(label); return; }
      toToolsGroup = isToolGroup(title);
      if (title && !toToolsGroup) entries.push({ kind: 'group', title });
      return;
    }
    if (block.type === 'item') {
      const text = spanText(block.spans);
      if (toToolsGroup) { tools.push(...splitTools(text)); return; }
      // 一行写了几样用料（「盐 2 g、生抽 15 ml、老抽 10 ml」「青椒 2 条,红椒 1 条」）拆成几行。
      const parts = stripNotes(text).text.split(/\s*[、，,；;]\s*/);
      const several = parts.length > 1 && parts.every(part => {
        const p = splitIngredient(part);
        return p.amount && /\d/.test(p.amount) && !ADVICE.test(part) && /^[^\d约每共各大个根片瓣颗只条块克g]/.test(p.name);
      });
      for (const part of several ? parts : [text]) {
        const row = cleanIngredient(part, block.depth, flags);
        if (row) entries.push(row);
      }
      return;
    }
    if (block.type === 'table' && block.rows.length > 1 && /原料|食材|材料|名称/.test(block.rows[0]![0] ?? '')) {
      for (const row of block.rows.slice(1)) {
        const name = cleanName(stripNotes(row[0] ?? '').text);
        if (name) entries.push({ kind: 'item', name, amount: row.slice(1).join(' ').trim(), optional: false, depth: 0 });
      }
      return;
    }
    if (block.type === 'paragraph' || block.type === 'quote') notes.push(spanText(block.spans));
  });
  // 没有用量、下面跟着缩进子项的条目（「必须配料」「进阶配料」）其实是分组标题，子项提到顶层；
  // 标题是「工具」时子项归到工具。清单里混着的器具（「小锅」「蒸锅」「温度计」）也归到工具。
  let parentDepth = -1;
  let toolParent = false;
  const lifted = entries.flatMap((entry, i): IngredientEntry[] => {
    if (entry.kind !== 'item') { parentDepth = -1; return [entry]; }
    const next = entries[i + 1];
    if (!entry.amount && next?.kind === 'item' && next.depth > entry.depth) {
      parentDepth = entry.depth;
      toolParent = isToolGroup(entry.name);
      return toolParent ? [] : [{ kind: 'group', title: entry.name }];
    }
    const child = parentDepth >= 0 && entry.depth > parentDepth;
    if (!child) parentDepth = -1;
    if ((child && toolParent) || (EQUIPMENT.test(entry.name) && !/料|酱/.test(entry.name))) { tools.push(entry.name); return []; }
    return [child ? { ...entry, depth: entry.depth - parentDepth - 1 } : entry];
  });
  // 标题就叫「可选」的分组不单列，组内用料改带「可选」标签。
  let optionalGroup = false;
  const marked = lifted.flatMap((entry): IngredientEntry[] => {
    if (entry.kind === 'group') { optionalGroup = /^可选$/.test(entry.title); return optionalGroup ? [] : [entry]; }
    return [optionalGroup ? { ...entry, optional: true } : entry];
  });
  // 分组标题后面没有任何用料（例如末尾的空分组）时去掉。
  const cleaned = marked.filter((entry, i) => entry.kind === 'item' || marked[i + 1]?.kind === 'item');
  // 全篇只有开头一个分组（「原料」「食材」）时，分组标题没有信息量，去掉。
  const groups = cleaned.filter(entry => entry.kind === 'group');
  const flat = groups.length === 1 && cleaned[0]?.kind === 'group' ? cleaned.slice(1) : cleaned;
  return { entries: flat, tools, notes };
}

const OPTIONAL_PREFIX = /^\s*[（(]\s*可选\s*[)）]\s*[，,：:]?\s*/;

function buildSteps(blocks: TutorialBlock[]): StepEntry[] {
  const entries: StepEntry[] = [];
  let number = 0;
  let last: Extract<StepEntry, { kind: 'step' }> | null = null;
  for (const block of blocks) {
    if (block.type === 'heading') { entries.push({ kind: 'group', title: spanText(block.spans).trim() }); last = null; continue; }
    if (block.type === 'item' && (block.depth === 0 || !last)) {
      const optional = OPTIONAL_PREFIX.test(spanText(block.spans));
      const spans = expandFormulas(optional ? stripLeading(block.spans, OPTIONAL_PREFIX) : block.spans);
      last = { kind: 'step', number: ++number, spans, notes: [], optional };
      entries.push(last);
      continue;
    }
    if (block.type === 'item' && last) { last.notes.push(block.spans); continue; }
    entries.push({ kind: 'block', block });
    last = null;
  }
  return entries;
}

/** 步骤里按 1 份展开公式：「份数 * 8ml」→「8ml」，「（份数 * 5）g」→「5g」，「人 * 5 片」→「每人 5 片」。 */
function expandFormulas(spans: TutorialSpan[]): TutorialSpan[] {
  return spans.map(span => ({ ...span, text: span.text
    .replace(/[（(]\s*份数\s*[*×]\s*([\d.]+)\s*[)）]\s*/g, '$1')
    .replace(/([\u4e00-\u9fa5]?)份数\s*[*×]\s*/g, (_, before: string) => (before ? `${before} ` : '')).replace(/\s*[*×]\s*份数/g, '')
    .replace(/(^|[^\u4e00-\u9fa5])人\s*[*×]\s*/g, '$1每人 ') }));
}

function stripLeading(spans: TutorialSpan[], pattern: RegExp): TutorialSpan[] {
  const [first, ...rest] = spans;
  if (!first) return spans;
  const text = first.text.replace(pattern, '');
  return text ? [{ ...first, text }, ...rest] : rest;
}

/** 简介：去掉难度行；读出时长后删掉讲时长的分句，整段只剩时长的段落直接去掉。 */
function buildIntro(blocks: TutorialBlock[]): { intro: TutorialBlock[]; duration: string | null } {
  let duration: string | null = null;
  const intro: TutorialBlock[] = [];
  for (const block of blocks) {
    if (isDifficulty(block) || (block.type === 'paragraph' && /^\s*[（(]\s*注/.test(spanText(block.spans)))) continue;
    if (block.type !== 'paragraph') { intro.push(block); continue; }
    const text = spanText(block.spans);
    const found = parseDuration(text);
    if (!found) { intro.push(block); continue; }
    duration ??= found;
    const rest = stripDurationClauses(text);
    if (rest) intro.push({ type: 'paragraph', spans: [{ text: rest }] });
  }
  return { intro, duration };
}

/** 从说明段落里读份量：先找「N 人」，再退回「每份：」「按照 1 盘的份量：」这类短标签，最后看用料是不是按人 / 按份写的。 */
function pickServings(notes: string[], flags: Flags): string | null {
  for (const note of notes) { const found = parseServings(note); if (found) return found; }
  const label = notes.map(note => note.trim()).find(note => note.length <= 24 && /[：:]$/.test(note) && /份/.test(note));
  if (label) return label.replace(/[：:]$/, '');
  if (flags.perPerson) return '1 人份';
  if (flags.perServing) return '每份';
  return null;
}

function dedupeTools(tools: string[], entries: IngredientEntry[]): string[] {
  const names = entries.flatMap(entry => (entry.kind === 'item' ? [normalize(entry.name)] : [])).filter(Boolean);
  const seen = new Set<string>();
  return tools.filter(tool => {
    const key = normalize(tool);
    if (!key || seen.has(key) || names.some(name => name.includes(key) || key.includes(name))) return false;
    seen.add(key);
    return true;
  });
}

export function structureRecipe(tutorial: string, name?: string): StructuredRecipe {
  const { intro: introBlocks, sections } = splitSections(parseTutorial(tutorial));
  const take = (title: string) => {
    const index = sections.findIndex(section => section.title === title);
    return index < 0 ? [] : sections.splice(index, 1)[0]!.blocks;
  };
  const toolBlocks = take(SECTIONS.tools);
  const calcBlocks = take(SECTIONS.calc);
  const stepBlocks = take(SECTIONS.steps);
  const tipBlocks = take(SECTIONS.tips);

  const flags: Flags = { perPerson: false, perServing: false };
  const hasList = calcBlocks.some(block => block.type === 'item' || block.type === 'table');
  // 「计算」没有清单：用料改用「必备原料和工具」，计算段只用来读份量。
  const source = collectIngredients(hasList ? calcBlocks : toolBlocks, flags);
  const notes = [...source.notes, ...(hasList ? [] : calcBlocks.flatMap(block => (block.type === 'paragraph' || block.type === 'quote' ? [spanText(block.spans)] : [])))];
  const toolItems = hasList ? toolBlocks.filter(block => block.type === 'item').flatMap(block => splitTools(spanText(block.spans))) : [];
  const { intro, duration } = buildIntro(introBlocks);

  const base: StructuredRecipe = {
    intro, duration,
    servings: pickServings(notes, flags),
    ingredients: source.entries,
    tools: dedupeTools([...toolItems, ...source.tools], source.entries),
    steps: buildSteps(stepBlocks),
    tips: tipBlocks,
    extras: sections,
  };
  const override = name ? RECIPE_OVERRIDES[name] : undefined;
  return override ? applyOverride(base, override) : base;
}

export interface RecipeOverride {
  servings?: string | null;
  /** 经人工核对的清单漏项；目录与详情共用，不从步骤自动猜补。 */
  ingredientAdditions?: readonly { name: string; amount: string; optional?: boolean }[];
  /** 「名称 | 用量」；「# 标题」是分组；名称前加「?」表示可选。 */
  ingredients?: string[];
  tools?: string[];
  /** 每条一步；「# 标题」是分组；前加「?」表示可选步骤。 */
  steps?: string[];
}

function applyOverride(base: StructuredRecipe, override: RecipeOverride): StructuredRecipe {
  const ingredients = override.ingredients?.map((line): IngredientEntry => {
    if (line.startsWith('# ')) return { kind: 'group', title: line.slice(2).trim() };
    const optional = line.startsWith('?');
    const [name, amount = ''] = line.replace(/^\?/, '').split('|').map(part => part.trim());
    return { kind: 'item', name: name!, amount, optional, depth: 0 };
  });
  let number = 0;
  const steps = override.steps?.map((line): StepEntry => {
    if (line.startsWith('# ')) return { kind: 'group', title: line.slice(2).trim() };
    const optional = line.startsWith('?');
    return { kind: 'step', number: ++number, spans: [{ text: line.replace(/^\?\s*/, '') }], notes: [], optional };
  });
  const result: StructuredRecipe = {
    ...base,
    servings: override.servings !== undefined ? override.servings : base.servings,
    ingredients: [...(override.ingredientAdditions ?? []).map((item): IngredientRow => ({
      kind: 'item', name: item.name, amount: item.amount, optional: item.optional ?? false, depth: 0,
    })), ...(ingredients ?? base.ingredients)],
    steps: steps ?? base.steps,
  };
  result.tools = dedupeTools(override.tools ?? base.tools, result.ingredients);
  return result;
}
