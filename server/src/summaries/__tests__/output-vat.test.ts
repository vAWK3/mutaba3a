import { describe, expect, it } from 'vitest';
import type { ReceivableRecord } from '../../repositories/ports.js';
import { hasNoOwed, outputVatRowOfDocument, outputVatRowsOf, type OutputDocument, type OutputFacts, type UnbackedDocument } from '../output-vat.js';
import { vatBlocks, vatRowsOf } from '../vat-summary.js';

/** MUT-2076 (Basel 2026-12-15): output VAT counts from the tax invoice, or from the receipt when payment comes first; never from a transaction invoice. */
const owed = { id: 'r1', currency: 'ILS', postingDate: '2026-10-05', netMinor: 100000n, vatMinor: 18000n, grossMinor: 118000n, customerId: 'c1', projectId: null, title: 'Fee' } as ReceivableRecord;
const doc = (over: Partial<OutputDocument>): OutputDocument => ({ docType: 'TAX_INVOICE', documentDate: '2026-10-20', paymentIds: [], billsOwed: true, ...over });
const facts = (documents: OutputDocument[], paid: Record<string, bigint> = {}): OutputFacts => ({ documents, paidByPayment: new Map(Object.entries(paid)) });
const output = (rows: ReturnType<typeof outputVatRowsOf>) => vatBlocks(vatRowsOf({ receivables: [], bills: [], expenses: [], outputRows: rows ?? [] }))[0]?.outputVatMinor ?? 0n;

describe('outputVatRowsOf', () => {
  it('no document: null, so the posting-date rule applies', () => {
    expect(outputVatRowsOf(owed, undefined)).toBeNull();
  });

  it('a transaction invoice alone adds no output VAT, even when it is cancelled or the Owed is part-paid', () => {
    const request = doc({ docType: 'PAYMENT_REQUEST', billsOwed: false, documentDate: '2026-10-05' });
    expect(outputVatRowsOf(owed, facts([request]))).toEqual([]);
    expect(outputVatRowsOf(owed, facts([]))).toEqual([]);
    expect(outputVatRowsOf(owed, facts([request], { p1: 50000n }))).toEqual([]);
  });

  it('a tax invoice adds the whole VAT on its own date, not the Owed\'s posting date', () => {
    const rows = outputVatRowsOf(owed, facts([doc({ documentDate: '2026-10-20' })]))!;
    expect(rows).toMatchObject([{ date: '2026-10-20', vatMinor: 18000n, netMinor: 100000n, grossMinor: 118000n, side: 'output' }]);
  });

  it('a tax invoice issued after the request is the event; the request adds nothing before it', () => {
    const rows = outputVatRowsOf(owed, facts([doc({ docType: 'PAYMENT_REQUEST', billsOwed: false, documentDate: '2026-10-05' }), doc({ documentDate: '2026-11-03' })]))!;
    expect(rows.map((r) => [r.date, r.vatMinor])).toEqual([['2026-11-03', 18000n]]);
  });

  it('a receipt before any tax invoice adds the VAT of what it covers on its date', () => {
    const receipt = doc({ docType: 'RECEIPT', billsOwed: false, documentDate: '2026-10-12', paymentIds: ['p1'] });
    expect(outputVatRowsOf(owed, facts([receipt], { p1: 59000n }))!.map((r) => [r.date, r.vatMinor, r.grossMinor])).toEqual([['2026-10-12', 9000n, 59000n]]);
    expect(output(outputVatRowsOf(owed, facts([receipt], { p1: 118000n })))).toBe(18000n);
  });

  it('a 320 that only paid a transaction invoice counts like a receipt, for what it was paid', () => {
    const paid = doc({ docType: 'TAX_INVOICE_RECEIPT', billsOwed: false, documentDate: '2026-10-12', paymentIds: ['p1'] });
    expect(output(outputVatRowsOf(owed, facts([paid], { p1: 59000n })))).toBe(9000n);
  });

  it('a tax invoice issued after a receipt does not double count: the receipt\'s part stays on its date, the rest goes on the tax invoice\'s', () => {
    const receipt = doc({ docType: 'RECEIPT', billsOwed: false, documentDate: '2026-10-12', paymentIds: ['p1'] });
    const rows = outputVatRowsOf(owed, facts([receipt, doc({ documentDate: '2026-10-25' })], { p1: 59000n }))!;
    expect(rows.map((r) => [r.date, r.vatMinor])).toEqual([['2026-10-12', 9000n], ['2026-10-25', 9000n]]);
    expect(output(rows)).toBe(18000n);
    // Paid in full first: the tax invoice adds nothing.
    const full = outputVatRowsOf(owed, facts([receipt, doc({ documentDate: '2026-10-25' })], { p1: 118000n }))!;
    expect(full.map((r) => [r.date, r.vatMinor])).toEqual([['2026-10-12', 18000n], ['2026-10-25', 0n]]);
    expect(output(full)).toBe(18000n);
  });

  it('a receipt on or after the tax invoice\'s day adds nothing of its own', () => {
    const receipt = doc({ docType: 'RECEIPT', billsOwed: false, documentDate: '2026-10-20', paymentIds: ['p1'] });
    expect(outputVatRowsOf(owed, facts([receipt, doc({ documentDate: '2026-10-20' })], { p1: 118000n }))!.map((r) => [r.date, r.vatMinor])).toEqual([['2026-10-20', 18000n]]);
  });

  it('two receipts split the VAT without losing a minor unit', () => {
    const a = doc({ docType: 'RECEIPT', billsOwed: false, documentDate: '2026-10-10', paymentIds: ['p1'] });
    const b = doc({ docType: 'RECEIPT', billsOwed: false, documentDate: '2026-10-11', paymentIds: ['p2'] });
    expect(output(outputVatRowsOf({ ...owed, vatMinor: 100n, grossMinor: 300n }, facts([a, b], { p1: 100n, p2: 200n })))).toBe(100n);
  });
});

/** MUT-1278: a 305/320 that no Owed stands behind counts from the document itself. */
describe('hasNoOwed / outputVatRowOfDocument', () => {
  const walkIn: UnbackedDocument = { id: 'd1', docType: 'TAX_INVOICE_RECEIPT', number: 12, documentDate: '2026-11-06', currency: 'ILS', netMinor: 50000n, vatMinor: 9000n, grossMinor: 59000n, language: 'en', jurisdictionPackVersion: '1.3.0', customerId: null, projectId: null, receivableId: null, shareReceivableId: null, paymentId: 'p1', paymentLines: [] };

  it('a 320 whose Received pays no Owed has none; one with an Owed of its own, a shared one or a Received that pays one has', () => {
    expect(hasNoOwed(walkIn, new Set())).toBe(true);
    expect(hasNoOwed({ ...walkIn, receivableId: 'r1' }, new Set())).toBe(false);
    expect(hasNoOwed({ ...walkIn, shareReceivableId: 'r1' }, new Set())).toBe(false);
    expect(hasNoOwed(walkIn, new Set(['p1']))).toBe(false);
    expect(hasNoOwed({ ...walkIn, paymentId: null, paymentLines: [{ paymentId: 'p2' } as UnbackedDocument['paymentLines'][number]] }, new Set(['p2']))).toBe(false);
  });

  it('only tax invoices and tax invoice/receipts: a receipt or a transaction invoice carries no output VAT of its own', () => {
    expect(hasNoOwed({ ...walkIn, docType: 'RECEIPT' }, new Set())).toBe(false);
    expect(hasNoOwed({ ...walkIn, docType: 'PAYMENT_REQUEST' }, new Set())).toBe(false);
    expect(hasNoOwed({ ...walkIn, docType: 'TAX_INVOICE', paymentId: null }, new Set())).toBe(true);
  });

  it('its row carries the document\'s own figures on its date, titled as printed', () => {
    expect(outputVatRowOfDocument(walkIn)).toEqual({ kind: 'document', id: 'd1', side: 'output', date: '2026-11-06', currency: 'ILS', netMinor: 50000n, vatMinor: 9000n, grossMinor: 59000n, title: 'Tax invoice/receipt 12', vendor: null, customerId: null, projectId: null, taxInvoice: false });
    expect(output([outputVatRowOfDocument(walkIn)])).toBe(9000n);
  });
});

