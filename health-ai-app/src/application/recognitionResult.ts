/** 解释已保存的识别结果，供餐食视图使用。 */
import { parseFoodRecognition } from '../infrastructure/deepseek/foodRecognition.ts';
import { excludedItemsFromJson, type EvidenceSummary } from '../domain/recognition/excludedEvidence.ts';
export { NO_RECOGNITION, summarizeRecognition } from '../infrastructure/deepseek/foodRecognition.ts';
export type { RecognitionQuality, RecognitionSummary } from '../infrastructure/deepseek/foodRecognition.ts';

export function recognitionFromRow(row?: { result_json?: string | null } | null) {
  if (!row?.result_json) return null;
  const parsed = parseFoodRecognition(row.result_json);
  return parsed.ok ? parsed.value : null;
}

/** Active result plus carried evidence from accepted append/replace jobs. */
export function excludedEvidenceFromRow(row?: { result_json?: string | null } | null): EvidenceSummary {
  if (!row?.result_json) return { excluded: [], portionWarning: false };
  let raw: unknown = null;
  try { raw = JSON.parse(row.result_json); } catch { return { excluded: [], portionWarning: false }; }
  const parsed = parseFoodRecognition(row.result_json);
  const portionWarning = !!raw && typeof raw === 'object' && (raw as { portion_warning?: unknown }).portion_warning === true;
  return {
    excluded: excludedItemsFromJson(raw),
    portionWarning: portionWarning || (parsed.ok && parsed.value.portion_warning === true),
  };
}
