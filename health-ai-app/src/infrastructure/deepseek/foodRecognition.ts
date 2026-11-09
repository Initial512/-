import { unestimatedFoods, validateFoodRecognition, type ParseResult } from '../../domain/recognition/foodRecognition.ts';
export type { FoodItemCandidate, FoodRecognition, ParseResult } from '../../domain/recognition/foodRecognition.ts';

/** 去掉模型可能包裹的 ```json 代码块围栏 */
export function stripCodeFence(content: string): string {
  const t = content.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  return m?.[1] ?? t;
}

export function parseFoodRecognition(content: string, options: { requirePortion?: boolean } = {}): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(stripCodeFence(content));
  } catch {
    return { ok: false, reason: '不是合法 JSON' };
  }
  return validateFoodRecognition(raw, options);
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
