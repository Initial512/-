import assert from 'node:assert/strict';

/** Extract a source region only when both delimiters exist in the expected order. */
export function sourceSection(source: string, startMarker: string, endMarker: string, label: string): string {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `${label}: start anchor not found: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end >= 0, `${label}: end anchor not found after start: ${endMarker}`);
  assert.ok(end > start, `${label}: end anchor must follow start anchor`);
  return source.slice(start, end);
}
