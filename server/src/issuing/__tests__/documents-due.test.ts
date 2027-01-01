import { describe, expect, it } from 'vitest';
import { documentsDue, olderThan, type DocumentsDueInput, type DuePaymentInput, type DueReceivableInput } from '../documents-due.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { withIssuingCurrencies } from '../foreign-currency.js';

/** MUT-660: what each income entry is due, derived from the client's preference and what's already issued or attached. */

const ils = (n: number): bigint => BigInt(Math.round(n * 100));

const owed = (over: Partial<DueReceivableInput> = {}): DueReceivableInput => ({
  id: 'r1',
  number: 'CHG-2026-0001',
  customerId: 'rami',
  origin: 'ADJUSTMENT',
  currency: 'ILS',
  grossMinor: ils(3400),
  paidMinor: 0n,
  creditedMinor: 0n,
  postingDate: '2026-11-02',
  notForInvoice: false,
  deleted: false,
  documented: false,
  taxInvoiceId: null,
  paymentRequestId: null,
  externalInvoice: false,
  ...over,
});

const paid = (over: Partial<DuePaymentInput> = {}): DuePaymentInput => ({
  id: 'p1',
  number: 'PAY-2026-0001',
  customerId: 'rami',
  origin: 'CAPTURE',
  status: 'POSTED',
  currency: 'ILS',
  amountMinor: ils(1000),
  receivedOn: '2026-11-15',
  notForInvoice: false,
  receiptNumber: null,
  documented: false,
  externalInvoice: false,
  allocations: [],
  ...over,
});

const input = (over: Partial<DocumentsDueInput> = {}): DocumentsDueInput => ({
  dealerType: 'LICENSED',
  defaultPreference: 'ON_PAYMENT',
  preferences: new Map([
    ['rami', 'TAX_INVOICE_FIRST'],
    ['nour', null],
    ['quds', 'PAYMENT_REQUEST_FIRST'],
    ['zaid', 'NO_DOCUMENT'],
  ]),
  receivables: [],
  payments: [],
  ...over,
});

const kinds = (i: DocumentsDueInput) => documentsDue(i, IL_PACK).map((d) => `${d.entry.kind}:${d.entry.id}:${d.kind}:${d.amountMinor}`);

describe('documentsDue: receivables (Owed)', () => {
  it('AC2: tax invoice first, an Owed of 3,400 is due a tax invoice for 3,400', () => {
    const [item] = documentsDue(input({ receivables: [owed()] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'TAX_INVOICE', amountMinor: ils(3400), currency: 'ILS', customerId: 'rami', date: '2026-11-02', issuable: true, linkOnly: false });
    expect(item?.entry).toEqual({ kind: 'receivable', id: 'r1', number: 'CHG-2026-0001' });
  });

  it('a tax invoice or an attached invoice settles the Owed', () => {
    expect(kinds(input({ receivables: [owed({ documented: true, taxInvoiceId: 'd305' })] }))).toEqual([]);
    expect(kinds(input({ receivables: [owed({ externalInvoice: true })] }))).toEqual([]);
  });

  it('payment request first: due a payment request, issuable and always linked (MUT-662)', () => {
    const [item] = documentsDue(input({ receivables: [owed({ customerId: 'quds' })] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'PAYMENT_REQUEST', issuable: true, linkOnly: true });
    expect(item?.reason).toBeUndefined();
  });

  it('MUT-662: a live payment request settles its Owed; a cancelled one (no paymentRequestId) puts it back', () => {
    expect(kinds(input({ receivables: [owed({ customerId: 'quds', paymentRequestId: 'pr7' })] }))).toEqual([]);
    expect(kinds(input({ receivables: [owed({ customerId: 'quds', paymentRequestId: null })] }))).toEqual([`receivable:r1:PAYMENT_REQUEST:${ils(3400)}`]);
  });

  it("MUT-662: a payment on a payment request's Owed is due an invoice-receipt that refers to it, linked only", () => {
    const items = documentsDue(input({ receivables: [owed({ customerId: 'quds', paymentRequestId: 'pr7' })], payments: [paid({ customerId: 'quds', allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] })] }), IL_PACK);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: 'pr7', linkOnly: true, issuable: true, amountMinor: ils(1000) });
  });

  it('MUT-662: an exempt dealer gets a receipt that refers to the payment request', () => {
    const items = documentsDue(input({ dealerType: 'EXEMPT', receivables: [owed({ customerId: 'quds', paymentRequestId: 'pr7' })], payments: [paid({ customerId: 'quds', allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] })] }), IL_PACK);
    expect(items).toEqual([expect.objectContaining({ kind: 'RECEIPT', appliesToDocumentId: 'pr7' })]);
  });

  it('on payment (the default, also a null preference) and no document: an Owed is due nothing', () => {
    expect(kinds(input({ receivables: [owed({ customerId: 'nour' })] }))).toEqual([]);
    expect(kinds(input({ receivables: [owed({ customerId: 'zaid' })] }))).toEqual([]);
    expect(kinds(input({ receivables: [owed({ customerId: 'unknown' })] }))).toEqual([]);
  });

  it('the profile default applies to a client with no preference', () => {
    expect(kinds(input({ defaultPreference: 'TAX_INVOICE_FIRST', receivables: [owed({ customerId: 'nour' })] }))).toEqual([`receivable:r1:TAX_INVOICE:${ils(3400)}`]);
  });

  it('not for invoice, deleted, fully credited and document-owned Owed are due nothing', () => {
    expect(kinds(input({ receivables: [owed({ notForInvoice: true })] }))).toEqual([]);
    expect(kinds(input({ receivables: [owed({ deleted: true })] }))).toEqual([]);
    expect(kinds(input({ receivables: [owed({ creditedMinor: ils(3400) })] }))).toEqual([]);
    expect(kinds(input({ receivables: [owed({ origin: 'ISSUED_DOCUMENT' })] }))).toEqual([]);
  });

  it('a partly credited Owed is due its remainder, issued linked only', () => {
    const [item] = documentsDue(input({ receivables: [owed({ creditedMinor: ils(400) })] }), IL_PACK);
    expect(item).toMatchObject({ amountMinor: ils(3000), linkOnly: true, issuable: true });
  });

  it('installment and retainer Owed are due a tax invoice, issued linked only so the agreement keeps its charge', () => {
    for (const origin of ['INSTALLMENT', 'RETAINER_CHARGE'] as const) {
      const [item] = documentsDue(input({ receivables: [owed({ origin })] }), IL_PACK);
      expect(item).toMatchObject({ kind: 'TAX_INVOICE', issuable: true, linkOnly: true });
    }
  });

  it('a fully paid Owed with no tax invoice is still due one under tax invoice first', () => {
    expect(kinds(input({ receivables: [owed({ paidMinor: ils(3400) })] }))).toEqual([`receivable:r1:TAX_INVOICE:${ils(3400)}`]);
  });

  it('a non-shekel Owed is listed, not issuable', () => {
    const [item] = documentsDue(input({ receivables: [owed({ currency: 'USD' })] }), IL_PACK);
    expect(item).toMatchObject({ issuable: false, reason: 'CURRENCY_NOT_ILS', currency: 'USD' });
  });

  it('MUT-667: with issuing_foreign_currency on, a USD, EUR or JOD Owed is issuable; a retired Gulf currency keeps its reason', () => {
    const on = withIssuingCurrencies(IL_PACK, true);
    for (const currency of ['USD', 'EUR', 'JOD']) expect(documentsDue(input({ receivables: [owed({ currency })] }), on)[0]).toMatchObject({ issuable: true, currency });
    expect(documentsDue(input({ receivables: [owed({ currency: 'AED' })] }), on)[0]).toMatchObject({ issuable: false, reason: 'CURRENCY_NOT_ILS' });
    expect(documentsDue(input({ payments: [paid({ customerId: 'nour', currency: 'EUR' })] }), on)[0]).toMatchObject({ issuable: true });
  });

  it('an exempt dealer issues receipts only: an Owed is never due', () => {
    expect(kinds(input({ dealerType: 'EXEMPT', receivables: [owed()] }))).toEqual([]);
  });
});

describe('documentsDue: a written-off Owed (MUT-2390, ADR-537)', () => {
  const lost = (over: Partial<DueReceivableInput> = {}) => owed({ writtenOffMinor: ils(3400), ...over });

  it.each([['TAX_INVOICE_FIRST', 'rami'], ['PAYMENT_REQUEST_FIRST', 'quds']])('is due no document of its own (%s)', (_preference, customerId) => {
    expect(kinds(input({ receivables: [owed({ customerId })] }))).toHaveLength(1);
    expect(kinds(input({ receivables: [lost({ customerId })] }))).toEqual([]);
  });

  it('what was paid on it before is due its own invoice-receipt: no tax invoice is coming that it could wait for', () => {
    const r = lost({ paidMinor: ils(1000), writtenOffMinor: ils(2400) });
    const p = paid({ allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] });
    expect(kinds(input({ receivables: [r], payments: [p] }))).toEqual(['payment:p1:TAX_INVOICE_RECEIPT:100000']);
  });

  it('a tax-invoiced one is not open: new money is not a receipt for it, what paid it still is', () => {
    const r = lost({ documented: true, taxInvoiceId: 'inv1', paidMinor: ils(400), writtenOffMinor: ils(3000) });
    expect(kinds(input({ receivables: [r], payments: [paid()] }))).toEqual(['payment:p1:TAX_INVOICE_RECEIPT:100000']);
    const [item] = documentsDue(input({ receivables: [r], payments: [paid({ amountMinor: ils(400), allocations: [{ receivableId: 'r1', amountMinor: ils(400) }] })] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'RECEIPT', appliesToDocumentId: 'inv1' });
  });
});

describe('documentsDue: payments (Received)', () => {
  it('AC2: after the tax invoice, a payment of 1,000 is due a receipt for 1,000 on it, and a second payment its own receipt', () => {
    const r = owed({ documented: true, taxInvoiceId: 'd305', paidMinor: ils(1500) });
    const p1 = paid({ allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] });
    const p2 = paid({ id: 'p2', number: 'PAY-2026-0002', amountMinor: ils(500), receivedOn: '2026-11-20', allocations: [{ receivableId: 'r1', amountMinor: ils(500) }] });
    const items = documentsDue(input({ receivables: [r], payments: [p1, p2] }), IL_PACK);
    expect(items.map((i) => [i.entry.id, i.kind, i.amountMinor, i.appliesToDocumentId, i.linkOnly])).toEqual([
      ['p1', 'RECEIPT', ils(1000), 'd305', true],
      ['p2', 'RECEIPT', ils(500), 'd305', true],
    ]);
  });

  it('tax invoice first: a payment allocated to an Owed with no tax invoice yet waits; the Owed is due its invoice (no double invoicing)', () => {
    const items = documentsDue(input({ receivables: [owed({ paidMinor: ils(1000) })], payments: [paid({ allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] })] }), IL_PACK);
    expect(items.map((i) => `${i.entry.kind}:${i.kind}`)).toEqual(['receivable:TAX_INVOICE']);
  });

  it('tax invoice first: an unallocated payment from a client with an open tax invoice is due a receipt on it', () => {
    const r = owed({ documented: true, taxInvoiceId: 'd305' });
    const [item] = documentsDue(input({ receivables: [r], payments: [paid()] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'RECEIPT', appliesToDocumentId: 'd305', linkOnly: false, issuable: true });
  });

  it.each([['rami', 'tax invoice first'], ['nour', 'on payment'], ['quds', 'payment request first']])('MUT-2828: an owed tax invoice that covers the payment is due its receipt (%s, %s)', (customerId) => {
    const r = owed({ customerId, documented: true, taxInvoiceId: 'd305' });
    const due = (over: Partial<DuePaymentInput>) => documentsDue(input({ receivables: [r], payments: [paid({ customerId, ...over })] }), IL_PACK);
    expect(due({})).toEqual([expect.objectContaining({ kind: 'RECEIPT', appliesToDocumentId: 'd305', issuable: true })]);
    expect(due({ receiptNumber: '77' })).toEqual([]);
    // Another currency is another sale.
    expect(due({ currency: 'USD' })[0]?.kind).toBe('TAX_INVOICE_RECEIPT');
  });

  it('MUT-2828: money no owed invoice covers stays its own sale; only a person can say otherwise (MUT-2829)', () => {
    const r = owed({ documented: true, taxInvoiceId: 'd305', grossMinor: ils(500) });
    expect(documentsDue(input({ receivables: [r], payments: [paid()] }), IL_PACK)).toEqual([expect.objectContaining({ kind: 'TAX_INVOICE_RECEIPT', issuable: true })]);
    expect(documentsDue(input({ receivables: [r], payments: [paid({ receiptNumber: '77' })] }), IL_PACK)).toHaveLength(1);
  });

  it('MUT-2828: a payment goes first to the invoice that owes exactly that', () => {
    const invoices = [owed({ id: 'a', documented: true, taxInvoiceId: 'older', grossMinor: ils(1000), postingDate: '2026-10-01' }), owed({ id: 'b', documented: true, taxInvoiceId: 'newer', grossMinor: ils(300), postingDate: '2026-10-20' })];
    const items = documentsDue(input({ receivables: invoices, payments: [paid({ id: 'p300', amountMinor: ils(300), receivedOn: '2026-11-10' }), paid({ id: 'p1000', amountMinor: ils(1000), receivedOn: '2026-11-20' })] }), IL_PACK);
    expect(items.map((i) => [i.entry.id, i.kind, i.appliesToDocumentId])).toEqual([['p300', 'RECEIPT', 'newer'], ['p1000', 'RECEIPT', 'older']]);
  });

  it('MUT-2828: money a credit note gave back is due nothing, whatever the client still owes', () => {
    const r = owed({ documented: true, taxInvoiceId: 'd305' });
    expect(documentsDue(input({ receivables: [r], payments: [paid({ allocatedMinor: paid().amountMinor })] }), IL_PACK)).toEqual([]);
  });

  it('MUT-2828: each payment counts what the ones before it take; once the invoice is covered the next is its own sale', () => {
    const r = owed({ documented: true, taxInvoiceId: 'd305', grossMinor: ils(1000) });
    const items = documentsDue(input({ receivables: [r], payments: [paid({ id: 'later', receivedOn: '2026-11-20' }), paid({ id: 'first', receivedOn: '2026-11-10' })] }), IL_PACK);
    expect(items.map((i) => [i.entry.id, i.kind])).toEqual([['first', 'RECEIPT'], ['later', 'TAX_INVOICE_RECEIPT']]);
  });

  it('MUT-2828: a paid, written-off or deleted invoice, or another client’s, leaves the payment its own invoice-receipt', () => {
    for (const over of [{ paidMinor: ils(3400) }, { writtenOffMinor: ils(3400) }, { deleted: true }, { customerId: 'nour' }]) {
      const r = owed({ documented: true, taxInvoiceId: 'd305', ...over });
      expect(documentsDue(input({ receivables: [r], payments: [paid()] }), IL_PACK).map((i) => i.kind)).toEqual(['TAX_INVOICE_RECEIPT']);
    }
  });

  it('AC3: on payment, each payment, partial ones included, is due an invoice-receipt for its own amount', () => {
    const r = owed({ customerId: 'nour', paidMinor: ils(1700) });
    const items = documentsDue(input({
      receivables: [r],
      payments: [
        paid({ customerId: 'nour', amountMinor: ils(700), allocations: [{ receivableId: 'r1', amountMinor: ils(700) }] }),
        paid({ id: 'p2', customerId: 'nour', amountMinor: ils(1000) }),
      ],
    }), IL_PACK);
    expect(items.map((i) => [i.entry.id, i.kind, i.amountMinor, i.linkOnly, i.issuable])).toEqual([
      ['p1', 'TAX_INVOICE_RECEIPT', ils(700), true, true],
      ['p2', 'TAX_INVOICE_RECEIPT', ils(1000), false, true],
    ]);
  });

  it('AC3: payment request first, a partial payment is due an invoice-receipt (the payment request is listed apart)', () => {
    const r = owed({ customerId: 'quds' });
    const items = documentsDue(input({ receivables: [r], payments: [paid({ customerId: 'quds', amountMinor: ils(700), allocations: [{ receivableId: 'r1', amountMinor: ils(700) }] })] }), IL_PACK);
    expect(items.map((i) => `${i.entry.kind}:${i.kind}:${i.amountMinor}`)).toEqual([`receivable:PAYMENT_REQUEST:${ils(3400)}`, `payment:TAX_INVOICE_RECEIPT:${ils(700)}`]);
  });

  // MUT-660 N1 ("money received with no client is due an invoice-receipt") is SUPERSEDED by ADR-558 (MUT-1957, Basel 2026-12-14):
  // money received asks for the customer first. MUT-1956 (S3a): such a Received still waits in To issue, as one item that
  // can't be issued as it stands (NEEDS_CUSTOMER); the issue form asks for a customer, or Skip. Issue all never takes it.
  it('ADR-558 / MUT-1956: a Received with no client is one NEEDS_CUSTOMER item, never issuable as it stands', () => {
    const [item] = documentsDue(input({ payments: [paid({ customerId: null })] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'TAX_INVOICE_RECEIPT', customerId: null, issuable: false, reason: 'NEEDS_CUSTOMER', linkOnly: true, entry: { kind: 'payment' } });
    expect(documentsDue(input({ defaultPreference: 'PAYMENT_REQUEST_FIRST', payments: [paid({ customerId: null })] }), IL_PACK).map((i) => i.reason)).toEqual(['NEEDS_CUSTOMER']);
    expect(documentsDue(input({ dealerType: 'EXEMPT', payments: [paid({ customerId: null })] }), IL_PACK).map((i) => `${i.kind}:${i.reason}`)).toEqual(['RECEIPT:NEEDS_CUSTOMER']);
  });

  it('MUT-1956 (S3b): a no-client Received the person skipped is an issuable private sale', () => {
    const [item] = documentsDue(input({ payments: [paid({ customerId: null, privateSale: true })] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'TAX_INVOICE_RECEIPT', customerId: null, issuable: true, privateSale: true, linkOnly: true });
    expect(item).not.toHaveProperty('reason');
    expect(documentsDue(input({ dealerType: 'EXEMPT', payments: [paid({ customerId: null, privateSale: true })] }), IL_PACK).map((i) => `${i.kind}:${i.issuable}`)).toEqual(['RECEIPT:true']);
  });

  it('MUT-1956: a no-client Received not for invoice, documented, attached, reversed, carrying a receipt number, or recorded elsewhere is not listed', () => {
    for (const over of [{ notForInvoice: true }, { documented: true }, { externalInvoice: true }, { status: 'REVERSED' as const }, { receiptNumber: '77' }, { origin: 'INTEGRATION' as const }]) {
      expect(documentsDue(input({ payments: [paid({ customerId: null, ...over })] }), IL_PACK)).toEqual([]);
    }
  });

  it('MUT-1956: a no-client Received in a currency the pack can\'t issue keeps that reason', () => {
    expect(documentsDue(input({ payments: [paid({ customerId: null, currency: 'GBP' })] }), IL_PACK).map((i) => i.reason)).toEqual(['CURRENCY_NOT_ILS']);
  });

  it('AC4: no document, and not for invoice (the payment or its Owed), are due nothing', () => {
    expect(kinds(input({ payments: [paid({ customerId: 'zaid' })] }))).toEqual([]);
    expect(kinds(input({ payments: [paid({ customerId: 'nour', notForInvoice: true })] }))).toEqual([]);
    const r = owed({ customerId: 'nour', notForInvoice: true });
    expect(kinds(input({ receivables: [r], payments: [paid({ customerId: 'nour', allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] })] }))).toEqual([]);
  });

  it('an issued or attached document settles the payment; a receipt number settles only a receipt', () => {
    expect(kinds(input({ payments: [paid({ customerId: 'nour', documented: true })] }))).toEqual([]);
    expect(kinds(input({ payments: [paid({ customerId: 'nour', externalInvoice: true })] }))).toEqual([]);
    expect(kinds(input({ payments: [paid({ customerId: 'nour', receiptNumber: 'R-17' })] }))).toEqual([`payment:p1:TAX_INVOICE_RECEIPT:${ils(1000)}`]);
    const r = owed({ documented: true, taxInvoiceId: 'd305' });
    expect(kinds(input({ receivables: [r], payments: [paid({ receiptNumber: 'R-17', allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] })] }))).toEqual([]);
  });

  it('an invoice attached to the Owed, then a payment: the payment is due a receipt with nothing to apply to', () => {
    const r = owed({ externalInvoice: true });
    const [item] = documentsDue(input({ receivables: [r], payments: [paid({ allocations: [{ receivableId: 'r1', amountMinor: ils(1000) }] })] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'RECEIPT', linkOnly: true, issuable: true });
    expect(item).not.toHaveProperty('appliesToDocumentId');
  });

  it('reversed payments and document-made payments are due nothing', () => {
    expect(kinds(input({ payments: [paid({ customerId: 'nour', status: 'REVERSED' })] }))).toEqual([]);
    expect(kinds(input({ payments: [paid({ customerId: 'nour', origin: 'ISSUED_DOCUMENT' })] }))).toEqual([]);
  });

  // MUT-85 (ADR-372, Basel's option C, amends ADR-280): a lump sum is due one document per entry.
  it('a lump sum across Owed entries without documents is due an invoice-receipt per entry, each for its share, linked only', () => {
    const rs = [owed({ customerId: 'nour' }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    expect(items).toMatchObject([
      { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'payment', id: 'p1' }, shareOf: 'r1', amountMinor: ils(400), linkOnly: true, issuable: true },
      { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'payment', id: 'p1' }, shareOf: 'r2', amountMinor: ils(600), linkOnly: true, issuable: true },
    ]);
  });

  it('a lump sum share whose document is issued is no longer due; the other share still is', () => {
    const rs = [owed({ customerId: 'nour' }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', documentedShares: ['r1'], allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    expect(items).toMatchObject([{ shareOf: 'r2', amountMinor: ils(600) }]);
    expect(items).toHaveLength(1);
  });

  it('a lump sum with a documented share stays in shares after an allocation is released (never also a whole document)', () => {
    const rs = [owed({ customerId: 'nour' }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', documentedShares: ['r1'], allocations: [{ receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    expect(items).toMatchObject([{ shareOf: 'r2', amountMinor: ils(600) }]);
    expect(items).toHaveLength(1);
  });

  it('a lump sum share of an invoiced Owed is due a receipt on its invoice; the uninvoiced share an invoice-receipt', () => {
    const rs = [owed({ customerId: 'nour', documented: true, taxInvoiceId: 'd305' }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    expect(items).toMatchObject([
      { kind: 'RECEIPT', shareOf: 'r1', amountMinor: ils(400), appliesToDocumentId: 'd305', issuable: true },
      { kind: 'TAX_INVOICE_RECEIPT', shareOf: 'r2', amountMinor: ils(600), issuable: true },
    ]);
  });

  it('a lump sum share on a not-for-invoice Owed is due nothing; the other share its own document', () => {
    const rs = [owed({ customerId: 'nour', notForInvoice: true }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    expect(items).toMatchObject([{ kind: 'TAX_INVOICE_RECEIPT', shareOf: 'r2', amountMinor: ils(600), issuable: true }]);
    expect(items).toHaveLength(1);
  });

  it('a lump sum share on a payment request is due the invoice-receipt that refers to it', () => {
    const rs = [owed({ customerId: 'nour', paymentRequestId: 'd300' }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    expect(items).toMatchObject([
      { kind: 'TAX_INVOICE_RECEIPT', shareOf: 'r1', amountMinor: ils(400), appliesToDocumentId: 'd300' },
      { kind: 'TAX_INVOICE_RECEIPT', shareOf: 'r2', amountMinor: ils(600) },
    ]);
  });

  it('a lump sum on Tax invoice first is due nothing per share until each Owed has its tax invoice', () => {
    const rs = [owed({ customerId: 'nour' }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ preferences: new Map([['nour', 'TAX_INVOICE_FIRST']]), receivables: rs, payments: [paid({ customerId: 'nour', allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    expect(items.filter((i) => i.entry.kind === 'payment')).toEqual([]);
  });

  it('a payment that is not all allocated across its Owed stays one item (the rule before MUT-85)', () => {
    const rs = [owed({ customerId: 'nour', documented: true, taxInvoiceId: 'd305' }), owed({ id: 'r2', customerId: 'nour' })];
    const [item] = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(500) }] })] }), IL_PACK);
    expect(item).toMatchObject({ issuable: false, reason: 'MIXED_ALLOCATION' });
    expect(item!.shareOf).toBeUndefined();
  });

  it('a split recorded through a connected app stays one item', () => {
    const rs = [owed({ customerId: 'nour' }), owed({ id: 'r2', customerId: 'nour' })];
    const items = documentsDue(input({ receivables: rs, payments: [paid({ customerId: 'nour', origin: 'INTEGRATION', allocations: [{ receivableId: 'r1', amountMinor: ils(400) }, { receivableId: 'r2', amountMinor: ils(600) }] })] }), IL_PACK);
    // MUT-668: issuable now, linked only.
    expect(items).toMatchObject([{ amountMinor: ils(1000), issuable: true, linkOnly: true }]);
  });

  it('MUT-668: a payment recorded through the API or a connected app is issuable, link only', () => {
    const [item] = documentsDue(input({ payments: [paid({ customerId: 'nour', origin: 'INTEGRATION' })] }), IL_PACK);
    expect(item).toMatchObject({ kind: 'TAX_INVOICE_RECEIPT', issuable: true, linkOnly: true });
    expect(item).not.toHaveProperty('reason');
  });

  it('MUT-668: an API-recorded payment already documented, or in a currency the pack cannot issue, keeps its answer', () => {
    expect(documentsDue(input({ payments: [paid({ customerId: 'nour', origin: 'INTEGRATION', documented: true })] }), IL_PACK)).toEqual([]);
    expect(documentsDue(input({ payments: [paid({ customerId: 'nour', origin: 'INTEGRATION', currency: 'USD' })] }), IL_PACK)[0]).toMatchObject({ issuable: false, reason: 'CURRENCY_NOT_ILS' });
  });

  it('a non-shekel payment is listed, not issuable', () => {
    expect(documentsDue(input({ payments: [paid({ customerId: 'nour', currency: 'USD' })] }), IL_PACK)[0]).toMatchObject({ issuable: false, reason: 'CURRENCY_NOT_ILS', currency: 'USD' });
  });

  it('an exempt dealer: every counted payment is due a receipt, and a receipt number settles it', () => {
    expect(documentsDue(input({ dealerType: 'EXEMPT', payments: [paid({ customerId: 'nour' })] }), IL_PACK)[0]).toMatchObject({ kind: 'RECEIPT', issuable: true });
    expect(kinds(input({ dealerType: 'EXEMPT', payments: [paid({ customerId: 'nour', receiptNumber: 'R-1' })] }))).toEqual([]);
    expect(kinds(input({ dealerType: 'EXEMPT', payments: [paid({ customerId: 'zaid' })] }))).toEqual([]);
  });
});

describe('documentsDue: order and the older-than filter', () => {
  it('groups by client, oldest first within a client; money with no client comes last (MUT-1956)', () => {
    const items = documentsDue(input({
      payments: [
        paid({ id: 'a', customerId: null, receivedOn: '2026-01-01' }),
        paid({ id: 'b', customerId: 'nour', receivedOn: '2026-11-19' }),
        paid({ id: 'c', customerId: 'nour', receivedOn: '2026-10-28' }),
      ],
      receivables: [owed({ id: 'r9', postingDate: '2026-11-02' })],
    }), IL_PACK);
    expect(items.map((i) => i.entry.id)).toEqual(['c', 'b', 'r9', 'a']);
  });

  it('olderThan keeps items dated before today minus N months, month ends included', () => {
    const items = documentsDue(input({
      payments: [
        paid({ id: 'old', customerId: 'nour', receivedOn: '2026-05-21' }),
        paid({ id: 'edge', customerId: 'nour', receivedOn: '2026-05-22' }),
        paid({ id: 'new', customerId: 'nour', receivedOn: '2026-11-01' }),
      ],
    }), IL_PACK);
    expect(olderThan(items, 6, '2026-11-22').map((i) => i.entry.id)).toEqual(['old']);
    expect(olderThan(items, 0, '2026-11-22')).toHaveLength(3);
    expect(olderThan(items.slice(0, 1), 3, '2026-05-31').map((i) => i.entry.id)).toEqual([]);
    expect(olderThan([{ ...items[0]!, date: '2026-02-27' }], 3, '2026-05-31').map((i) => i.date)).toEqual(['2026-02-27']);
  });
});

describe('MUT-1296: the business issues its invoices in another system', () => {
  const busy = (over: Partial<DocumentsDueInput> = {}) =>
    input({
      receivables: [owed(), owed({ id: 'r2', customerId: 'quds', paymentRequestId: 'pr1' })],
      payments: [
        paid({ customerId: 'nour' }),
        paid({ id: 'p2', customerId: 'quds', allocations: [{ receivableId: 'r2', amountMinor: ils(1000) }] }),
        paid({ id: 'p3', customerId: 'rami', amountMinor: ils(4000), allocations: [{ receivableId: 'r1', amountMinor: ils(3400) }] }),
      ],
      ...over,
    });

  it('nothing is due for any entry while on, an exempt dealer included (T1)', () => {
    expect(kinds(busy())).not.toEqual([]);
    expect(kinds(busy({ issuesElsewhere: true }))).toEqual([]);
    expect(kinds(busy({ issuesElsewhere: true, dealerType: 'EXEMPT' }))).toEqual([]);
  });

  it('off (false or absent) answers exactly as before (T2)', () => {
    expect(kinds(busy({ issuesElsewhere: false }))).toEqual(kinds(busy()));
  });
});
