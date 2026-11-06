/** 解释已保存的识别结果，供餐食视图使用。 */
import { parseFoodRecognition } from '../infrastructure/deepseek/foodRecognition.ts';
export { NO_RECOGNITION, summarizeRecognition } from '../infrastructure/deepseek/foodRecognition.ts';
export type { RecognitionQuality, RecognitionSummary } from '../infrastructure/deepseek/foodRecognition.ts';

export function recognitionFromRow(row?: { result_json?: string | null } | null) {
  if (!row?.result_json) return null;
  const parsed = parseFoodRecognition(row.result_json);
  return parsed.ok ? parsed.value : null;
}
