import type { AccountantClientWithStats, TaxIdentityField } from '../../api/client';
import { maskedId } from '../../data/taxIdentityRules';

/**
 * MUT-1412 (epic MUT-1400): what the desk's table and the client drawer show of a client's registration details. Pure.
 * A value the grant does not allow, or that was never given, is `null` and shows as a dash (never hidden).
 */
export type DeskRegistration = NonNullable<AccountantClientWithStats['identity']>;

export const identityOf = (client: Pick<AccountantClientWithStats, 'identity'> | null): DeskRegistration | null => client?.identity ?? null;

/** The registration fields the client changed since this accountant last opened them (empty when none or not readable). */
export const changedByClientOf = (client: Pick<AccountantClientWithStats, 'identity'> | null): ReadonlySet<TaxIdentityField> => new Set(identityOf(client)?.changedByClient ?? []);

/** The ID / company number cell: the company number when it has one, else the ID as its last four. */
export function registrationOf(client: Pick<AccountantClientWithStats, 'identity'> | null): { value: string | null; field: 'companyNumber' | 'idNumber' | null } {
  const identity = identityOf(client);
  if (identity?.companyNumber) return { value: identity.companyNumber, field: 'companyNumber' };
  if (identity?.idLast4) return { value: maskedId(identity.idLast4), field: 'idNumber' };
  return { value: null, field: null };
}

export type DeskSort = 'urgency' | 'number' | 'name';

/** Sort rows by No. (numbered first, ascending) or by name; urgency stays the desk's own order. */
export function sortRows<T extends { name: string; client: Pick<AccountantClientWithStats, 'clientNumber'> | null }>(rows: readonly T[], sort: DeskSort): T[] {
  if (sort === 'urgency') return [...rows];
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  if (sort === 'name') return [...rows].sort(byName);
  return [...rows].sort((a, b) => {
    const x = a.client?.clientNumber ?? null;
    const y = b.client?.clientNumber ?? null;
    if (x === null && y === null) return byName(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return x - y || byName(a, b);
  });
}

/** The ranges as the first-run row says them: "100 companies · 200 licensed · …". */
export const RANGE_ORDER = ['COMPANY', 'LICENSED', 'EXEMPT', 'PARTNERSHIP', 'NONPROFIT', 'OTHER'] as const;

/** Rows' numbers that lie outside their category's range, so the table can mark them. */
export const numberOutOfRange = (client: Pick<AccountantClientWithStats, 'numberOutOfRange'> | null): boolean => client?.numberOutOfRange === true;
