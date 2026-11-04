/** Display only: never write these names back to recognition or persistence. */
export function displayFoodName(name: string): string {
  let depth = 0;
  let visible = '';
  for (const char of name) {
    if (char === '(' || char === '（') depth++;
    else if (char === ')' || char === '）') depth = Math.max(0, depth - 1);
    else if (depth === 0) visible += char;
  }
  return visible.trim() || name;
}

/** Count cleaned names in first-occurrence order, preserving the caller's separator. */
export function formatMealTitle(names: readonly string[], separator = '、'): string {
  const counts = new Map<string, number>();
  for (const raw of names) {
    const name = displayFoodName(raw);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return Array.from(counts, ([name, count]) => count > 1 ? `${name} ×${count}` : name).join(separator);
}
