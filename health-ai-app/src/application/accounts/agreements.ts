export const CURRENT_AGREEMENTS = {
  terms_version: '2026-11-23.1',
  privacy_version: '2026-11-23.1',
} as const;

export interface AgreementReceipt {
  terms_version: string;
  privacy_version: string;
  accepted_at: number;
}

export function isAgreementReceipt(value: unknown): value is AgreementReceipt {
  const receipt = value as Partial<AgreementReceipt> | null;
  return !!receipt && typeof receipt.terms_version === 'string' && typeof receipt.privacy_version === 'string'
    && typeof receipt.accepted_at === 'number' && Number.isSafeInteger(receipt.accepted_at) && receipt.accepted_at > 0;
}

export function hasCurrentAgreements(receipt: AgreementReceipt | null | undefined): boolean {
  return !!receipt && receipt.terms_version === CURRENT_AGREEMENTS.terms_version
    && receipt.privacy_version === CURRENT_AGREEMENTS.privacy_version;
}
