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
  /** `record` is null when nothing was saved yet: documents went out under another country first (MUT-2743). */
  | { kind: 'country_locked'; record: BillingDetailsRecord | null };

export interface BillingDetailsRepository {
  /** MUT-2420: the server's BILLING_DETAILS_DUE, its last day at 00:00 UTC; null = no deadline. A value, not a call. */
  readonly due: Date | null;
  get(organizationId: string): Promise<BillingDetailsRecord | null>;
  /** MUT-2420: which of these are a business with an owner of its own (none Malafat runs) and no confirmed billing details. */
  owing(organizationIds: readonly string[]): Promise<string[]>;
  /**
   * Saves and confirms. `expectedVersion` 0 creates. The country of confirmed details can't change once the business has
   * an issued document, and a first confirmation names the country of its documents (MUT-2743); `issuing.issue` stamps the lock in its own transaction.
   */
  save(input: { organizationId: string; details: BillingDetailsInput; expectedVersion: number; userId: string; at: Date }): Promise<SaveBillingDetailsResult>;
}

/** MUT-2420: a new business's row, confirmed as it is made (`organizations.createOwned`). */
export const confirmedAtCreation = (organizationId: string, details: BillingDetailsInput, userId: string, at: Date): BillingDetailsRecord => ({ ...details, organizationId, confirmedAt: at, confirmedByUserId: userId, countryLockedAt: null, version: 1, createdAt: at, updatedAt: at });

/** MUT-2438: whether a save changes what partner apps read (the country, or that it is confirmed). */
export const countryMoved = (current: BillingDetailsRecord | null, details: Pick<BillingDetailsInput, 'country'>): boolean => !(current?.confirmedAt && current.country === details.country);

/** One rule for both stores: what a save becomes, given the row as locked and the country of the last document issued (null: none). */
export function planBillingSave(current: BillingDetailsRecord | null, details: BillingDetailsInput, expectedVersion: number, issuedCountry: string | null, at: Date): { kind: 'write'; countryLockedAt: Date | null } | Exclude<SaveBillingDetailsResult, { kind: 'saved' }> {
  if ((current?.version ?? 0) !== expectedVersion) return { kind: 'stale', record: current };
  const lockedTo = current?.confirmedAt ? (current.countryLockedAt || issuedCountry !== null ? current.country : null) : issuedCountry;
  if (lockedTo !== null && lockedTo !== details.country) return { kind: 'country_locked', record: current };
  return { kind: 'write', countryLockedAt: current?.countryLockedAt ?? (issuedCountry !== null ? at : null) };
}
