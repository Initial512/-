import { PORTION_KINDS, PORTION_SCOPES, PORTION_SIZES, type PortionEvidence } from './portionEvidence.ts';
import { assessMacroEnergy } from './macroEnergy.ts';

/**
 * 模型输出的结构化校验（TDD §3.2）。模型输出是不可信输入：
 * 标识、数值和枚举不合规判为解析失败；纯描述仅裁剪展示长度。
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
  portion?: PortionEvidence;
  nutrition_reference?: 'plain_rice' | 'boiled_egg' | 'apple';
  /** v2 estimates; historical v1 rows remain readable with null nutrient values. */
  kcal: number | null;
  protein_g: number | null;
  fat_g: number | null;
  carbs_g: number | null;
}

export interface ExcludedFood {
  display_name: string;
  visual_evidence?: string;
  preparation?: string;
  exclusion_reason?: string;
  portion_estimable?: boolean;
  intake_estimable?: boolean;
  portion: PortionEvidence;
}

export interface FoodRecognition {
  food_items: FoodItemCandidate[];
  shared_plate_or_portion_ambiguous: boolean;
  unreliable_image: boolean;
  uncertainty_notes: string[];
  portion_warning?: boolean;
  excluded_items?: ExcludedFood[];
  central_meal?: CentralMealDetails;
}

type CentralMealDetails = { dishes: string[] } & (
  | { ingredients: string[]; analysis?: never }
  | { analysis: string; ingredients?: never }
);

export const CENTRAL_MEAL_V1_FORMAT = 'central-meal-v1';
export const CENTRAL_MEAL_V2_FORMAT = 'central-meal-v2';

export function isCentralMealFormat(value: unknown): value is typeof CENTRAL_MEAL_V1_FORMAT | typeof CENTRAL_MEAL_V2_FORMAT {
  return value === CENTRAL_MEAL_V1_FORMAT || value === CENTRAL_MEAL_V2_FORMAT;
}

/** Foreground evidence remains recognizable even when no personal intake can be calculated. */
export function unestimatedFoods(recognition: FoodRecognition): ExcludedFood[] {
  if (recognition.unreliable_image) return [];
  const groups = new Set(recognition.food_items.flatMap(food => food.portion ? [food.portion.group] : []));
  return (recognition.excluded_items ?? []).filter(food => {
    const { scope, group } = food.portion;
    if ((scope !== 'shared' && scope !== 'uncertain') || groups.has(group)) return false;
    groups.add(group);
    return true;
  });
}

export type ParseResult =
  | { ok: true; value: FoodRecognition }
  | { ok: false; reason: string };

const MAX_STR = 200;
const MAX_LIST = 10;
const MAX_PORTION_G = 5000;
const MAX_KCAL_PER_G = 12;

/** 单次响应中 food_items + excluded_items 的硬上限；Prompt、校验器和测试共用。 */
export const MAX_RECOGNITION_ITEMS = 20;

export interface ValidateFoodRecognitionOptions {
  /** 新协议响应必须提供 portion；历史只读校验保持宽松。 */
  requirePortion?: boolean;
}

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

function description(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, '应为字符串');
  return v.trim().slice(0, MAX_STR);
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
  if (supplied.length !== keys.length && !(supplied.length === 3 && !supplied.includes('kcal'))) fail(path, '营养字段必须同时提供 kcal、protein_g、fat_g、carbs_g');
  const macros = {
    protein_g: bounded(o.protein_g, `${path}.protein_g`, 0, portion),
    fat_g: bounded(o.fat_g, `${path}.fat_g`, 0, portion),
    carbs_g: bounded(o.carbs_g, `${path}.carbs_g`, 0, portion),
  };
  const total = macros.protein_g + macros.fat_g + macros.carbs_g;
  const scale = total > portion && total > 0 ? portion / total : 1;
  const kcal = supplied.includes('kcal') ? bounded(o.kcal, `${path}.kcal`, 0, portion * MAX_KCAL_PER_G)
    : (4 * (macros.protein_g + macros.carbs_g) + 9 * macros.fat_g) * scale;
  return { kcal, protein_g: macros.protein_g * scale, fat_g: macros.fat_g * scale, carbs_g: macros.carbs_g * scale };
}

function strList(v: unknown, path: string): string[] {
  if (!Array.isArray(v)) fail(path, '应为数组');
  return v.map((x, i) => description(x, `${path}[${i}]`)).filter(Boolean).slice(0, MAX_LIST);
}

export function centralMealDetails(raw: unknown): CentralMealDetails | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const details = raw as Record<string, unknown>;
  const { dishes, ingredients, analysis } = details;
  const names = (value: unknown): value is string[] => Array.isArray(value) && value.length <= MAX_LIST
    && value.every(name => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= MAX_STR
      && !name.includes('\0') && !name.trimStart().startsWith('data:image/'));
  if (!names(dishes)) return undefined;
  const trimmedDishes = dishes.map(name => name.trim());
  if (Object.hasOwn(details, 'analysis')) {
    if (Object.hasOwn(details, 'ingredients') || typeof analysis !== 'string') return undefined;
    const sentence = analysis.trim();
    const sentenceBody = sentence.replace(/(\d)[.．](?=\d)/gu, '$1').slice(0, -1);
    if (sentence.length > MAX_STR || sentence.startsWith('data:image/') || !/\p{Script=Han}/u.test(sentence)
      || /[\r\n\u2028\u2029]/u.test(analysis) || analysis.includes('\0') || /[。．.！？!?]/u.test(sentenceBody)) return undefined;
    return { dishes: trimmedDishes, analysis: sentence };
  }
  if (!names(ingredients)) return undefined;
  return { dishes: trimmedDishes, ingredients: ingredients.map(name => name.trim()) };
}

const CENTRAL_MEAL_FIELDS = ['format', 'meal_name', 'dishes', 'grams', 'kcal', 'carbs_g', 'fat_g', 'protein_g'];
const NO_CENTRAL_MEAL_FIELDS = ['format', 'meal_name', 'unreliable_image'];

/** Verify the wire contract and project it onto the existing one-photo nutrition snapshot. */
export function validateCentralMealRecognition(raw: unknown): ParseResult {
  return validateCentralMeal(raw, true);
}

/** Stored estimates keep their recorded values when a synchronized snapshot is restored. */
export function restoreCentralMealRecognition(raw: unknown): ParseResult {
  return validateCentralMeal(raw, false);
}

function validateCentralMeal(raw: unknown, checkEnergy: boolean): ParseResult {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('$', '应为对象');
    const o = raw as Record<string, unknown>;
    if (!isCentralMealFormat(o.format)) fail('$.format', '不支持的中央主餐格式');
    const detailField = o.format === CENTRAL_MEAL_V2_FORMAT ? 'analysis' : 'ingredients';
    const noMeal = o.meal_name === null;
    const allowed = noMeal ? NO_CENTRAL_MEAL_FIELDS : [...CENTRAL_MEAL_FIELDS, detailField];
    for (const key of Object.keys(o)) if (!allowed.includes(key)) fail(`$.${key}`, '中央主餐格式不支持此字段');
    const common = { shared_plate_or_portion_ambiguous: false, uncertainty_notes: [] };
    if (noMeal) return { ok: true, value: { ...common, food_items: [], unreliable_image: bool(o.unreliable_image, '$.unreliable_image') } };

    const display_name = str(o.meal_name, '$.meal_name', false);
    if (!Object.hasOwn(o, detailField)) fail(`$.${detailField}`, '缺少必需字段');
    const details = centralMealDetails(o);
    if (!details) fail('$', detailField === 'analysis'
      ? 'dishes 必须是菜品名称数组，analysis 必须是单句中文描述'
      : 'dishes 和 ingredients 必须是名称数组，每组最多 10 项');
    const grams = bounded(o.grams, '$.grams', 1, MAX_PORTION_G);
    const kcal = bounded(o.kcal, '$.kcal', 0, grams * MAX_KCAL_PER_G);
    const carbs_g = bounded(o.carbs_g, '$.carbs_g', 0, grams);
    const fat_g = bounded(o.fat_g, '$.fat_g', 0, grams);
    const protein_g = bounded(o.protein_g, '$.protein_g', 0, grams);
    if (carbs_g + fat_g + protein_g > grams) fail('$', '三项宏量营养之和不能超过总克重');
    if (checkEnergy && assessMacroEnergy({ kcal, protein_g, fat_g, carbs_g }).inconsistent) fail('$.kcal', '热量与宏量营养换算明显冲突');

    return { ok: true, value: {
      ...common, unreliable_image: false, central_meal: details,
      food_items: [{
        display_name, estimated_portion_g: grams, portion_lower_g: grams, portion_upper_g: grams,
        kcal, carbs_g, fat_g, protein_g,
        visual_evidence: '', preparation: '', possible_hidden_ingredients: [], needs_user_confirmation: false,
      }],
    } };
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, reason: e.message };
    throw e;
  }
}

function choice<T extends string>(v: unknown, allowed: readonly T[], path: string): T {
  const value = allowed.find((entry) => entry === v);
  if (value === undefined) fail(path, '取值不受支持');
  return value;
}

function range(v: unknown, path: string, max: number, integer = false): [number, number] | undefined {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length !== 2) fail(path, '应为两个数字的范围');
  const low = bounded(v[0], path, 1, max);
  const high = bounded(v[1], path, low, max);
  if (integer && (!Number.isInteger(low) || !Number.isInteger(high))) fail(path, '数量应为整数');
  return [low, high];
}

function portionEvidence(raw: unknown, path: string): PortionEvidence {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(path, '应为对象');
  const o = raw as Record<string, unknown>;
  return {
    group: str(o.group, `${path}.group`, false),
    region: str(o.region, `${path}.region`, false),
    scope: choice(o.scope, PORTION_SCOPES, `${path}.scope`),
    kind: choice(o.kind, PORTION_KINDS, `${path}.kind`),
    size: choice(o.size, PORTION_SIZES, `${path}.size`),
    count: range(o.count, `${path}.count`, 200, true),
    unit_g: range(o.unit_g, `${path}.unit_g`, 1000),
    basis: description(o.basis, `${path}.basis`),
  };
}

function item(v: unknown, path: string, requirePortion: boolean): FoodItemCandidate {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(path, '应为对象');
  const o = v as Record<string, unknown>;
  if (requirePortion && o.portion === undefined) fail(`${path}.portion`, '新版响应必须提供 portion');
  const est = bounded(o.estimated_portion_g, `${path}.estimated_portion_g`, 1, MAX_PORTION_G);
  const lo = bounded(o.portion_lower_g, `${path}.portion_lower_g`, 1, MAX_PORTION_G);
  const hi = bounded(o.portion_upper_g, `${path}.portion_upper_g`, 1, MAX_PORTION_G);
  if (!(lo <= est && est <= hi)) fail(path, '需满足 lower <= estimate <= upper');
  const nutrients = nutrition(o, path, est);
  return {
    display_name: str(o.display_name, `${path}.display_name`, false),
    visual_evidence: description(o.visual_evidence, `${path}.visual_evidence`),
    estimated_portion_g: est,
    portion_lower_g: lo,
    portion_upper_g: hi,
    preparation: description(o.preparation, `${path}.preparation`),
    possible_hidden_ingredients: strList(o.possible_hidden_ingredients, `${path}.possible_hidden_ingredients`),
    needs_user_confirmation: bool(o.needs_user_confirmation, `${path}.needs_user_confirmation`),
    ...(o.portion === undefined ? {} : { portion: portionEvidence(o.portion, `${path}.portion`) }),
    ...(o.nutrition_reference === undefined ? {} : {
      nutrition_reference: choice(o.nutrition_reference, ['plain_rice', 'boiled_egg', 'apple'] as const, `${path}.nutrition_reference`),
    }),
    ...nutrients,
  };
}

/** 只验证已解码的数据，JSON 与代码围栏由协议层处理。 */
export function validateFoodRecognition(raw: unknown, options: ValidateFoodRecognitionOptions = {}): ParseResult {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('$', '应为对象');
    const o = raw as Record<string, unknown>;
    if (!Array.isArray(o.food_items)) fail('$.food_items', '应为数组');
    if (o.food_items.length > MAX_RECOGNITION_ITEMS) fail('$.food_items', `超过 ${MAX_RECOGNITION_ITEMS} 项`);
    const foodItems: FoodItemCandidate[] = [];
    const excludedItems: ExcludedFood[] = [];
    const excluded = o.excluded_items === undefined ? [] : o.excluded_items;
    if (!Array.isArray(excluded) || o.food_items.length + excluded.length > MAX_RECOGNITION_ITEMS) fail('$.excluded_items', '排除项无效或总项数过多');
    for (const [i, rawItem] of [...o.food_items, ...excluded].entries()) {
      // 合并遍历两组；错误路径要指回各自的数组，排除项从 0 重新编号。
      const path = i < o.food_items.length ? `$.food_items[${i}]` : `$.excluded_items[${i - o.food_items.length}]`;
      const candidate = rawItem as Partial<FoodItemCandidate> | null;
      const portion = candidate?.portion === undefined ? undefined : portionEvidence(candidate.portion, `${path}.portion`);
      if (portion && portion.scope !== 'meal' && portion.scope !== 'whole_dish') {
        const fields = candidate as Partial<ExcludedFood>;
        excludedItems.push({
          display_name: str(fields.display_name, `${path}.display_name`, false),
          portion,
          ...(fields.visual_evidence === undefined ? {} : { visual_evidence: description(fields.visual_evidence, `${path}.visual_evidence`) }),
          ...(fields.preparation === undefined ? {} : { preparation: description(fields.preparation, `${path}.preparation`) }),
          ...(fields.exclusion_reason === undefined ? {} : { exclusion_reason: description(fields.exclusion_reason, `${path}.exclusion_reason`) }),
          ...(fields.portion_estimable === undefined ? {} : { portion_estimable: bool(fields.portion_estimable, `${path}.portion_estimable`) }),
          ...(fields.intake_estimable === undefined ? {} : { intake_estimable: bool(fields.intake_estimable, `${path}.intake_estimable`) }),
        });
      } else {
        if (i >= o.food_items.length) fail(path, '排除项不能计为本餐食物');
        foodItems.push(item(rawItem, path, options.requirePortion === true));
      }
    }
    // Optional labels belong to the stored singleton, and must not change legacy readability.
    const centralMeal = foodItems.length === 1 ? centralMealDetails(o.central_meal) : undefined;
    const value: FoodRecognition = {
      food_items: foodItems,
      ...(centralMeal ? { central_meal: centralMeal } : {}),
      ...(excludedItems.length ? { excluded_items: excludedItems } : {}),
      shared_plate_or_portion_ambiguous: bool(o.shared_plate_or_portion_ambiguous, '$.shared_plate_or_portion_ambiguous'),
      unreliable_image: bool(o.unreliable_image, '$.unreliable_image'),
      uncertainty_notes: strList(o.uncertainty_notes, '$.uncertainty_notes'),
      ...(o.portion_warning === undefined ? {} : { portion_warning: bool(o.portion_warning, '$.portion_warning') }),
    };
    return { ok: true, value };
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, reason: e.message };
    throw e;
  }
}
