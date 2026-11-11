/**
 * 把食谱教程（导入脚本清理过的 Markdown 子集）解析成可渲染的块。纯函数。
 * 支持：标题、段落、有序/无序列表（含缩进层级和续行）、引用、表格、代码块，以及行内的粗体、斜体、删除线、行内代码。
 */
export interface TutorialSpan { text: string; style?: 'bold' | 'em' | 'strike' }
export type TutorialBlock =
  | { type: 'heading'; level: number; spans: TutorialSpan[] }
  | { type: 'paragraph'; spans: TutorialSpan[] }
  | { type: 'item'; depth: number; marker: string; spans: TutorialSpan[] }
  | { type: 'quote'; spans: TutorialSpan[] }
  | { type: 'table'; rows: string[][] }
  | { type: 'code'; text: string };

const INLINE = /\*\*(.+?)\*\*|~~(.+?)~~|\*([^*\s][^*]*?)\*|`([^`]+)`/g;

export function parseInline(source: string): TutorialSpan[] {
  const text = source.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, '$1');
  const spans: TutorialSpan[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) spans.push({ text: text.slice(last, match.index) });
    if (match[1] !== undefined) spans.push({ text: match[1], style: 'bold' });
    else if (match[2] !== undefined) spans.push({ text: match[2], style: 'strike' });
    else if (match[3] !== undefined) spans.push({ text: match[3], style: 'em' });
    else spans.push({ text: match[4]! });
    last = match.index + match[0].length;
  }
  if (last < text.length) spans.push({ text: text.slice(last) });
  return spans;
}

const plain = (source: string) => parseInline(source).map(span => span.text).join('');
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => plain(cell.trim()));

export function parseTutorial(markdown: string): TutorialBlock[] {
  const blocks: TutorialBlock[] = [];
  const lines = markdown.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) body.push(lines[i]!);
      if (body.length) blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { blocks.push({ type: 'heading', level: heading[1]!.length, spans: parseInline(heading[2]!.trim()) }); continue; }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]!); i++) {
        if (!/^[\s|:-]+$/.test(lines[i]!)) rows.push(cells(lines[i]!));
      }
      i--;
      if (rows.length) blocks.push({ type: 'table', rows });
      continue;
    }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) { if (quote[1]!.trim()) blocks.push({ type: 'quote', spans: parseInline(quote[1]!.trim()) }); continue; }
    // 「-文字」这种漏了空格的也算列表；只有标记没有内容的空项丢掉。
    const item = /^(\s*)(?:[-*+]\s+|-(?=\S)|(\d+)[.)]\s+)(.*)$/.exec(line);
    if (item) {
      if (item[3]!.trim()) blocks.push({ type: 'item', depth: Math.min(3, Math.floor(item[1]!.length / 2)), marker: item[2] ? `${item[2]}.` : '•', spans: parseInline(item[3]!.trim()) });
      continue;
    }
    if (/^\s*[-*+]\s*$/.test(line)) continue;
    const previous = blocks[blocks.length - 1];
    // 列表项下面缩进的续行并入该项，另起一行。
    if (/^\s+\S/.test(line) && previous?.type === 'item' && lines[i - 1]?.trim()) {
      previous.spans.push({ text: '\n' }, ...parseInline(line.trim()));
      continue;
    }
    blocks.push({ type: 'paragraph', spans: parseInline(line.trim()) });
  }
  return blocks;
}
