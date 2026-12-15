import { describe, expect, it } from 'vitest';
import type { BillRecord, ExpenseRecord, ReceivableRecord } from '../../repositories/ports.js';
import { compareVatRows, pageVatRows, periodClosed, vatBlocks, vatRowsOf, type VatRow } from '../vat-summary.js';

/** MUT-313 (D9, D11): the invoice basis, per currency; a paid bill's VAT counts once; nothing is summed across currencies. */
const receivable = (over: Partial<ReceivableRecord>): ReceivableRecord => ({ id: 'r1', currency: 'ILS', postingDate: '2026-10-05', netMinor: 100000n, vatMinor: 17000n, grossMinor: 117000n, customerId: 'c1', projectId: null, title: 'Fee', ...over }) as ReceivableRecord;
const bill = (over: Partial<BillRecord>): BillRecord => ({ id: 'b1', currency: 'ILS', issueDate: '2026-10-10', netMinor: 100000n, vatMinor: 17000n, grossMinor: 117000n, vatTreatment: 'STANDARD_RATED', vendor: 'Landlord', title: 'Rent', ...over }) as BillRecord;
const expense = (over: Partial<ExpenseRecord>): ExpenseRecord => ({ id: 'e1', currency: 'ILS', occurredOn: '2026-10-12', amountMinor: 5850n, netMinor: 5000n, vatMinor: 850n, vatTreatment: 'STANDARD_RATED', vendor: 'Shop', title: 'Paper', customerId: null, projectId: null, billPaymentId: null, ...over }) as ExpenseRecord;

describe('vatRowsOf and vatBlocks', () => {
  it('counts sales VAT as output, bills and standalone expenses as input, and the difference per currency', () => {
    const rows = vatRowsOf({ receivables: [receivable({})], bills: [bill({})], expenses: [expense({})] });
    expect(vatBlocks(rows)).toEqual([{ currency: 'ILS', outputVatMinor: 17000n, inputVatMinor: 17850n, inputVatWithTaxInvoiceMinor: 0n, inputVatWithoutTaxInvoiceMinor: 17850n, differenceMinor: -850n, unrecordedCount: 0 }]);
  });

  it('leaves out an expense a bill payment posted, so a half-paid bill counts once (D9)', () => {
    const rows = vatRowsOf({ receivables: [], bills: [bill({})], expenses: [expense({ id: 'posted', vatMinor: 8500n, billPaymentId: 'p1' })] });
    expect(vatBlocks(rows)[0]!.inputVatMinor).toBe(17000n);
    expect(rows.map((r) => r.kind)).toEqual(['bill']);
  });

  it('counts a bill or expense with no VAT recorded apart, and never in the input', () => {
    const rows = vatRowsOf({ receivables: [], bills: [bill({ id: 'b2', vatTreatment: null, vatMinor: null, netMinor: null })], expenses: [expense({ id: 'e2', vatTreatment: null, vatMinor: null, netMinor: null })] });
    expect(vatBlocks(rows)).toEqual([{ currency: 'ILS', outputVatMinor: 0n, inputVatMinor: 0n, inputVatWithTaxInvoiceMinor: 0n, inputVatWithoutTaxInvoiceMinor: 0n, differenceMinor: 0n, unrecordedCount: 2 }]);
    expect(rows.every((r) => r.side === 'unrecorded')).toBe(true);
  });

  it('keeps currencies apart, sorted by code', () => {
    const rows = vatRowsOf({ receivables: [receivable({ currency: 'JOD', vatMinor: 1000n })], bills: [bill({})], expenses: [] });
    expect(vatBlocks(rows).map((b) => [b.currency, b.outputVatMinor, b.inputVatMinor])).toEqual([['ILS', 0n, 17000n], ['JOD', 1000n, 0n]]);
  });

  it('a side\'s rows add up to its figure', () => {
    const rows = vatRowsOf({ receivables: [receivable({}), receivable({ id: 'r2', vatMinor: 500n })], bills: [bill({}), bill({ id: 'b3', vatMinor: 300n })], expenses: [expense({}), expense({ id: 'e3', vatMinor: 0n, vatTreatment: 'EXEMPT' })] });
    const sum = (side: string) => rows.filter((r) => r.side === side).reduce((n, r) => n + (r.vatMinor ?? 0n), 0n);
    expect(vatBlocks(rows)[0]).toMatchObject({ outputVatMinor: sum('output'), inputVatMinor: sum('input') });
  });
});

describe('MUT-2029: input VAT by its document', () => {
  it('splits input VAT into with and without a tax invoice; the two add up to input, and nothing is dropped', () => {
    const rows = vatRowsOf({ receivables: [receivable({})], bills: [bill({}), bill({ id: 'b2', vatMinor: 300n })], expenses: [expense({}), expense({ id: 'e2', vatMinor: 100n })], taxInvoiceIds: new Set(['b1', 'e2']) });
    const [block] = vatBlocks(rows);
    expect(block).toMatchObject({ inputVatMinor: 18250n, inputVatWithTaxInvoiceMinor: 17100n, inputVatWithoutTaxInvoiceMinor: 1150n, differenceMinor: 17000n - 18250n });
    expect(block!.inputVatWithTaxInvoiceMinor + block!.inputVatWithoutTaxInvoiceMinor).toBe(block!.inputVatMinor);
    expect(rows.filter((r) => r.taxInvoice).map((r) => r.id).sort()).toEqual(['b1', 'e2']);
  });

  it('an unrecorded row or a sale is never a tax-invoice input row', () => {
    const rows = vatRowsOf({ receivables: [receivable({})], bills: [bill({ vatTreatment: null, vatMinor: null, netMinor: null })], expenses: [], taxInvoiceIds: new Set(['b1', 'r1']) });
    expect(rows.some((r) => r.taxInvoice)).toBe(false);
  });
});

describe('paging', () => {
  const rows: VatRow[] = ['2026-10-01', '2026-10-03', '2026-10-03', '2026-10-09'].map((date, i) => ({ kind: 'bill', id: `id-${i}`, side: 'input', date, currency: 'ILS', netMinor: 1n, vatMinor: 1n, grossMinor: 2n, title: null, vendor: null, customerId: null, projectId: null, taxInvoice: false }));
  it('walks every row once, newest first, by an exact cursor', () => {
    const sorted = [...rows].sort(compareVatRows);
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 5; i += 1) {
      const page = pageVatRows(sorted, cursor, 3);
      seen.push(...page.items.map((r) => r.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(sorted.map((r) => r.id));
    expect(sorted[0]!.date).toBe('2026-10-09');
  });
});

describe('periodClosed', () => {
  it('is closed only when the watermark reaches the period\'s last day', () => {
    expect(periodClosed('2026-10', '2026-10-31')).toBe(true);
    expect(periodClosed('2026-09', '2026-10-31')).toBe(false);
    expect(periodClosed(null, '2026-10-31')).toBe(false);
  });
});
