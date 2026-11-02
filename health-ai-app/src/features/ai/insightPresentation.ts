import type { RecognitionQuality } from '../../infrastructure/deepseek/foodRecognition.ts';
import type { MealStatusView } from '../meals/mealStatus.ts';

/** Candidate names are only presented as food when the existing status regards them as reliable. */
export function insightTitle(status: MealStatusView, names: readonly string[], quality: RecognitionQuality): string {
  return quality === 'reliable' && ['needs_rerecognition', 'estimated'].includes(status.kind) && names.length
    ? names.join('、') : status.headline ?? '餐食识别';
}
