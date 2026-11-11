/**
 * 把一份教程整理成详情页用的结构：简介、用料（名称 / 用量）、还需准备、步骤、小贴士和其余小节。纯函数。
 * 原文的四个固定小节（必备原料和工具、计算、操作、附加内容）各自变成一张卡；其余内容按原顺序保留，不丢文字。
 * 唯一有意去掉的是：「预估烹饪难度」一行（改为难度点），以及已在用料里出现过的「必备原料和工具」条目。
 */
import { parseTutorial, type TutorialBlock, type TutorialSpan } from './tutorial.ts';

export interface IngredientRow { name: string; amount: string; depth: number }
export type StepEntry =
  | { kind: 'step'; number: number; spans: TutorialSpan[]; notes: TutorialSpan[][] }
  | { kind: 'group'; title: string }
  | { kind: 'block'; block: TutorialBlock };
export interface StructuredRecipe {
  intro: TutorialBlock[];
  /** 「每份：」「按照 1 盘的份量：」这类说明，去掉结尾冒号。 */
  servingNote: string | null;
  ingredients: IngredientRow[];
  /** 「计算」里除用料清单和份量说明以外的内容（公式、表格、补充说明）。 */
  calcNotes: TutorialBlock[];
  tools: string[];
  steps: StepEntry[];
  tips: TutorialBlock[];
  extras: { title: string; blocks: TutorialBlock[] }[];
}

const SECTIONS = { tools: '必备原料和工具', calc: '计算', steps: '操作', tips: '附加内容' } as const;
export const spanText = (spans: readonly TutorialSpan[]) => spans.map(span => span.text).join('');
const normalize = (text: string) => text.replace(/[（(][^）)]*[）)]/g, '').replace(/[\s*_`]/g, '').toLowerCase();

/** 用料行拆成名称和用量：先认「名称：用量」「名称 = 用量」，再认「名称 数字…」「名称 约…」。拆不开就整行作为名称。 */
export function splitIngredient(text: string): { name: string; amount: string } {
  const line = text.trim();
  const separated = /^([^：:=＝\d]{1,14}?)\s*[：:=＝]\s*(.+)$/.exec(line);
  if (separated) return { name: separated[1]!.trim(), amount: separated[2]!.trim() };
  const spaced = /^(\S(?:.*?\S)?)\s+((?:约|大约|适量|少许|少量|若干|半|[\d０-９.~～\-一二两三四五六七八九十几数]).*)$/.exec(line);
  if (spaced && spaced[1]!.length <= 10) return { name: spaced[1]!, amount: spaced[2]! };
  return { name: line.replace(/[：:]\s*$/, ''), amount: '' };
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

function buildSteps(blocks: TutorialBlock[]): StepEntry[] {
  const entries: StepEntry[] = [];
  let number = 0;
  let last: Extract<StepEntry, { kind: 'step' }> | null = null;
  for (const block of blocks) {
    if (block.type === 'heading') { entries.push({ kind: 'group', title: spanText(block.spans).trim() }); last = null; continue; }
    if (block.type === 'item' && (block.depth === 0 || !last)) {
      last = { kind: 'step', number: ++number, spans: block.spans, notes: [] };
      entries.push(last);
      continue;
    }
    if (block.type === 'item' && last) { last.notes.push(block.spans); continue; }
    entries.push({ kind: 'block', block });
    last = null;
  }
  return entries;
}

export function structureRecipe(tutorial: string): StructuredRecipe {
  const { intro, sections } = splitSections(parseTutorial(tutorial));
  const take = (title: string) => {
    const index = sections.findIndex(section => section.title === title);
    return index < 0 ? [] : sections.splice(index, 1)[0]!.blocks;
  };
  const toolBlocks = take(SECTIONS.tools);
  const calcBlocks = take(SECTIONS.calc);
  const stepBlocks = take(SECTIONS.steps);
  const tipBlocks = take(SECTIONS.tips);

  let servingNote: string | null = null;
  const ingredients: IngredientRow[] = [];
  const calcNotes: TutorialBlock[] = [];
  const hasList = calcBlocks.some(block => block.type === 'item');
  for (const block of hasList ? calcBlocks : []) {
    if (block.type === 'item') { ingredients.push({ ...splitIngredient(spanText(block.spans)), depth: block.depth }); continue; }
    const text = block.type === 'paragraph' ? spanText(block.spans).trim() : '';
    // 用料清单之前一句以冒号结尾的短说明，作为份量说明放在卡片标题旁。
    if (!servingNote && !ingredients.length && text && text.length <= 24 && /[：:]$/.test(text)) { servingNote = text.replace(/[：:]$/, ''); continue; }
    calcNotes.push(block);
  }

  const toolItems = toolBlocks.filter(block => block.type === 'item').map(block => spanText(block.spans).trim());
  const tools: string[] = [];
  if (hasList) {
    const names = ingredients.map(row => normalize(row.name)).filter(Boolean);
    for (const tool of toolItems) {
      const key = normalize(tool);
      if (key && !names.some(name => name.includes(key) || key.includes(name))) tools.push(tool);
    }
  } else {
    // 「计算」没有清单：用料改用「必备原料和工具」，计算段原样作为补充说明。
    for (const tool of toolItems) ingredients.push({ name: tool, amount: '', depth: 0 });
    calcNotes.push(...calcBlocks);
  }
  // 「必备原料和工具」里清单以外的说明文字（引用、提示）保留下来。
  calcNotes.unshift(...toolBlocks.filter(block => block.type !== 'item'));

  return {
    intro: intro.filter(block => !isDifficulty(block)),
    servingNote, ingredients, calcNotes, tools,
    steps: buildSteps(stepBlocks),
    tips: tipBlocks,
    extras: sections,
  };
}
