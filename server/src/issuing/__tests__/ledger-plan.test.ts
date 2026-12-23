import { describe, expect, it } from 'vitest';
import { entryAmount, fromEntryMode, ledgerPlan, postsNewOwed, type EntryState } from '../ledger-plan.js';
import type { IssueDocumentInput } from '../../repositories/ports.js';

/** MUT-660: whether a document takes its entry over (MUT-648's path) or is linked to it, leaving its money as recorded. */

const owed = (over: Partial<EntryState> = {}): EntryState => ({
  kind: 'receivable',
  origin: 'ADJUSTMENT',
  deleted: false,
  posted: true,
  customerId: 'c1',
  currency: 'ILS',
  grossMinor: 340_000n,
  creditedMinor: 0n,
  allocatedMinor: 0n,
  documented: false,
  ...over,
});
const received = (over: Partial<EntryState> = {}): EntryState => owed({ kind: 'payment', origin: 'CAPTURE', grossMinor: 100_000n, ...over });

describe('fromEntryMode', () => {
  it('an untouched recorded Owed is taken over by its tax invoice', () => {
    expect(fromEntryMode(owed(), 'TAX_INVOICE')).toBe('take');
  });

  it('an agreement\'s charge, or a credited Owed, gets its tax invoice linked: its money and agreement stay', () => {
    expect(fromEntryMode(owed({ origin: 'INSTALLMENT' }), 'TAX_INVOICE')).toBe('link');
    expect(fromEntryMode(owed({ origin: 'RETAINER_CHARGE' }), 'TAX_INVOICE')).toBe('link');
    expect(fromEntryMode(owed({ creditedMinor: 40_000n }), 'TAX_INVOICE')).toBe('link');
    expect(fromEntryMode(owed({ origin: 'INSTALLMENT' }), 'RECEIPT')).toBeNull();
  });

  it('an Owed that is deleted, document-owned, already documented or fully credited takes no document', () => {
    expect(fromEntryMode(owed({ deleted: true }), 'TAX_INVOICE')).toBeNull();
    expect(fromEntryMode(owed({ origin: 'ISSUED_DOCUMENT' }), 'TAX_INVOICE')).toBeNull();
    expect(fromEntryMode(owed({ origin: 'INSTALLMENT', documented: true }), 'TAX_INVOICE')).toBeNull();
    expect(fromEntryMode(owed({ origin: 'INSTALLMENT', creditedMinor: 340_000n }), 'TAX_INVOICE')).toBeNull();
  });

  it('an unallocated captured Received is taken over (an invoice-receipt needs a client for its Owed)', () => {
    expect(fromEntryMode(received(), 'TAX_INVOICE_RECEIPT')).toBe('take');
    expect(fromEntryMode(received(), 'RECEIPT')).toBe('take');
    expect(fromEntryMode(received({ customerId: null }), 'RECEIPT')).toBe('take');
  });

  it('an allocated Received, or no-client money taking an invoice-receipt, gets the document linked: nothing is posted', () => {
    expect(fromEntryMode(received({ allocatedMinor: 40_000n }), 'TAX_INVOICE_RECEIPT')).toBe('link');
    expect(fromEntryMode(received({ allocatedMinor: 100_000n }), 'RECEIPT')).toBe('link');
    expect(fromEntryMode(received({ customerId: null }), 'TAX_INVOICE_RECEIPT')).toBe('link');
  });

  it('MUT-668: money an app recorded (INTEGRATION) is always linked, never taken over; a posted one only, and only by a receipt', () => {
    expect(fromEntryMode(received({ origin: 'INTEGRATION' }), 'TAX_INVOICE_RECEIPT')).toBe('link');
    expect(fromEntryMode(received({ origin: 'INTEGRATION' }), 'RECEIPT')).toBe('link');
    expect(fromEntryMode(received({ origin: 'INTEGRATION', allocatedMinor: 100_000n }), 'RECEIPT')).toBe('link');
    expect(fromEntryMode(received({ origin: 'INTEGRATION' }), 'TAX_INVOICE')).toBeNull();
    expect(fromEntryMode(received({ origin: 'INTEGRATION', posted: false }), 'RECEIPT')).toBeNull();
    expect(fromEntryMode(received({ origin: 'INTEGRATION', documented: true }), 'RECEIPT')).toBeNull();
  });

  it('a Received that is reversed, document-made, recorded elsewhere or already documented takes no document', () => {
    expect(fromEntryMode(received({ posted: false }), 'RECEIPT')).toBeNull();
    expect(fromEntryMode(received({ origin: 'ISSUED_DOCUMENT' }), 'RECEIPT')).toBeNull();
    expect(fromEntryMode(received({ documented: true, allocatedMinor: 1n }), 'RECEIPT')).toBeNull();
    expect(fromEntryMode(received(), 'TAX_INVOICE')).toBeNull();
    expect(fromEntryMode(null, 'RECEIPT')).toBeNull();
  });

  it('the amount a document must match: an Owed\'s gross less credits, a Received\'s amount', () => {
    expect(entryAmount(owed({ creditedMinor: 40_000n }))).toBe(300_000n);
    expect(entryAmount(received({ allocatedMinor: 50n }))).toBe(100_000n);
  });
});

describe('MUT-662: payment request ledger rows', () => {
  const composed = { lines: [], subtotalMinor: 340_000n, discountMinor: 0n, netMinor: 340_000n, vatRateBasisPoints: 1800, vatMinor: 61_200n, grossMinor: 401_200n, pricesIncludeVat: false };
  const issue = (over: Partial<IssueDocumentInput> = {}) =>
    ({ docType: 'PAYMENT_REQUEST', customerId: 'c1', currency: 'ILS', composed, titlePrefix: 'דרישת תשלום', documentDate: '2026-11-22', dueDate: null, payment: null, appliesToDocumentId: null, fromEntry: null, ...over }) as IssueDocumentInput;

  it('from an Owed: always linked, never taking it over, posting nothing', () => {
    expect(fromEntryMode(owed(), 'PAYMENT_REQUEST')).toBe('link');
    expect(fromEntryMode(owed({ origin: 'INSTALLMENT' }), 'PAYMENT_REQUEST')).toBe('link');
    expect(fromEntryMode(owed({ documented: true }), 'PAYMENT_REQUEST')).toBeNull();
    expect(ledgerPlan(issue({ fromEntry: { kind: 'receivable', id: 'r1' } }), 7)).toEqual({ receivable: null, payments: [], credit: null });
    expect(postsNewOwed(issue({ fromEntry: { kind: 'receivable', id: 'r1' } }))).toBe(false);
  });

  it('with no entry: an ordinary Owed (ADJUSTMENT) that cancelling the request leaves', () => {
    const plan = ledgerPlan(issue(), 7);
    expect(plan.receivable).toMatchObject({ origin: 'ADJUSTMENT', grossMinor: 401_200n, title: 'דרישת תשלום 7' });
    expect(plan.payments).toEqual([]);
    expect(postsNewOwed(issue())).toBe(true);
  });

  it("an invoice-receipt that settles a request posts only a Received paying the request's Owed", () => {
    const plan = ledgerPlan(issue({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: 'pr7', payment: { method: 'BANK', reference: null, receivedOn: '2026-11-22' } }), 1050);
    expect(plan.receivable).toBeNull();
    expect(plan.payments).toEqual([expect.objectContaining({ allocate: 'applies', amountMinor: 401_200n })]);
    expect(postsNewOwed(issue({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: 'pr7' }))).toBe(false);
    expect(postsNewOwed(issue({ docType: 'TAX_INVOICE_RECEIPT' }))).toBe(true);
  });
});

describe('MUT-2167: a tax invoice for a receipt posts nothing', () => {
  const composed = { lines: [], subtotalMinor: 50_000n, discountMinor: 0n, netMinor: 50_000n, vatRateBasisPoints: 1800, vatMinor: 9_000n, grossMinor: 59_000n, pricesIncludeVat: true };
  const invoice = { docType: 'TAX_INVOICE', customerId: 'c1', currency: 'ILS', composed, titlePrefix: 'חשבונית מס', documentDate: '2026-11-05', dueDate: null, payment: null, appliesToDocumentId: 'rc1', fromEntry: null } as unknown as IssueDocumentInput;

  it('no Owed (the receipt\'s Received is the income), no Received, no credit; no Owed number is taken', () => {
    expect(ledgerPlan(invoice, 9)).toEqual({ receivable: null, payments: [], credit: null });
    expect(postsNewOwed(invoice)).toBe(false);
    expect(postsNewOwed({ ...invoice, appliesToDocumentId: null })).toBe(true);
  });
});

describe('MUT-1975: a quote posts nothing', () => {
  const composed = { lines: [], subtotalMinor: 340_000n, discountMinor: 0n, netMinor: 340_000n, vatRateBasisPoints: 1800, vatMinor: 61_200n, grossMinor: 401_200n, pricesIncludeVat: false };
  const quote = { docType: 'QUOTE', customerId: 'c1', currency: 'ILS', composed, titlePrefix: 'הצעת מחיר', documentDate: '2026-12-14', dueDate: null, payment: null, appliesToDocumentId: null, fromEntry: null } as unknown as IssueDocumentInput;

  it('no Owed, no Received, no credit', () => {
    expect(ledgerPlan(quote, 7)).toEqual({ receivable: null, payments: [], credit: null });
    expect(postsNewOwed(quote)).toBe(false);
  });

  it('MUT-2143: nor does a delivery note, priced or not', () => {
    const note = { ...quote, docType: 'DELIVERY_NOTE', titlePrefix: 'תעודת משלוח' } as unknown as IssueDocumentInput;
    expect(ledgerPlan(note, 3)).toEqual({ receivable: null, payments: [], credit: null });
    expect(postsNewOwed(note)).toBe(false);
  });
});

describe('MUT-1322 (ADR-705): withholding tax on a 320 or 400', () => {
  const composed = { lines: [], subtotalMinor: 1_000_000n, discountMinor: 0n, netMinor: 1_000_000n, vatRateBasisPoints: 0, vatMinor: 0n, grossMinor: 1_000_000n, pricesIncludeVat: false };
  const receipt = (over: Partial<IssueDocumentInput> = {}) =>
    ({ docType: 'RECEIPT', customerId: 'c1', currency: 'ILS', composed, titlePrefix: 'קבלה', documentDate: '2026-12-19', dueDate: null, payment: { method: 'BANK', reference: null, receivedOn: '2026-12-19' }, appliesToDocumentId: 'inv1', fromEntry: null, withheldMinor: 50_000n, withholdingRateBp: 500, ...over }) as IssueDocumentInput;

  it('one line from `payment`: the line is the money (gross − withheld); its Payment carries the withheld part and the gross', () => {
    const plan = ledgerPlan(receipt(), 12);
    expect(plan.payments).toEqual([expect.objectContaining({ amountMinor: 1_000_000n, withheldMinor: 50_000n, withholdingRateBp: 500, allocate: 'applies' })]);
  });

  it('several lines: only the first Payment carries the withheld part', () => {
    const paymentLines = [
      { method: 'BANK' as const, reference: null, receivedOn: '2026-12-19', cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, amountMinor: 900_000n },
      { method: 'CASH' as const, reference: null, receivedOn: '2026-12-19', cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, amountMinor: 50_000n },
    ];
    const plan = ledgerPlan(receipt({ paymentLines }), 12);
    expect(plan.payments.map((p) => [p.amountMinor, p.withheldMinor ?? 0n])).toEqual([[950_000n, 50_000n], [50_000n, 0n]]);
  });

  it('no withholding: the plan is as before (no withheld fields)', () => {
    const plain = receipt();
    delete plain.withheldMinor;
    delete plain.withholdingRateBp;
    const plan = ledgerPlan(plain, 12);
    expect(plan.payments).toEqual([expect.objectContaining({ amountMinor: 1_000_000n })]);
    expect(plan.payments[0]).not.toHaveProperty('withheldMinor');
  });
});
