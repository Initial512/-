/**
 * 把 HowToCook 格式的食谱目录导入应用：
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/import-recipes.ts <data 目录>
 * data 目录下需要有 dishes/<类别>/<菜名>.md 和 图片/<菜名>.webp。只读源目录，不修改原文件。
 * 产物：assets/recipes/<id>.webp（去掉纯色底、带透明通道，见 cutout-recipe-covers.py，需要 python3 + Pillow，约 10 分钟）、src/domain/recipes/recipeData.generated.ts、src/features/recipes/recipeCovers.generated.ts。
 * 清理规则见 cleanTutorial：去掉注释、插图和独立的外部参考链接；正文里的外链只去网址、保留文字。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CATEGORIES = ['meat_dish', 'vegetable_dish', 'aquatic', 'staple', 'breakfast', 'soup', 'dessert', 'drink', 'condiment', 'semi-finished'];
/** 示例模板不是食谱。 */
const SKIPPED_DIRS = new Set(['template']);
const ALCOHOL = /朗姆|伏特加|威士忌|金酒|龙舌兰|利口酒|力娇酒|白兰地|百利甜|君度|咖啡酒|鸡尾酒|调酒|酒精|酒酿|啤酒|红酒|白酒|清酒|烧酒|二锅头/;

const LINK = /\[((?:[^[\]]|\[[^\]]*\])*)\]\((?:https?:\/\/|www\.)[^)]*\)/g;
/** 任意目标的链接：站内相对链接在应用里同样打不开，只留文字。 */
const ANY_LINK = /\[((?:[^[\]]|\[[^\]]*\])*)\]\([^)]*\)/g;
const REFERENCE_WORDS = /参考|来源|来自|演示|教程|视频/;

/** 整行只是「（参考说明：）链接」的，算独立的外部参考链接。 */
function isStandaloneReference(line: string): boolean {
  if (!LINK.test(line)) return false;
  LINK.lastIndex = 0;
  const rest = line.replace(LINK, '').replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').replace(/[\s:：，,。.、；;*]/g, '');
  LINK.lastIndex = 0;
  if (!rest) return true;
  // 链接前只有一句以冒号结尾的说明，或说明本身就是「参考…」。
  const before = line.slice(0, line.search(/\[(?:[^[\]]|\[[^\]]*\])*\]\((?:https?:\/\/|www\.)/));
  const after = line.slice(line.lastIndexOf(')') + 1).replace(/[\s。.；;]/g, '');
  return !after && (/[:：]\s*$/.test(before) || REFERENCE_WORDS.test(before));
}

export function cleanTutorial(markdown: string): string {
  const source = markdown.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '')
    // 流程图代码块在应用里画不出来，和缺失的插图同样处理；分隔线只是排版。
    .replace(/^``` *mermaid\n[\s\S]*?^```\s*$/gm, '').replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '');
  const lines: string[] = [];
  let imageJustRemoved = false;
  for (const raw of source.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (/!\[[^\]]*\]\([^)]*\)/.test(line)) {
      const rest = line.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
      if (!rest) { imageJustRemoved = true; continue; }
      lines.push(line.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\s+$/, ''));
      continue;
    }
    // 紧跟在插图后面、只是在说明那张图的引用行，随图一起去掉。
    if (imageJustRemoved && /^>.*图/.test(line)) continue;
    if (line.trim()) imageJustRemoved = false;
    if (isStandaloneReference(line)) continue;
    lines.push(line.replace(ANY_LINK, '$1'));
  }
  // 子项全被删掉、只剩「参考资料：」这样的空表头，一并去掉。
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if ((/[:：]\**\s*$/.test(line) && REFERENCE_WORDS.test(line)) || /^[\s\-*+]*\**(?:一些)?参考(?:资料|链接|视频|图片)?\**\s*$/.test(line)) {
      const indent = line.search(/\S/);
      const next = lines.slice(i + 1).find(l => l.trim());
      const hasChild = next !== undefined && !/^#/.test(next) && next.search(/\S/) > indent;
      if (!hasChild) continue;
    }
    kept.push(line);
  }
  // 去掉没有正文的小节标题。
  const out: string[] = [];
  for (let i = 0; i < kept.length; i++) {
    const heading = /^(#{2,6})\s/.exec(kept[i]!);
    if (heading) {
      const next = kept.slice(i + 1).find(l => l.trim());
      const nextHeading = next ? /^(#{1,6})\s/.exec(next) : null;
      if (!next || (nextHeading && nextHeading[1]!.length <= heading[1]!.length)) continue;
    }
    out.push(kept[i]!);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function section(markdown: string, title: string): string {
  const match = new RegExp(`^## ${title}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(markdown);
  return match?.[1] ?? '';
}

function ingredients(markdown: string): string[] {
  return section(markdown, '必备原料和工具').split('\n')
    .map(line => /^\s*(?:[-*+]|\d+\.)\s+(.*)$/.exec(line)?.[1] ?? '')
    .map(item => item.replace(/[*_`]/g, '').replace(/[（(][^）)]*[）)]/g, '').replace(/[（(].*$/, '').trim())
    .filter(Boolean);
}

function main(): void {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const data = resolve(process.argv[2] ?? '');
  const dishes = join(data, 'dishes');
  const images = join(data, '图片');
  if (!process.argv[2] || !existsSync(dishes) || !existsSync(images)) throw new Error('用法：import-recipes.ts <含 dishes/ 与 图片/ 的 data 目录>');

  const recipes: Record<string, unknown>[] = [];
  const covers: { id: string; from: string }[] = [];
  const seen = new Set<string>();
  const unknown = readdirSync(dishes, { withFileTypes: true }).filter(d => d.isDirectory() && !SKIPPED_DIRS.has(d.name) && !CATEGORIES.includes(d.name));
  if (unknown.length) throw new Error(`未登记的类别目录：${unknown.map(d => d.name).join(', ')}`);
  for (const category of CATEGORIES) {
    for (const file of readdirSync(join(dishes, category)).filter(f => f.endsWith('.md')).sort()) {
      const name = basename(file, '.md').normalize('NFC');
      const cover = join(images, `${basename(file, '.md')}.webp`);
      if (!existsSync(cover)) throw new Error(`缺少封面：${category}/${name}`);
      const id = `r${createHash('sha1').update(`${category}/${name}`).digest('hex').slice(0, 8)}`;
      if (seen.has(id)) throw new Error(`食谱标识冲突：${id}`);
      seen.add(id);
      const tutorial = cleanTutorial(readFileSync(join(dishes, category, file), 'utf8'));
      if (/https?:\/\/|www\.|!\[/.test(tutorial)) throw new Error(`清理后仍有外链或插图：${category}/${name}`);
      const stars = /预估烹饪难度：(★+)/.exec(tutorial)?.[1]?.length ?? null;
      recipes.push({
        id, name, category, difficulty: stars, ingredients: ingredients(tutorial),
        alcoholic: category === 'drink' && ALCOHOL.test(tutorial),
        tutorial: tutorial.replace(/^# .*\n+/, ''),
      });
      covers.push({ id, from: cover });
    }
  }

  const assetDir = join(root, 'assets/recipes');
  rmSync(assetDir, { recursive: true, force: true });
  mkdirSync(assetDir, { recursive: true });
  for (const cover of covers) copyFileSync(cover.from, join(assetDir, `${cover.id}.webp`));
  // 封面统一的暖色底和 App 的冷色界面不协调：构建时去底，原地覆盖复制过来的封面。
  const cutout = spawnSync('python3', [join(root, 'scripts/cutout-recipe-covers.py'), assetDir, assetDir], { stdio: 'inherit' });
  if (cutout.status !== 0) throw new Error('封面去底失败：需要 python3 和 Pillow（pip3 install Pillow）');

  const header = '// 由 scripts/import-recipes.ts 生成，请勿手改；更新食谱请重新运行导入脚本。\n';
  mkdirSync(join(root, 'src/domain/recipes'), { recursive: true });
  writeFileSync(join(root, 'src/domain/recipes/recipeData.generated.ts'),
    `${header}import type { Recipe } from './catalog.ts';\n\nexport const RECIPE_DATA: readonly Recipe[] = ${JSON.stringify(recipes, null, 1)};\n`);
  mkdirSync(join(root, 'src/features/recipes'), { recursive: true });
  writeFileSync(join(root, 'src/features/recipes/recipeCovers.generated.ts'),
    `${header}export const RECIPE_COVERS: Readonly<Record<string, number>> = {\n${covers.map(c => `  ${c.id}: require('../../../assets/recipes/${c.id}.webp'),`).join('\n')}\n};\n`);
  process.stdout.write(`导入 ${recipes.length} 份食谱和封面\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
