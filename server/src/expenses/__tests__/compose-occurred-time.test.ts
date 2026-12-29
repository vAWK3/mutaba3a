import { describe, expect, it } from 'vitest';
import type { ExpenseRecord } from '../../repositories/ports.js';
import { packFor } from '../../jurisdictions/index.js';
import { expensePatch } from '../compose.js';

const rules = packFor('IL');

/** MUT-1059: the printed time belongs to the printed date. */
const existing = (occurredTime: string | null): ExpenseRecord =>
  ({ id: 'e1', organizationId: 'o1', occurredOn: '2026-10-28', occurredTime, amountMinor: 1540n, currency: 'ILS', title: null, vendor: null, vendorId: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, version: 1, createdAt: new Date(0), updatedAt: new Date(0), deletedAt: null }) satisfies ExpenseRecord;
const today = '2026-12-03';

describe('expensePatch occurredTime', () => {
  it('leaves the time alone when the date is not changed', () => {
    expect(expensePatch(rules, existing('14:32'), today, { title: 'x' }).occurredTime).toBeUndefined();
    expect(expensePatch(rules, existing('14:32'), today, { occurredOn: '2026-10-28' }).occurredTime).toBeUndefined();
  });

  it('clears the time when the date moves and no new time comes with it', () => {
    expect(expensePatch(rules, existing('14:32'), today, { occurredOn: '2026-10-29' }).occurredTime).toBeNull();
    expect(expensePatch(rules, existing(null), today, { occurredOn: '2026-10-29' }).occurredTime).toBeUndefined();
  });

  it('sets, replaces or clears it when sent', () => {
    expect(expensePatch(rules, existing(null), today, { occurredTime: '09:05' }).occurredTime).toBe('09:05');
    expect(expensePatch(rules, existing('14:32'), today, { occurredOn: '2026-10-29', occurredTime: '08:00' }).occurredTime).toBe('08:00');
    expect(expensePatch(rules, existing('14:32'), today, { occurredTime: null }).occurredTime).toBeNull();
  });
});
