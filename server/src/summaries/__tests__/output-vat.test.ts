import { describe, expect, it } from 'vitest';
import type { AllocationHistoryRow, ReceivableRecord } from '../../repositories/ports.js';
import { countedByItself, countsThroughOwed, outputVatRowOfDocument, outputVatRowsOf, paidMoneyOf, paidOwedBy, type OutputDocument, type OutputFacts, type PaidMoney, type UnbackedDocument } from '../output-vat.js';
import { vatBlocks, vatRowsOf } from '../vat-summary.js';

/** MUT-2076 (Basel 2026-12-15): output VAT counts from the tax invoice, or from the receipt when payment comes first; never from a transaction invoice. */
const owed = { id: 'r1', currency: 'ILS', postingDate: '2026-10-05', netMinor: 100000n, vatMinor: 18000n, grossMinor: 118000n, customerId: 'c1', projectId: null, title: 'Fee' } as ReceivableRecord;
const doc = (over: Partial<OutputDocument>): OutputDocument => ({ docType: 'TAX_INVOICE', documentDate: '2026-10-20', paymentIds: [], billsOwed: true, ...over });
const facts = (documents: OutputDocument[], paid: Record<string, bigint> = {}): OutputFacts => ({ documents, money: Object.entries(paid).map(([paymentId, minor]) => ({ paymentId, minor, from: null, bouncedOn: null })) });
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

/** MUT-2836 (ADR-829): what a receipt counted stays in its month; the change counts on the day it happens. */
describe('outputVatRowsOf, later changes', () => {
  const receipt = (documentDate: string, id = 'p1') => doc({ docType: 'RECEIPT', billsOwed: false, documentDate, paymentIds: [id] });
  const money = (over: Partial<PaidMoney> = {}): PaidMoney => ({ paymentId: 'p1', minor: 59000n, from: null, bouncedOn: null, ...over });
  const events = (documents: OutputDocument[], ...paid: PaidMoney[]) => outputVatRowsOf(owed, { documents, money: paid })!.map((r) => [r.date, r.vatMinor]);
  const bounced = money({ bouncedOn: '2026-11-06' });

  const credit = (on: string, minor: bigint) => ({ id: 'k1', on, minor, vatMinor: minor - (minor * 100n) / 118n });
  const withCredit = (documents: OutputDocument[], paid: PaidMoney[], c: ReturnType<typeof credit>) => outputVatRowsOf(owed, { documents, money: paid, credits: [c] })!.map((r) => [r.kind, r.date, r.vatMinor]);

  it('MUT-2837: a credit takes off only VAT that was counted, and a returned cheque only what the credit left', () => {
    const on = [receipt('2026-10-12')];
    expect(withCredit(on, [money()], credit('2026-11-05', 59000n))).toEqual([['receivable', '2026-10-12', 9000n]]);
    expect(withCredit(on, [money()], credit('2026-11-05', 88500n))).toEqual([['receivable', '2026-10-12', 9000n], ['credit', '2026-11-05', -4500n]]);
    expect(withCredit(on, [bounced], credit('2026-10-20', 29500n))).toEqual([['receivable', '2026-10-12', 9000n], ['receivable', '2026-11-06', -9000n]]);
    expect(withCredit(on, [bounced], credit('2026-10-20', 118000n))).toEqual([['receivable', '2026-10-12', 9000n], ['credit', '2026-10-20', -9000n]]);
    // Dated before the receipt, or after the return, it takes nothing off: nothing was counted.
    expect(withCredit(on, [bounced], credit('2026-10-01', 118000n))).toEqual([]);
    expect(withCredit(on, [bounced], credit('2026-11-20', 118000n))).toEqual([['receivable', '2026-10-12', 9000n], ['receivable', '2026-11-06', -9000n]]);
  });

  it('MUT-2837: under a tax invoice a credit takes its own VAT off; before it, the invoice adds only what is left', () => {
    expect(withCredit([doc({})], [], credit('2026-11-05', 29500n))).toEqual([['receivable', '2026-10-20', 18000n], ['credit', '2026-11-05', -4500n]]);
    expect(withCredit([doc({})], [], credit('2026-10-01', 29500n))).toEqual([['receivable', '2026-10-20', 13500n]]);
  });

  it('MUT-2837: a credit takes off its own VAT, and none when it has none', () => {
    const c = { id: 'k1', on: '2026-11-05', minor: 50000n, vatMinor: 0n };
    const mixed = { ...owed, netMinor: 150000n, grossMinor: 168000n };
    const rows = (documents: OutputDocument[], minor: bigint, on = c.on) => outputVatRowsOf(mixed, { documents, money: [money({ minor })], credits: [{ ...c, on }] })!.map((r) => [r.kind, r.date, r.vatMinor]);
    expect(rows([doc({})], 0n)).toEqual([['receivable', '2026-10-20', 18000n], ['credit', '2026-11-05', 0n]]);
    expect(rows([receipt('2026-10-12')], 168000n)).toEqual([['receivable', '2026-10-12', 18000n], ['credit', '2026-11-05', 0n]]);
    expect(rows([receipt('2026-10-12')], 118000n, '2026-10-01')).toEqual([['receivable', '2026-10-12', 18000n]]);
  });

  it('a returned cheque paid again by a receipt counts once', () => {
    const paid = doc({ docType: 'TAX_INVOICE_RECEIPT', billsOwed: false, documentDate: '2026-10-12', paymentIds: ['p1'] });
    expect(events([paid, receipt('2026-11-10', 'p2')], bounced, money({ paymentId: 'p2' }))).toEqual([['2026-10-12', 9000n]]);
    // The second one returned too: the tax invoice/receipt's stands all the same, and a third one adds nothing.
    const again = money({ paymentId: 'p2', bouncedOn: '2026-11-20' });
    expect(events([paid, receipt('2026-11-10', 'p2')], bounced, again)).toEqual([['2026-10-12', 9000n]]);
    expect(events([paid, { ...paid, documentDate: '2026-11-10', paymentIds: ['p2'] }, receipt('2026-12-01', 'p3')], bounced, again, money({ paymentId: 'p3' }))).toEqual([['2026-10-12', 9000n]]);
    // A receipt beside it is its own money: it counts, and comes off when returned.
    expect(events([paid, receipt('2026-10-15', 'p2')], bounced, again)).toEqual([['2026-10-12', 9000n], ['2026-10-15', 9000n], ['2026-11-20', -9000n]]);
  });

  it('MUT-2837: a payment whose tax document counts by itself counts here only for what was on an Owed by then, freed or not', () => {
    const at = (day: string) => new Date(`2026-${day}T10:00:00Z`);
    const use = (putAt: string, minor: bigint, ...freed: Array<[string, bigint]>) => money({ putAt: at(putAt), minor, freed: freed.map(([day, m]) => ({ at: at(day), minor: m })) });
    const counts = (...uses: PaidMoney[]) => [...countsThroughOwed(uses, at('10-12')).values()];
    expect(counts(use('10-12', 59000n))).toEqual([59000n]);
    expect(counts(use('11-02', 59000n))).toEqual([0n]);
    // Counted by itself, and freed by a credit note on the first Owed it was put on: never here.
    expect(counts(use('11-02', 59000n, ['11-03', 59000n]), use('11-04', 59000n))).toEqual([0n, 0n]);
    // On an Owed by then: counts again on each next one, once freed.
    expect(counts(use('10-01', 59000n, ['11-03', 59000n]), use('11-04', 59000n, ['11-05', 59000n]), use('11-06', 59000n))).toEqual([59000n, 59000n, 59000n]);
    // Part of it was: no more than that part.
    expect(counts(use('10-01', 40000n, ['11-03', 40000n]), use('11-04', 59000n))).toEqual([40000n, 40000n]);
    const own = (m: PaidMoney) => events([{ ...doc({ docType: 'TAX_INVOICE_RECEIPT', billsOwed: false, documentDate: '2026-10-12', paymentIds: ['p1'] }), counts: countsThroughOwed([m], at('10-12')) }], m);
    expect(own(use('10-12', 59000n))).toEqual([['2026-10-12', 9000n]]);
    expect(own(use('11-02', 59000n))).toEqual([]);
  });

  it('money freed from a credited tax invoice/receipt counts on another Owed as a receipt\'s: a return takes it off', () => {
    const paid = doc({ docType: 'TAX_INVOICE_RECEIPT', billsOwed: false, documentDate: '2026-10-12', paymentIds: ['p1'] });
    expect(events([paid], money({ from: '2026-11-02', freedAt: new Date('2026-11-01T10:00:00Z'), bouncedOn: '2026-11-06' }))).toEqual([['2026-11-02', 9000n], ['2026-11-06', -9000n]]);
    expect(events([paid], bounced)).toEqual([['2026-10-12', 9000n]]);
    // One issued after the money was freed is the money's own: its VAT stands until a credit note.
    const freed = money({ from: '2026-11-02', freedAt: new Date('2026-11-01T10:00:00Z'), bouncedOn: '2026-11-06' });
    const issued = (at: string) => events([{ ...paid, documentDate: '2026-11-03', issuedAt: new Date(at) }], freed);
    expect(issued('2026-11-03T10:00:00Z')).toEqual([['2026-11-03', 9000n]]);
    expect(issued('2026-10-12T10:00:00Z')).toEqual([['2026-11-03', 9000n], ['2026-11-06', -9000n]]);
  });

  it('a terms correction moves the money with the day it was first put there', () => {
    const at = (day: string) => new Date(`${day}T10:00:00Z`);
    const row = (receivableId: string, createdAt: string, releasedAt: string | null, byCreditNote = false): AllocationHistoryRow => ({ paymentId: 'p1', receivableId, amountMinor: 59000n, createdAt: at(createdAt), releasedAt: releasedAt ? at(releasedAt) : null, byCreditNote, bouncedOn: null });
    const history = [row('invoice', '2026-09-01', '2026-10-05', true), row('charge', '2026-09-02', '2026-11-03'), row('corrected', '2026-11-03', '2026-11-04'), row('again', '2026-11-04', null), row('later', '2026-11-05', null)];
    const from = paidMoneyOf(history, (d) => d.toISOString().slice(0, 10));
    expect(from.get('again')).toMatchObject([{ minor: 59000n, from: null }]);
    expect(from.get('later')).toMatchObject([{ from: '2026-11-05' }]);
  });

  it('a returned cheque takes the receipt\'s VAT off on the day of the return, and a new receipt counts on its own', () => {
    expect(events([receipt('2026-10-12')], bounced)).toEqual([['2026-10-12', 9000n], ['2026-11-06', -9000n]]);
    expect(events([receipt('2026-10-12'), receipt('2026-12-01', 'p2')], bounced, money({ paymentId: 'p2' }))).toEqual([['2026-10-12', 9000n], ['2026-11-06', -9000n], ['2026-12-01', 9000n]]);
  });

  it('with a tax invoice standing a returned cheque takes nothing off; one issued after the return counts it all', () => {
    expect(events([receipt('2026-10-12'), doc({ documentDate: '2026-10-25' })], bounced)).toEqual([['2026-10-12', 9000n], ['2026-10-25', 9000n]]);
    expect(events([receipt('2026-10-12'), doc({ documentDate: '2026-11-20' })], bounced)).toEqual([['2026-10-12', 9000n], ['2026-11-06', -9000n], ['2026-11-20', 18000n]]);
  });

  it('a 320\'s VAT stands when its cheque is returned, and the receipt for the money that replaced it adds none', () => {
    const paidOn = doc({ docType: 'TAX_INVOICE_RECEIPT', billsOwed: false, documentDate: '2026-10-12', paymentIds: ['p1'] });
    expect(events([paidOn, receipt('2026-12-01', 'p2')], bounced, money({ paymentId: 'p2' }))).toEqual([['2026-10-12', 9000n]]);
  });

  it('a tax invoice credited whole gives back what no receipt covers, in the credit note\'s month', () => {
    const credited = doc({ documentDate: '2026-10-20', credited: { invoiceId: 'd305', noteId: 'd330', date: '2026-12-03' } });
    expect(events([credited])).toEqual([['2026-10-20', 18000n], ['2026-12-03', -18000n]]);
    // The receipt in between counts nothing in November, before or after the credit note.
    expect(events([credited, receipt('2026-11-10')], money())).toEqual([['2026-10-20', 18000n], ['2026-12-03', -9000n]]);
  });

  it('money a credit note freed counts on the next Owed from the day it was put there, not its receipt\'s date', () => {
    expect(events([receipt('2026-09-20')], money({ from: '2026-11-08' }))).toEqual([['2026-11-08', 9000n]]);
  });
});

describe('paidMoneyOf', () => {
  const at = (day: string) => new Date(`2026-${day}T10:00:00Z`);
  const row = (over: Partial<AllocationHistoryRow>): AllocationHistoryRow => ({ paymentId: 'p1', receivableId: 'r1', amountMinor: 100n, createdAt: at('10-01'), releasedAt: null, byCreditNote: false, bouncedOn: null, ...over });
  const dayOf = (d: Date) => d.toISOString().slice(0, 10);

  it('keeps what a credit note released, once, whole or in part', () => {
    expect(paidMoneyOf([row({ releasedAt: at('11-05'), byCreditNote: true })], dayOf).get('r1')).toMatchObject([{ paymentId: 'p1', minor: 100n, from: null, bouncedOn: null }]);
    expect(paidMoneyOf([row({ releasedAt: at('11-05'), byCreditNote: true }), row({ amountMinor: 40n })], dayOf).get('r1')).toMatchObject([{ minor: 100n }]);
  });

  it('leaves out what an Undo or a terms correction released, and keeps the credited part beside an undone rest', () => {
    expect(paidMoneyOf([row({ releasedAt: at('11-05') })], dayOf).size).toBe(0);
    expect(paidMoneyOf([row({ releasedAt: at('11-05'), byCreditNote: true }), row({ amountMinor: 40n, releasedAt: at('11-06') })], dayOf).get('r1')).toMatchObject([{ minor: 60n }]);
  });

  it('dates money put to use again after a credit note freed it', () => {
    const freed = row({ releasedAt: at('11-05'), byCreditNote: true });
    expect(paidMoneyOf([freed, row({ receivableId: 'r2', createdAt: at('11-08') })], dayOf).get('r2')).toMatchObject([{ minor: 100n, from: '2026-11-08' }]);
  });
});

/** MUT-1278: a 305/320 that no Owed stands behind counts from the document itself. */
describe('countedByItself / paidOwedBy / outputVatRowOfDocument', () => {
  const walkIn: UnbackedDocument = { id: 'd1', docType: 'TAX_INVOICE_RECEIPT', number: 12, documentDate: '2026-11-06', currency: 'ILS', netMinor: 50000n, vatMinor: 9000n, grossMinor: 59000n, language: 'en', jurisdictionPackVersion: '1.3.0', customerId: null, projectId: null, receivableId: null, shareReceivableId: null, paymentId: 'p1', paymentLines: [] };

  it('a 320 with no Owed of its own or shared counts by itself', () => {
    expect(countedByItself(walkIn)).toBe(true);
    expect(countedByItself({ ...walkIn, receivableId: 'r1' })).toBe(false);
    expect(countedByItself({ ...walkIn, shareReceivableId: 'r1' })).toBe(false);
  });

  it('paidOwedBy: what was on an Owed by then, a part released since included; not what came later, was free again or an Undo took off', () => {
    const at = (day: string) => new Date(`2026-${day}T10:00:00Z`);
    const row = (amountMinor: bigint, createdAt: string, releasedAt: string | null = null, byCreditNote = false, receivableId = 'r1'): AllocationHistoryRow => ({ paymentId: 'p1', receivableId, amountMinor, createdAt: at(createdAt), releasedAt: releasedAt ? at(releasedAt) : null, byCreditNote, bouncedOn: null });
    const by = (...rows: AllocationHistoryRow[]) => paidOwedBy(paidMoneyOf(rows, (d) => d.toISOString().slice(0, 10)), ['p1'], at('10-12'));
    expect(by(row(100n, '10-12'))).toBe(100n);
    expect(by(row(100n, '10-13'))).toBe(0n);
    expect(by(row(100n, '10-01', '10-05', true))).toBe(0n);
    expect(by(row(100n, '10-01', '11-05', true), row(40n, '10-01'))).toBe(100n);
    expect(by(row(100n, '10-01', '11-05'))).toBe(0n);
    expect(by(row(100n, '10-01', '11-05'), row(100n, '11-05', null, false, 'r2'))).toBe(100n);
    // A correction to a lower amount: what the corrected charge no longer takes counts on the document.
    expect(by(row(100n, '10-01', '11-05'), row(60n, '11-05', null, false, 'r2'))).toBe(60n);
    expect(paidOwedBy(paidMoneyOf([row(100n, '10-01')], (d) => d.toISOString().slice(0, 10)), ['p2'], at('10-12'))).toBe(0n);
    expect(paidOwedBy(paidMoneyOf([row(100n, '10-01'), row(40n, '10-02', null, false, 'noVat')], (d) => d.toISOString().slice(0, 10)), ['p1'], at('10-12'), (id) => id !== 'noVat')).toBe(100n);
  });

  it('its row is for what does not count through an Owed', () => {
    expect(outputVatRowOfDocument(walkIn, 29500n)).toMatchObject({ grossMinor: 29500n, vatMinor: 4500n, netMinor: 25000n });
  });

  it('only tax invoices and tax invoice/receipts: a receipt or a transaction invoice carries no output VAT of its own', () => {
    expect(countedByItself({ ...walkIn, docType: 'RECEIPT' })).toBe(false);
    expect(countedByItself({ ...walkIn, docType: 'PAYMENT_REQUEST' })).toBe(false);
    expect(countedByItself({ ...walkIn, docType: 'TAX_INVOICE' })).toBe(true);
  });

  it('its row carries the document\'s own figures on its date, titled as printed', () => {
    expect(outputVatRowOfDocument(walkIn)).toEqual({ kind: 'document', id: 'd1', side: 'output', date: '2026-11-06', currency: 'ILS', netMinor: 50000n, vatMinor: 9000n, grossMinor: 59000n, title: 'Tax invoice/receipt 12', vendor: null, customerId: null, projectId: null, taxInvoice: false });
    expect(output([outputVatRowOfDocument(walkIn)])).toBe(9000n);
  });
});

