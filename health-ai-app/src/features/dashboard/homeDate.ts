/** null follows the current statistics day; an explicit past choice stays fixed. */
export function resolveHomeDate(selected: string | null, today: string): string {
  return selected && selected < today ? selected : today;
}
