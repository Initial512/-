export const PORTION_KINDS = ['dumpling', 'bun', 'egg', 'sushi', 'staple', 'mixed', 'sauce', 'other'] as const;
export const PORTION_SIZES = ['small', 'medium', 'large', 'unknown'] as const;
export const PORTION_SCOPES = ['meal', 'whole_dish', 'background', 'shared', 'uncertain', 'duplicate'] as const;

export interface PortionEvidence {
  /** ID for one physical serving within this image, independent of color or name. */
  group: string;
  region: string;
  scope: typeof PORTION_SCOPES[number];
  kind: typeof PORTION_KINDS[number];
  size: typeof PORTION_SIZES[number];
  count?: [number, number];
  unit_g?: [number, number];
  basis: string;
}
