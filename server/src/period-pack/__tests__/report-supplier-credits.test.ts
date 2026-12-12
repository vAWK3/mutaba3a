import { describe, expect, it } from 'vitest';
import type { ExpenseCreditInRange } from '../../repositories/ports.js';
import { totalsByCurrency } from '../report.js';

const credit: ExpenseCreditInRange = { applicationId: 'a1', expenseId: 'e1', currency: 'ILS', amountMinor: 20000n, appliedOn: '2026-12-05', categoryId: 'cat', vendorId: 'v', vendor: 'Print House', customerId: null, projectId: null };

describe('MUT-1810: the period pack nets supplier credits on expenses', () => {
  it('the period pack\'s totals are net of credits; the expense count and VAT stay', () => {
    const totals = new Map(totalsByCurrency({ expenses: [{ record: { currency: 'ILS', amountMinor: 117000n, vatMinor: 17000n } }] as never, income: [], supplierCredits: [{ ref: 'C0001', credit, vendor: null, category: null, client: null, project: null }] }));
    expect(totals.get('ILS')).toMatchObject({ expenses: 1, gross: 97000n, vat: 17000n });
  });
});
