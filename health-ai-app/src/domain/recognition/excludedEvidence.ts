import type { ExcludedFood } from './foodRecognition.ts';

export interface EvidenceSummary {
  excluded: ExcludedFood[];
  portionWarning: boolean;
}

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function evidenceKey(item: ExcludedFood): string {
  return `${normalizeName(item.display_name)}|${item.portion.scope}|${normalizeName(item.visual_evidence ?? '')}`;
}

function isExcludedFood(value: unknown): value is ExcludedFood {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as { display_name?: unknown; visual_evidence?: unknown; portion?: unknown };
  if (typeof item.display_name !== 'string' || !item.display_name.trim()) return false;
  if (!item.portion || typeof item.portion !== 'object' || Array.isArray(item.portion)) return false;
  const portion = item.portion as { group?: unknown; scope?: unknown };
  return typeof portion.group === 'string' && typeof portion.scope === 'string';
}

/** Read current and carried excluded evidence from a stored result without trusting unknown shapes. */
export function excludedItemsFromJson(value: unknown): ExcludedFood[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const raw = value as { excluded_items?: unknown; carried_excluded_items?: unknown };
  return [...(Array.isArray(raw.excluded_items) ? raw.excluded_items : []),
    ...(Array.isArray(raw.carried_excluded_items) ? raw.carried_excluded_items : [])].filter(isExcludedFood);
}

/** Shared/uncertain evidence only; drop names already counted and repeated evidence. */
export function visibleExcludedEvidence(items: readonly ExcludedFood[], countedNames: readonly string[] = []): ExcludedFood[] {
  const counted = new Set(countedNames.map(normalizeName).filter(Boolean));
  const seen = new Set<string>();
  const result: ExcludedFood[] = [];
  for (const item of items) {
    if (item.portion.scope !== 'shared' && item.portion.scope !== 'uncertain') continue;
    if (counted.has(normalizeName(item.display_name))) continue;
    const key = evidenceKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

/**
 * Keep prior excluded evidence when an accepted append/replace becomes the active result.
 * Original job JSONs stay untouched; this only carries a deduplicated presentation copy.
 */
export function carriedExcludedEvidence(
  priorJson: string | null | undefined,
  currentExcluded: readonly ExcludedFood[],
  countedNames: readonly string[],
): { carried: ExcludedFood[]; portionWarning: boolean } {
  let prior: unknown = null;
  try { prior = priorJson ? JSON.parse(priorJson) : null; } catch { prior = null; }
  const priorItems = excludedItemsFromJson(prior);
  const currentKeys = new Set(currentExcluded.map(evidenceKey));
  const carried = visibleExcludedEvidence(priorItems.filter(item => !currentKeys.has(evidenceKey(item))), countedNames).slice(0, 20);
  const portionWarning = !!prior && typeof prior === 'object' && (prior as { portion_warning?: unknown }).portion_warning === true;
  return { carried, portionWarning };
}
