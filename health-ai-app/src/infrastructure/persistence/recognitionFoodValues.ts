import type { FoodItemCandidate } from '../../domain/recognition/foodRecognition.ts';
import { NUTRITION_REFERENCES } from '../../domain/recognition/portionValidation.ts';

/** SQL values shared by initial recognition, append, and replacement snapshots. */
export function recognitionFoodValues(food: FoodItemCandidate, aiSource: string, promptVersion: string, notes: string[]) {
  const reference = food.nutrition_reference && NUTRITION_REFERENCES[food.nutrition_reference];
  const kcal = food.kcal!;
  // Historical results lacked portion evidence and used a point estimate for both bounds.
  const density = kcal / food.estimated_portion_g;
  return [
    kcal,
    food.portion ? Math.min(kcal, food.portion_lower_g * density) : kcal,
    food.portion ? Math.max(kcal, food.portion_upper_g * density) : kcal,
    food.protein_g!, food.fat_g!, food.carbs_g!,
    reference ? 'database' : 'ai_fallback',
    reference ? reference.id : aiSource,
    reference ? 'usda-sr-legacy' : promptVersion,
    JSON.stringify(notes),
  ];
}
