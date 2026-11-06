/**
 * 模型输出的结构化校验（TDD §3.2）。模型输出是不可信输入：
 * 任何字段不合规都判为解析失败，不做“尽量猜”的宽松修补。
 * 说明：M0 采用手写校验而非 Zod，以便在未安装依赖时也能用 Node 原生测试运行；
 * M2 若需要更复杂的 schema 再评估引入 Zod。
 */

export interface FoodItemCandidate {
  display_name: string;
  visual_evidence: string;
  estimated_portion_g: number;
  portion_lower_g: number;
  portion_upper_g: number;
  preparation: string;
  possible_hidden_ingredients: string[];
  needs_user_confirmation: boolean;
  /** v2 estimates; historical v1 rows remain readable with null nutrient values. */
  kcal: number | null;
  protein_g: number | null;
  fat_g: number | null;
  carbs_g: number | null;
}

export interface FoodRecognition {
  food_items: FoodItemCandidate[];
  shared_plate_or_portion_ambiguous: boolean;
  unreliable_image: boolean;
  uncertainty_notes: string[];
}

export type ParseResult =
  | { ok: true; value: FoodRecognition }
  | { ok: false; reason: string };

const MAX_ITEMS = 20;
const MAX_STR = 200;
const MAX_LIST = 10;
const MAX_PORTION_G = 5000;
const MAX_KCAL_PER_G = 12;

class ValidationError extends Error {}

function fail(path: string, why: string): never {
  throw new ValidationError(`${path}: ${why}`);
}

function str(v: unknown, path: string, allowEmpty = true): string {
  if (typeof v !== 'string') fail(path, '应为字符串');
  const s = v.trim();
  if (!allowEmpty && s.length === 0) fail(path, '不能为空');
  if (s.length > MAX_STR) fail(path, `长度超过 ${MAX_STR}`);
  return s;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, '应为布尔值');
  return v;
}

function bounded(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, '应为有限数字');
  if (v < min) fail(path, `不能小于 ${min}`);
  // 超上界判失败而不是夹到上限：夹出来的数字看似合理但是错的。response_parse 不自动重试，不会多收费。
  if (v > max) fail(path, `不能大于 ${max}`);
  return v;
}

function nutrition(o: Record<string, unknown>, path: string, portion: number) {
  const keys = ['kcal', 'protein_g', 'fat_g', 'carbs_g'] as const;
  const supplied = keys.filter((key) => o[key] !== undefined && o[key] !== null);
  if (!supplied.length) return { kcal: null, protein_g: null, fat_g: null, carbs_g: null };
  if (supplied.length !== keys.length) fail(path, '营养字段必须同时提供 kcal、protein_g、fat_g、carbs_g');
  const kcal = bounded(o.kcal, `${path}.kcal`, 0, portion * MAX_KCAL_PER_G);
  const macros = {
    protein_g: bounded(o.protein_g, `${path}.protein_g`, 0, portion),
    fat_g: bounded(o.fat_g, `${path}.fat_g`, 0, portion),
    carbs_g: bounded(o.carbs_g, `${path}.carbs_g`, 0, portion),
  };
  const total = macros.protein_g + macros.fat_g + macros.carbs_g;
  const scale = total > portion && total > 0 ? portion / total : 1;
  return { kcal, protein_g: macros.protein_g * scale, fat_g: macros.fat_g * scale, carbs_g: macros.carbs_g * scale };
}

function strList(v: unknown, path: string): string[] {
  if (!Array.isArray(v)) fail(path, '应为数组');
  if (v.length > MAX_LIST) fail(path, `超过 ${MAX_LIST} 项`);
  return v.map((x, i) => str(x, `${path}[${i}]`, false));
}

function item(v: unknown, path: string): FoodItemCandidate {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(path, '应为对象');
  const o = v as Record<string, unknown>;
  const est = bounded(o.estimated_portion_g, `${path}.estimated_portion_g`, 1, MAX_PORTION_G);
  const lo = bounded(o.portion_lower_g, `${path}.portion_lower_g`, 1, MAX_PORTION_G);
  const hi = bounded(o.portion_upper_g, `${path}.portion_upper_g`, 1, MAX_PORTION_G);
  if (!(lo <= est && est <= hi)) fail(path, '需满足 lower <= estimate <= upper');
  const nutrients = nutrition(o, path, est);
  return {
    display_name: str(o.display_name, `${path}.display_name`, false),
    visual_evidence: str(o.visual_evidence, `${path}.visual_evidence`),
    estimated_portion_g: est,
    portion_lower_g: lo,
    portion_upper_g: hi,
    preparation: str(o.preparation, `${path}.preparation`),
    possible_hidden_ingredients: strList(o.possible_hidden_ingredients, `${path}.possible_hidden_ingredients`),
    needs_user_confirmation: bool(o.needs_user_confirmation, `${path}.needs_user_confirmation`),
    ...nutrients,
  };
}

/** 只验证已解码的数据，JSON 与代码围栏由协议层处理。 */
export function validateFoodRecognition(raw: unknown): ParseResult {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('$', '应为对象');
    const o = raw as Record<string, unknown>;
    if (!Array.isArray(o.food_items)) fail('$.food_items', '应为数组');
    if (o.food_items.length > MAX_ITEMS) fail('$.food_items', `超过 ${MAX_ITEMS} 项`);
    const value: FoodRecognition = {
      food_items: o.food_items.map((x, i) => item(x, `$.food_items[${i}]`)),
      shared_plate_or_portion_ambiguous: bool(o.shared_plate_or_portion_ambiguous, '$.shared_plate_or_portion_ambiguous'),
      unreliable_image: bool(o.unreliable_image, '$.unreliable_image'),
      uncertainty_notes: strList(o.uncertainty_notes, '$.uncertainty_notes'),
    };
    return { ok: true, value };
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, reason: e.message };
    throw e;
  }
}
