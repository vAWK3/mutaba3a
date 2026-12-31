import { countryMoved, planBillingSave, type BillingDetailsRecord, type BillingDetailsRepository } from '../billing-details/records.js';

/** MUT-2418 (ADR-785): billing details in the store's own map. */
export function memoryBillingDetails(rows: Map<string, BillingDetailsRecord>, issuedCountry: (organizationId: string) => string | null, owes: (organizationId: string) => boolean, changed: (organizationId: string, at: Date) => void): BillingDetailsRepository {
  return {
    due: null,
    owing: async (organizationIds) => organizationIds.filter((id) => owes(id) && !rows.get(id)?.confirmedAt),
    get: async (organizationId) => {
      const row = rows.get(organizationId);
      return row ? { ...row } : null;
    },
    save: async ({ organizationId, details, expectedVersion, userId, at }) => {
      const current = rows.get(organizationId) ?? null;
      const plan = planBillingSave(current, details, expectedVersion, issuedCountry(organizationId), at);
      if (plan.kind !== 'write') return { kind: plan.kind, record: plan.record && { ...plan.record } } as typeof plan;
      const record: BillingDetailsRecord = { ...details, organizationId, confirmedAt: at, confirmedByUserId: userId, countryLockedAt: plan.countryLockedAt, version: expectedVersion + 1, createdAt: current?.createdAt ?? at, updatedAt: at };
      rows.set(organizationId, record);
      if (countryMoved(current, details)) changed(organizationId, at);
      return { kind: 'saved', record: { ...record } };
    },
  };
}

/** MUT-2743: the confirmed country when it isn't the document's (Postgres: `lockBillingCountryTx`). */
export function otherConfirmedCountry(rows: Map<string, BillingDetailsRecord>, organizationId: string, country: string): string | null {
  const row = rows.get(organizationId);
  return row?.confirmedAt && row.country !== country ? row.country : null;
}

/** The first issued document locks a confirmed country (Postgres: `lockBillingCountryTx`). */
export function lockMemoryBillingCountry(rows: Map<string, BillingDetailsRecord>, organizationId: string, at: Date): void {
  const row = rows.get(organizationId);
  if (row?.confirmedAt && !row.countryLockedAt) rows.set(organizationId, { ...row, countryLockedAt: at });
}
