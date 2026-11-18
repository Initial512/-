import { validNutrients, type Nutrients } from '../dashboard/dashboard.ts';
import { namedNutritionReference, NUTRITION_REFERENCES } from '../recognition/nutritionReferences.ts';

export interface PortionEstimate {
  grams: number | null;
  nutrients: Nutrients;
  source: string;
  version: string;
}

export interface FoodCorrection {
  foodId: string | null;
  existingId?: string;
  name: string | null;
  portion: string;
}

export interface StoredFoodCorrection {
  id: string;
  display_name: string | null;
  portion_note: string;
  estimate: PortionEstimate | null;
  intake_ratio: number;
}

const AMOUNT = '(半|[一二两兩三四五六七八九十]|[0-9]+(?:\\.[0-9]+)?)';
const GRAMS = '(kg|千克|公斤|g|克|公克)';
const UNIT = '(份|碗|[个個]|颗|顆|枚|只|隻|bowls?|servings?|pieces?)';
const WEIGHT = new RegExp(`^(?:约|約|~)?\\s*${AMOUNT}\\s*${GRAMS}$`, 'i');
const COUNT = new RegExp(`^${AMOUNT}\\s*${UNIT}$`);
const INLINE = new RegExp(`^(.+?)\\s*(${AMOUNT}\\s*(?:${GRAMS}|${UNIT}))$`, 'i');
const COUNTS: Record<string, number> = { 半: 0.5, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

function number(amount: string): number {
  return COUNTS[amount] ?? Number(amount);
}

export function readManualFood(name: string, portion: string) {
  if (portion) return { name, portion };
  const inline = INLINE.exec(name.normalize('NFKC'));
  return inline?.[1] && inline[2] ? { name: inline[1].trim(), portion: inline[2] } : { name, portion };
}

export function scaleNutrients(n: Nutrients, ratio: number): Nutrients {
  return { kcal: n.kcal * ratio, low: n.low * ratio, high: n.high * ratio,
    protein: n.protein * ratio, fat: n.fat * ratio, carbs: n.carbs * ratio };
}

export function estimateManualFood(name: string, portion: string, original?: PortionEstimate | null): PortionEstimate | null {
  const food = readManualFood(name, portion);
  const key = namedNutritionReference(food.name);
  const text = food.portion.normalize('NFKC').trim().toLowerCase();
  const weight = WEIGHT.exec(text.split(',').at(-1)?.trim() ?? '');
  const count = COUNT.exec(text);
  const units = count?.[2];
  const serving = units === '份' || /^servings?$/.test(units ?? '');
  const piece = /^pieces?$/.test(units ?? '');
  const quantity = count?.[1] ? number(count[1]) : text ? null : 1;
  const gramWeight = weight?.[1] && weight[2] ? number(weight[1]) * (/^(kg|千克|公斤)$/.test(weight[2]) ? 1000 : 1) : null;
  const defaultGrams = key === 'plain_rice' && (!units || serving || /^(碗|bowls?)$/.test(units)) ? 150
    : key === 'apple' && (!units || serving || piece || /^[个個颗顆]$/.test(units)) ? 182
    : key === 'boiled_egg' && (!units || serving || piece || /^[个個枚只隻]$/.test(units)) ? 50 : null;
  const grams = gramWeight ?? (quantity !== null && defaultGrams !== null ? quantity * defaultGrams : null);
  if (grams !== null && (!(grams > 0) || grams > 5000)) return null;
  if (key && grams !== null) {
    const reference = NUTRITION_REFERENCES[key];
    const { kcal, protein_g: protein, fat_g: fat, carbs_g: carbs } = reference;
    const nutrients = scaleNutrients({ kcal, low: kcal, high: kcal, protein, fat, carbs }, grams / 100);
    return { grams, nutrients, source: reference.id, version: 'usda-sr-legacy' };
  }
  if (!original) return null;
  if (!validNutrients(original.nutrients)) return null;
  const ratio = gramWeight !== null && original.grams ? gramWeight / original.grams
    : quantity !== null && (!text || serving) ? quantity : null;
  if (ratio === null || ratio <= 0 || ratio > 20) return null;
  const scaledGrams = original.grams === null ? null : original.grams * ratio;
  const nutrients = scaleNutrients(original.nutrients, ratio);
  return validNutrients(nutrients) && (scaledGrams === null || scaledGrams <= 5000)
    ? { ...original, grams: scaledGrams, nutrients } : null;
}
