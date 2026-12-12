import { describe, expect, it } from 'vitest';
import { vatRowsOf } from '../../summaries/vat-summary.js';
import type { SupplierCreditApplicationRecord, SupplierCreditRecord } from '../../repositories/ports.js';
import { supplierCreditVatEffect } from '../vat-effect.js';

const credit: SupplierCreditRecord = { id: 'c', organizationId: 'o', vendorId: 'v', vendor: 'V', currency: 'ILS', amountMinor: 11700n, appliedMinor: 11700n, issueDate: '2026-12-05', reference: null, referencedNumber: null, netMinor: 10000n, vatMinor: 1700n, status: 'APPLIED', createdByUserId: null, version: 2, createdAt: new Date(0), updatedAt: new Date(0) };
const application: SupplierCreditApplicationRecord = { id: 'a', organizationId: 'o', creditId: 'c', billId: 'b', expenseId: null, amountMinor: 11700n, appliedOn: '2026-12-05', createdByUserId: null, createdAt: new Date(0), reversedAt: null, reversedByUserId: null };

describe('MUT-1800 (T8): the VAT seam does nothing until MUT-1811 (D2 pending the accountant)', () => {
  it('pins NONE, so MUT-1811 is a visible change', () => {
    expect(supplierCreditVatEffect(credit, application)).toEqual({ kind: 'NONE' });
  });

  it('the VAT summary adds no row for an applied credit', () => {
    expect(vatRowsOf({ receivables: [], bills: [], expenses: [], supplierCredits: [{ credit, application, receiptId: null }] })).toEqual([]);
  });
});
