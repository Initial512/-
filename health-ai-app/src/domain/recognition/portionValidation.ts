import { namedNutritionReference, NUTRITION_REFERENCES } from './nutritionReferences.ts';
import { beverageEvidence } from './beverageEvidence.ts';
import type { FoodItemCandidate, FoodRecognition } from './foodRecognition.ts';
import type { PortionEvidence } from './portionEvidence.ts';

type WeightRange = [number, number];
type SizedRanges = Record<Exclude<PortionEvidence['size'], 'unknown'>, WeightRange>;
type CountableKind = 'dumpling' | 'bun' | 'egg' | 'sushi';

// Product heuristics in edible g/piece. Overlapping bands accommodate different styles.
// They are plausibility checks, not measured weights or calorie limits.
const PIECE_WEIGHTS: Record<CountableKind, SizedRanges> = {
  dumpling: { small: [8, 18], medium: [15, 32], large: [28, 70] },
  bun: { small: [18, 45], medium: [40, 100], large: [85, 210] },
  egg: { small: [25, 45], medium: [40, 60], large: [55, 85] },
  sushi: { small: [10, 30], medium: [25, 55], large: [45, 110] },
};

// Broad checks for ordinary single-person servings. Large, explicitly evidenced
// portions stay usable as uncertain estimates.
const SERVING_WEIGHTS: Partial<Record<PortionEvidence['kind'], WeightRange>> = {
  staple: [20, 850], mixed: [15, 1200], sauce: [1, 45],
};

function pieceWeights(kind: PortionEvidence['kind']): SizedRanges | undefined {
  switch (kind) {
    case 'dumpling': case 'bun': case 'egg': case 'sushi': return PIECE_WEIGHTS[kind];
    default: return undefined;
  }
}

function referenceFor(food: FoodItemCandidate, portion: PortionEvidence): FoodItemCandidate['nutrition_reference'] {
  const preparation = food.preparation.trim();
  if (portion.kind === 'staple' && /^(白米饭|白米飯|白饭|白飯|米饭|米飯)$/.test(food.display_name)
    && /^(蒸|蒸熟|煮|煮熟|水煮)$/.test(preparation)) return 'plain_rice';
  if (portion.kind === 'egg' && /^(水煮鸡蛋|水煮雞蛋|白煮蛋|水煮蛋|鸡蛋|雞蛋)$/.test(food.display_name)
    && /^(水煮|白煮|水煮全熟|煮熟)$/.test(preparation)) return 'boiled_egg';
}

function nutrientEstimate(food: FoodItemCandidate, portion: PortionEvidence, grams: number, drink: ReturnType<typeof beverageEvidence>) {
  const reference = referenceFor(food, portion);
  if (reference) {
    const { kcal, protein_g, fat_g, carbs_g } = NUTRITION_REFERENCES[reference];
    const factor = grams / 100;
    return { kcal: kcal * factor, protein_g: protein_g * factor, fat_g: fat_g * factor,
      carbs_g: carbs_g * factor, nutrition_reference: reference, nutritionIssue: '' };
  }
  const { kcal, protein_g, fat_g, carbs_g } = food;
  if (kcal === null || protein_g === null || fat_g === null || carbs_g === null) {
    const fallback = namedNutritionReference(food.display_name);
    if (!fallback || drink) return null;
    const density = NUTRITION_REFERENCES[fallback];
    const factor = grams / 100;
    return { kcal: density.kcal * factor, protein_g: density.protein_g * factor, fat_g: density.fat_g * factor,
      carbs_g: density.carbs_g * factor, nutrition_reference: fallback, nutritionIssue: '按常见食物营养参考估算' };
  }
  const macroEnergy = 4 * (protein_g + carbs_g) + 9 * fat_g;
  const tolerance = Math.max(15, Math.max(kcal, macroEnergy) * 0.25);
  const inconsistent = Math.abs(kcal - macroEnergy) > tolerance;
  const factor = grams / food.estimated_portion_g;
  if (!macroEnergy && !kcal && !drink?.zeroAllowed) return null;
  if (drink?.water && (macroEnergy || kcal)) return null;
  if (drink?.label) {
    const proteinFatEnergy = 4 * protein_g + 9 * fat_g;
    // Carbohydrates need not all contribute 4 kcal/g. Retain plausible label values and flag the discrepancy.
    if (drink.labelConflict || (drink.labelKcal !== null && Math.abs(kcal - drink.labelKcal) > Math.max(2, drink.labelKcal * 0.05))
      || kcal + tolerance < proteinFatEnergy || kcal > macroEnergy + tolerance
      || protein_g + fat_g + carbs_g >= food.estimated_portion_g) return null;
  } else if (inconsistent && macroEnergy === 0) return null;
  const nutritionIssue = !inconsistent ? '' : drink?.label
    ? '可读标签热量与宏量换算有差异，保留标签热量'
    : 'AI 热量与宏量营养不符，按宏量营养换算';
  return { kcal: (inconsistent && !drink?.label ? macroEnergy : kcal) * factor, protein_g: protein_g * factor,
    fat_g: fat_g * factor, carbs_g: carbs_g * factor, nutrition_reference: undefined, nutritionIssue };
}

function assessWeight(food: FoodItemCandidate, portion: PortionEvidence) {
  const estimate = food.estimated_portion_g;
  const original = { estimate, low: food.portion_lower_g, high: food.portion_upper_g, issue: '' };
  const sizes = pieceWeights(portion.kind);
  const count = portion.count;
  if (!sizes) {
    const limits = SERVING_WEIGHTS[portion.kind];
    if (limits && (estimate < limits[0] || estimate > limits[1])) {
      if (portion.kind === 'sauce' || estimate > limits[1] * 2) return null;
      return { ...original, issue: '参考份量偏离常见范围' };
    }
    return original;
  }
  if (!count) {
    if (estimate > 1500) return null;
    return { ...original, issue: '可见数量不明，采用有依据的整体份量估算' };
  }
  const typical = portion.size === 'unknown' ? undefined : sizes[portion.size];
  const broad: WeightRange = [sizes.small[0], sizes.large[1]];
  const [min, max] = typical ?? broad;
  const units = portion.unit_g;
  const supportedUnits = units && units[0] >= min && units[1] <= max ? units : undefined;
  const basis = supportedUnits ?? typical;
  const low = count[0] * (basis?.[0] ?? broad[0]);
  const high = count[1] * (basis?.[1] ?? broad[1]);
  if (estimate >= low * 0.85 && estimate <= high * 1.15) {
    if (basis && high <= 5000 && (original.low < low * 0.7 || original.high > high * 1.3)) {
      return { estimate, low: Math.min(estimate, low), high: Math.max(estimate, high),
        issue: '重量范围与数量不符，按可见数量和大小重新估算区间' };
    }
    return { ...original, issue: units && !supportedUnits ? '单件重量与可见大小不一致' : '' };
  }
  if (!basis || high > 5000 || count[1] > count[0] * 2) return null;
  return { estimate: ((count[0] + count[1]) / 2) * ((basis[0] + basis[1]) / 2),
    low, high, issue: '总重与数量或大小不符，按数量与单件份量重新估算' };
}

/** Only apply to a fresh provider response. Stored results remain read-only snapshots. */
export function estimateRecognizedMeal(recognition: FoodRecognition): FoodRecognition {
  const notes: string[] = [];
  const groups = new Set<string>();
  const visualMatches = new Set<string>();
  const highestCounts = new Map<string, number>();
  for (const { portion } of recognition.food_items) {
    if (!portion?.count || !portion.basis) continue;
    highestCounts.set(portion.group, Math.max(highestCounts.get(portion.group) ?? 0, portion.count[0]));
  }
  let portionWarning = false;
  const foodItems: FoodItemCandidate[] = [];
  const excluded = [...(recognition.excluded_items ?? [])];
  for (const food of excluded) {
    const scope = food.portion.scope;
    const reason = scope === 'background' ? '背景食物未计入'
      : scope === 'duplicate' ? '重复识别未计入' : '摄入归属或份量不明，未计入';
    if (scope === 'shared' || scope === 'uncertain') portionWarning = true;
    notes.push(`${food.display_name}：${reason}`.slice(0, 200));
  }
  for (const food of recognition.food_items) {
    // Legacy responses have no evidence on which to re-estimate. Never trust a provider-supplied reference.
    const portion = food.portion;
    if (!portion) {
      portionWarning = true;
      notes.push('旧格式候选缺少区域和份量依据');
      foodItems.push({ ...food, nutrition_reference: undefined });
      continue;
    }
    const note = (reason: string) => notes.push(`${food.display_name}：${reason}`.slice(0, 200));
    const exclude = (scope: 'duplicate' | 'uncertain', reason: string, weightEstimable = false) => {
      note(reason);
      excluded.push({ display_name: food.display_name, visual_evidence: food.visual_evidence,
        preparation: food.preparation, exclusion_reason: reason, portion: { ...portion, scope },
        ...(scope === 'uncertain' ? { portion_estimable: weightEstimable, intake_estimable: weightEstimable } : {}) });
      if (scope === 'uncertain') portionWarning = true;
    };
    const visualKey = JSON.stringify([
      portion.region, portion.kind, food.preparation, food.visual_evidence, portion.count ?? food.display_name,
    ]);
    const corroboratedMatch = food.visual_evidence.length >= 8 && visualMatches.has(visualKey);
    if (groups.has(portion.group) || corroboratedMatch) {
      exclude('duplicate', '同一份食物已计入，重复候选已忽略');
      continue;
    }
    // A clearly smaller subset can precede its full serving even when both are labeled meal.
    if (portion.count && portion.count[1] < (highestCounts.get(portion.group) ?? 0)) {
      exclude('duplicate', '候选数量仅覆盖同组完整份量的一部分');
      continue;
    }
    if (!portion.basis) {
      exclude('uncertain', '缺少份量依据，未计入');
      continue;
    }
    const drink = beverageEvidence(food, portion);
    if (drink?.conflict) {
      exclude('uncertain', '饮料估算重量与参考容量冲突，暂未计入');
      continue;
    }
    const weight = assessWeight(food, portion);
    const nutrition = weight && nutrientEstimate(food, portion, weight.estimate, drink);
    const wholeDish = portion.scope === 'whole_dish';
    if (!weight || !nutrition || (wholeDish && (!food.visual_evidence || weight.low >= weight.high || nutrition.kcal / weight.estimate > 6))) {
      exclude('uncertain', wholeDish ? '缺少可信的整道菜估算依据，未计入'
        : drink?.label ? '饮料标签热量或宏量营养明显冲突，暂未计入'
          : weight ? '缺少可靠的营养依据，未计入' : '无法可靠估算份量，未计入', !!weight && !wholeDish);
      continue;
    }
    if (wholeDish) {
      portionWarning = true;
      note('整道菜为粗略估算，可按实际摄入比例调整');
    }
    groups.add(portion.group);
    visualMatches.add(visualKey);
    const { nutritionIssue, ...nutrients } = nutrition;
    const methodConflict = portion.kind === 'dumpling'
      && (/煎|鍋貼|锅贴/.test(food.display_name) && /水煮|清蒸/.test(food.preparation)
        || /水饺|水餃/.test(food.display_name) && /煎|炸/.test(food.preparation));
    if (drink && !drink.uncertain) note('按包装标注容量记录参考份量，可按实际饮用量调整');
    if (weight.issue || nutritionIssue || drink?.uncertain || methodConflict || food.needs_user_confirmation) {
      portionWarning = true;
      if (weight.issue) note(weight.issue);
      if (nutritionIssue) note(nutritionIssue);
      if (drink?.uncertain) note('参考容量为粗估，可按实际饮用量调整');
      if (methodConflict) note('名称与烹饪方式线索冲突，营养估算不确定');
    }
    foodItems.push({ ...food, ...nutrients, estimated_portion_g: weight.estimate,
      portion_lower_g: weight.low, portion_upper_g: weight.high });
  }
  return { ...recognition, food_items: foodItems, excluded_items: excluded.length ? excluded : undefined,
    uncertainty_notes: [...new Set([...notes, ...recognition.uncertainty_notes])].slice(0, 10),
    ...(portionWarning || recognition.shared_plate_or_portion_ambiguous ? { portion_warning: true } : { portion_warning: undefined }) };
}
