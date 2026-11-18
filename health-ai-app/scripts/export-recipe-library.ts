import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RECIPES } from '../src/domain/recipes/catalog.ts';

const destination = process.argv[2];
if (!destination) throw new Error('Pass an empty export directory');
const bundle = JSON.parse(await readFile(new URL('../../backend/prompts/bundle.json', import.meta.url), 'utf8'));
if (JSON.stringify(bundle.catalog) !== JSON.stringify(RECIPES)) {
  throw new Error('Update the FastAPI AI catalog from this recipe source before export');
}
await mkdir(join(destination, 'covers'), { recursive: true });
const recipes = [];
for (const recipe of RECIPES) {
  if (!/^r[a-f0-9]{8}$/.test(recipe.id)) throw new Error('Invalid catalog ID');
  const bytes = await readFile(new URL(`../assets/recipes/${recipe.id}.webp`, import.meta.url));
  const cover_revision = createHash('sha256').update(bytes).digest('hex').slice(0, 24);
  await writeFile(join(destination, 'covers', recipe.id + '.webp'), bytes, { flag: 'wx' });
  recipes.push({ ...recipe, cover_revision });
}
await writeFile(join(destination, 'catalog.json'), JSON.stringify({ catalog_version: bundle.catalog_version, recipes }), { flag: 'wx' });
process.stdout.write(`Exported ${recipes.length} recipes and covers\n`);
