import type { StoredAllocationCheck, UpdateExpensePatch } from './ports.js';

/**
 * MUT-574 phase 2 (ADR-629): the columns an expense keeps of its last allocation check, shared by the memory and
 * Postgres stores so both write and clear them alike.
 */
export interface AllocationCheckColumns {
  allocationCheckStatus: string | null;
  allocationCheckReason: string | null;
  allocationCheckFields: string[];
  allocationCheckedAt: Date | null;
}

export const NO_ALLOCATION_CHECK: AllocationCheckColumns = { allocationCheckStatus: null, allocationCheckReason: null, allocationCheckFields: [], allocationCheckedAt: null };

export function allocationCheckColumns(check: StoredAllocationCheck | null): AllocationCheckColumns {
  if (!check) return { ...NO_ALLOCATION_CHECK, allocationCheckFields: [] };
  return {
    allocationCheckStatus: check.status,
    allocationCheckReason: check.status === 'couldnt_check' ? check.reason : null,
    allocationCheckFields: check.status === 'mismatch' ? [...check.fields] : [],
    allocationCheckedAt: check.at,
  };
}

/** What a check compares (`expectedOf` in routes/allocation-check.ts) plus the number itself. */
const COMPARED: ReadonlyArray<keyof UpdateExpensePatch> = ['allocationNumber', 'vendorId', 'occurredOn', 'amountMinor', 'currency', 'netMinor', 'vatMinor'];

/** True when an edit touches the number or a compared field: the stored answer no longer describes the expense. */
export function clearsAllocationCheck(patch: UpdateExpensePatch): boolean {
  return COMPARED.some((k) => patch[k] !== undefined);
}
