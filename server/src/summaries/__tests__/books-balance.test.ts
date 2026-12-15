import { describe, expect, it } from 'vitest';
import { billsAsTaxDocument, booksBalance, requestLeftMinor, type BooksBalanceSources } from '../books-balance.js';

/** MUT-2071 (Basel 2026-12-15, option A): Receivables follow the books; transaction-invoice-only money is apart. */
const owed = (id: string, gross: bigint, over: Partial<BooksBalanceSources['taxInvoicedOwed'][number]> = {}) => ({ id, currency: 'ILS', grossMinor: gross, paidMinor: 0n, creditedMinor: 0n, writtenOffMinor: 0n, ...over });
const request = (gross: bigint, status: 'UNPAID' | 'PARTLY_PAID' | 'PAID' | 'CANCELLED', covered = 0n, currency = 'ILS') => ({ currency, grossMinor: gross, facts: { status, coveredMinor: covered } });
const none: BooksBalanceSources = { taxInvoicedOwed: [], requests: [], bills: [], vat: [] };
const vat = (currency: string, output: bigint, input: bigint, withTi: bigint) => ({ currency, outputVatMinor: output, inputVatMinor: input, inputVatWithTaxInvoiceMinor: withTi, inputVatWithoutTaxInvoiceMinor: input - withTi, differenceMinor: output - input, unrecordedCount: 0 });

describe('booksBalance (MUT-2071)', () => {
  it('only a 305 or a 320 makes its Owed a receivable', () => {
    expect(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'PAYMENT_REQUEST', 'RECEIPT', 'CREDIT_NOTE', 'QUOTE'].filter(billsAsTaxDocument)).toEqual(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT']);
  });

  it('a tax invoice only: its Owed left is the receivable, nothing billed without a tax invoice', () => {
    expect(booksBalance({ ...none, taxInvoicedOwed: [owed('a', 118_000n, { paidMinor: 18_000n })] })).toEqual([expect.objectContaining({ currency: 'ILS', receivablesMinor: 100_000n, billedWithoutTaxInvoiceMinor: 0n })]);
  });

  it('a transaction invoice only: never a receivable, shown apart', () => {
    expect(booksBalance({ ...none, requests: [request(118_000n, 'UNPAID')] })).toEqual([expect.objectContaining({ receivablesMinor: 0n, billedWithoutTaxInvoiceMinor: 118_000n })]);
  });

  it('a partly paid transaction invoice shows what is left; once a 320 covers it, it leaves the line', () => {
    expect(requestLeftMinor(request(118_000n, 'PARTLY_PAID', 47_200n))).toBe(70_800n);
    expect(requestLeftMinor(request(118_000n, 'PAID', 118_000n))).toBe(0n);
    expect(requestLeftMinor(request(118_000n, 'CANCELLED'))).toBe(0n);
    expect(booksBalance({ ...none, requests: [request(118_000n, 'PAID', 118_000n)] })).toEqual([]);
  });

  it('credits and write-offs come off the receivable; an Owed counted once', () => {
    const credited = owed('a', 118_000n, { creditedMinor: 18_000n, writtenOffMinor: 10_000n });
    expect(booksBalance({ ...none, taxInvoicedOwed: [credited, credited] })[0]!.receivablesMinor).toBe(90_000n);
    expect(booksBalance({ ...none, taxInvoicedOwed: [owed('b', 50_000n, { creditedMinor: 50_000n })] })).toEqual([]);
  });

  it('two currencies stay apart, by code; payables and the period VAT join their currency', () => {
    const blocks = booksBalance({
      taxInvoicedOwed: [owed('a', 10_000n, { currency: 'USD' }), owed('b', 20_000n)],
      requests: [request(5_000n, 'UNPAID', 0n, 'USD')],
      bills: [{ currency: 'ILS', grossMinor: 30_000n, paidMinor: 10_000n }, { currency: 'ILS', grossMinor: 5_000n, paidMinor: 5_000n }],
      vat: [vat('ILS', 3_400n, 1_700n, 1_000n), vat('EUR', 0n, 0n, 0n)],
    });
    expect(blocks).toEqual([
      { currency: 'ILS', receivablesMinor: 20_000n, billedWithoutTaxInvoiceMinor: 0n, payablesMinor: 20_000n, outputVatMinor: 3_400n, inputVatMinor: 1_700n, inputVatWithTaxInvoiceMinor: 1_000n },
      { currency: 'USD', receivablesMinor: 10_000n, billedWithoutTaxInvoiceMinor: 5_000n, payablesMinor: 0n, outputVatMinor: 0n, inputVatMinor: 0n, inputVatWithTaxInvoiceMinor: 0n },
    ]);
  });
});
