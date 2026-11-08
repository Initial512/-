export const INTAKE_PORTIONS = [
  { value: 0.25, label: '¼ 份' },
  { value: 0.5, label: '½ 份' },
  { value: 1, label: '1 份' },
] as const;

export type IntakePortion = typeof INTAKE_PORTIONS[number]['value'];
