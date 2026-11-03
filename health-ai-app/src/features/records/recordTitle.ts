/** List-only title: keep the stored recognition and detail presentation untouched. */
export function formatRecordTitle(title: string): string {
  const stack: { mark: string; index: number }[] = [];
  const pairs = new Map<number, number>();
  for (let index = 0; index < title.length; index++) {
    const mark = title.charAt(index);
    if (mark === '(' || mark === '（') stack.push({ mark, index });
    else if (mark === ')' || mark === '）') {
      const open = stack.at(-1);
      if (open && ((open.mark === '(' && mark === ')') || (open.mark === '（' && mark === '）'))) {
        pairs.set(open.index, index);
        stack.pop();
      }
    }
  }

  let visible = '';
  for (let index = 0; index < title.length; index++) {
    const end = pairs.get(index);
    if (end !== undefined) index = end;
    // Unmatched delimiters are discarded, but their text is retained.
    else if (!'()（）'.includes(title.charAt(index))) visible += title.charAt(index);
  }

  return visible
    .replace(/\s+/gu, ' ')
    .replace(/\s*([、，,；;：:。.!！?？/／|｜·•…—-])\s*/gu, '$1')
    .replace(/[、，,；;：:。.!！?？/／|｜·•…—-]{2,}/gu, (run) => run.includes('、') ? '、' : run.charAt(0))
    .replace(/^[、，,；;：:。.!！?？/／|｜·•…—-]+|[、，,；;：:。.!！?？/／|｜·•…—-]+$/gu, '')
    .trim() || '餐食记录';
}
