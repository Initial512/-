import { isCentralMealFormat, unestimatedFoods, validateCentralMealRecognition, validateFoodRecognition, type ParseResult } from '../../domain/recognition/foodRecognition.ts';
import { estimateRecognizedMeal } from '../../domain/recognition/portionValidation.ts';
export type { FoodItemCandidate, FoodRecognition, ParseResult } from '../../domain/recognition/foodRecognition.ts';

/** 去掉模型可能包裹的 ```json 代码块围栏 */
export function stripCodeFence(content: string): string {
  const t = content.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  return m?.[1] ?? t;
}

function parse(content: string, validate: (raw: unknown) => ParseResult): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(stripCodeFence(content));
  } catch {
    return { ok: false, reason: '不是合法 JSON' };
  }
  return validate(raw);
}

export function parseFoodRecognition(content: string, options: { requirePortion?: boolean } = {}): ParseResult {
  return parse(content, raw => validateFoodRecognition(raw, options));
}

export function parseCentralMealRecognition(content: string): ParseResult {
  return parse(content, validateCentralMealRecognition);
}

/** Decode a fresh response into the snapshot consumed by the existing recognition flows. */
export function parseProviderFoodRecognition(content: string): ParseResult {
  return parse(content, raw => {
    if (raw && typeof raw === 'object' && 'format' in raw && isCentralMealFormat(raw.format)) {
      return validateCentralMealRecognition(raw);
    }
    const legacy = validateFoodRecognition(raw, { requirePortion: true });
    return legacy.ok ? { ok: true, value: estimateRecognizedMeal(legacy.value) } : legacy;
  });
}


/* ---------- W1-01（F-01）：识别结果是否可靠，只读摘要 ---------- */

export type RecognitionQuality = 'none' | 'reliable' | 'unreliable' | 'invalid';

export interface RecognitionSummary {
  quality: RecognitionQuality;
  candidateCount: number;
  unestimatedCount?: number;
}

export const NO_RECOGNITION: RecognitionSummary = { quality: 'none', candidateCount: 0 };

/** 只认 completed 任务里能通过本文件校验器的结果；其他一律不是识别依据。 */
export function summarizeRecognition(jobState: string | null | undefined, resultJson: string | null | undefined): RecognitionSummary {
  if (jobState !== 'completed' || !resultJson) return NO_RECOGNITION;
  let parsed: ReturnType<typeof parseFoodRecognition>;
  try { parsed = parseFoodRecognition(resultJson); } catch { return { quality: 'invalid', candidateCount: 0 }; }
  if (!parsed.ok) return { quality: 'invalid', candidateCount: 0 };
  const unestimatedCount = unestimatedFoods(parsed.value).length;
  return { quality: parsed.value.unreliable_image ? 'unreliable' : 'reliable', candidateCount: parsed.value.food_items.length,
    ...(unestimatedCount ? { unestimatedCount } : {}) };
}
