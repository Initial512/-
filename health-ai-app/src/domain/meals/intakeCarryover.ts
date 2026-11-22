import { INTAKE_PORTIONS, type IntakePortion } from './intakePortion.ts';

/** Old active food used only to decide whether a re-recognized food may keep its intake ratio. */
export interface CarryoverOldFood {
  display_name: string;
  intake_ratio: number;
  source_photo_id: string | null;
}

export interface CarryoverWarning {
  display_name: string;
  previous_ratios: IntakePortion[];
}

export interface IntakeCarryoverPlan {
  /** One ratio per new food, aligned by index. */
  ratios: IntakePortion[];
  /** Non-1 ratios that could not be matched safely; the UI must not reset them silently. */
  warnings: CarryoverWarning[];
}

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function portionValue(value: number): IntakePortion | null {
  return INTAKE_PORTIONS.some(option => option.value === value) ? value as IntakePortion : null;
}

/**
 * Partial correction replaces only the selected photo's food rows. Preserve a ratio only when the
 * old and new names are unique within that photo. Anything ambiguous stays at 1 and is reported,
 * never guessed. Full re-recognition does not use this planner: every new food starts at 1 and
 * never inherits a user-edited ratio.
 */
export function planIntakeCarryover(
  oldFoods: readonly CarryoverOldFood[],
  newNames: readonly string[],
  sourcePhotoId: string | null,
): IntakeCarryoverPlan {
  const eligible = oldFoods.filter(food => food.source_photo_id === sourcePhotoId && portionValue(food.intake_ratio) !== null);
  const oldByName = new Map<string, CarryoverOldFood[]>();
  const newIndicesByName = new Map<string, number[]>();
  for (const food of eligible) {
    const key = normalizeName(food.display_name);
    const list = oldByName.get(key);
    if (list) list.push(food); else oldByName.set(key, [food]);
  }
  newNames.forEach((name, index) => {
    const key = normalizeName(name);
    const list = newIndicesByName.get(key);
    if (list) list.push(index); else newIndicesByName.set(key, [index]);
  });

  const warnings = new Map<string, Set<IntakePortion>>();
  const warn = (name: string, ratios: IntakePortion[]) => {
    const set = warnings.get(name) ?? new Set<IntakePortion>();
    ratios.forEach(ratio => set.add(ratio));
    warnings.set(name, set);
  };
  const ratios = newNames.map(name => {
    const key = normalizeName(name);
    const olds = oldByName.get(key) ?? [];
    const newCount = (newIndicesByName.get(key) ?? []).length;
    if (olds.length === 1 && newCount === 1) return portionValue(olds[0]!.intake_ratio)!;
    if (olds.length > 0) {
      const previous = olds.map(food => portionValue(food.intake_ratio)!).filter(ratio => ratio !== 1);
      if (previous.length) warn(name, previous);
    }
    return 1;
  });
  return { ratios, warnings: [...warnings].map(([display_name, values]) => ({ display_name, previous_ratios: [...values] })) };
}

/** Read the non-blocking warning saved by re-recognition; malformed history is ignored. */
export function carryoverWarnings(json: string | null | undefined): CarryoverWarning[] {
  try {
    const value = JSON.parse(json ?? '{}') as { ratio_carryover?: { reset?: unknown } };
    const reset = value.ratio_carryover?.reset;
    if (!Array.isArray(reset)) return [];
    return reset.flatMap(entry => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
      const item = entry as { display_name?: unknown; previous_ratios?: unknown };
      if (typeof item.display_name !== 'string' || !item.display_name.trim() || !Array.isArray(item.previous_ratios)) return [];
      const previous = item.previous_ratios.filter((ratio): ratio is IntakePortion => typeof ratio === 'number' && portionValue(ratio) !== null);
      return previous.length ? [{ display_name: item.display_name.trim(), previous_ratios: previous }] : [];
    }).slice(0, 10);
  } catch {
    return [];
  }
}
