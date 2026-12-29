/** MUT-2418 (ADR-785): a business's own billing address; its country is the business's jurisdiction once confirmed. */
export interface BillingDetailsInput {
  legalName: string;
  addressLine1: string;
  city: string;
  postalCode: string | null;
  /** ISO 3166-1 alpha-2. */
  country: string;
  taxNumber: string | null;
}

export type BillingDetailsRecord = { [K in keyof BillingDetailsInput]: BillingDetailsInput[K] | null } & {
  organizationId: string;
  /** Null = a prepared draft: the business works as before until its owner confirms. */
  confirmedAt: Date | null;
  confirmedByUserId: string | null;
  countryLockedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

export type SaveBillingDetailsResult =
  | { kind: 'saved'; record: BillingDetailsRecord }
  /** `record` is null when an If-Match was sent and nothing is saved yet. */
  | { kind: 'stale'; record: BillingDetailsRecord | null }
  | { kind: 'country_locked'; record: BillingDetailsRecord };

export interface BillingDetailsRepository {
  get(organizationId: string): Promise<BillingDetailsRecord | null>;
  /**
   * Saves and confirms. `expectedVersion` 0 creates. The country of confirmed details can't change once the business has
   * an issued document; `issuing.issue` stamps the lock in its own transaction.
   */
  save(input: { organizationId: string; details: BillingDetailsInput; expectedVersion: number; userId: string; at: Date }): Promise<SaveBillingDetailsResult>;
}

/** One rule for both stores: what a save becomes, given the row as locked and whether a document was issued. */
export function planBillingSave(current: BillingDetailsRecord | null, details: BillingDetailsInput, expectedVersion: number, hasIssued: boolean, at: Date): { kind: 'write'; countryLockedAt: Date | null } | Exclude<SaveBillingDetailsResult, { kind: 'saved' }> {
  if ((current?.version ?? 0) !== expectedVersion) return { kind: 'stale', record: current };
  if (current?.confirmedAt && current.country !== details.country && (current.countryLockedAt || hasIssued)) return { kind: 'country_locked', record: current };
  return { kind: 'write', countryLockedAt: current?.countryLockedAt ?? (hasIssued ? at : null) };
}
