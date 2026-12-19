import { describe, expect, it } from 'vitest';
import { customerSkipAllowed, nextStepAfterIssueItem, nextStepAfterMoney, type NextStepInput } from '../next-step.js';

/** MUT-1957 (ADR-558): the one rule behind every money-in answer's `next`. */
const DOC = { id: 'd1', docType: 'TAX_INVOICE_RECEIPT' as const, number: 7, documentDate: '2026-11-06' };
const DUE: NonNullable<NextStepInput['due']> = { kind: 'TAX_INVOICE_RECEIPT', issuable: true };

const input = (over: Partial<NextStepInput<typeof DOC>> = {}): NextStepInput<typeof DOC> => ({
  invoicing: true,
  customerId: 'rami',
  skipCustomer: false,
  preference: 'ON_PAYMENT',
  notForInvoice: false,
  due: DUE,
  taxInvoiceFirstWaiting: false,
  attempt: { status: 'none' },
  offerAfterSaving: true,
  ...over,
});

describe('nextStepAfterMoney', () => {
  it('NONE when the profile has no invoicing, with or without a customer', () => {
    expect(nextStepAfterMoney(input({ invoicing: false })).state).toBe('NONE');
    expect(nextStepAfterMoney(input({ invoicing: false, customerId: null })).state).toBe('NONE');
  });

  it('ISSUED carries the document', () => {
    expect(nextStepAfterMoney(input({ attempt: { status: 'issued', document: DOC } }))).toMatchObject({ state: 'ISSUED', document: DOC });
  });

  it('OFFER names the document type and what it applies to; the setting off keeps the place and drops the offer', () => {
    expect(nextStepAfterMoney(input({ due: { ...DUE, appliesToDocumentId: 'req1' } }))).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: 'req1', skipCustomer: false }] });
    expect(nextStepAfterMoney(input({ offerAfterSaving: false }))).toMatchObject({ state: 'WAITS', place: 'TO_ISSUE', why: 'OFFER_OFF', offers: [] });
  });

  it('issue false waits in To issue (LATER)', () => {
    expect(nextStepAfterMoney(input({ attempt: { status: 'not_requested' } }))).toMatchObject({ state: 'WAITS', place: 'TO_ISSUE', why: 'LATER' });
  });

  it('held and failed wait in To issue with the refusal code; a setup that is not done says so', () => {
    expect(nextStepAfterMoney(input({ attempt: { status: 'held', reason: 'ALLOCATION_HELD' } }))).toMatchObject({ why: 'HELD', reason: 'ALLOCATION_HELD', place: 'TO_ISSUE' });
    expect(nextStepAfterMoney(input({ attempt: { status: 'failed', reason: 'ALLOCATION_NUMBER_REQUIRED' } }))).toMatchObject({ why: 'FAILED', reason: 'ALLOCATION_NUMBER_REQUIRED' });
    expect(nextStepAfterMoney(input({ attempt: { status: 'failed', reason: 'ISSUING_SETUP_INCOMPLETE' } }))).toMatchObject({ why: 'SETUP_INCOMPLETE' });
  });

  it('a due item that cannot be issued here waits as NOT_ISSUABLE with its reason', () => {
    expect(nextStepAfterMoney(input({ due: { ...DUE, issuable: false, reason: 'CURRENCY_NOT_ILS' } }))).toMatchObject({ state: 'WAITS', why: 'NOT_ISSUABLE', reason: 'CURRENCY_NOT_ILS' });
  });

  it('tax invoice first with no tax invoice yet: the tax invoice waits, with no offer', () => {
    expect(nextStepAfterMoney(input({ preference: 'TAX_INVOICE_FIRST', due: null, taxInvoiceFirstWaiting: true }))).toMatchObject({ state: 'WAITS', place: 'TO_ISSUE', why: 'TAX_INVOICE_FIRST', offers: [] });
  });

  it('no document, or marked not for invoice, is kept Without document', () => {
    expect(nextStepAfterMoney(input({ preference: 'NO_DOCUMENT', due: null }))).toMatchObject({ state: 'WAITS', place: 'WITHOUT_DOCUMENT', why: 'NO_DOCUMENT' });
    expect(nextStepAfterMoney(input({ notForInvoice: true, due: null }))).toMatchObject({ place: 'WITHOUT_DOCUMENT', why: 'NOT_FOR_INVOICE' });
  });

  it('nothing due and nothing waiting (already documented) is NONE', () => {
    expect(nextStepAfterMoney(input({ due: null })).state).toBe('NONE');
  });

  describe('ADR-558: no customer', () => {
    it('asks for the customer first, with no offer, whatever the preference or the setting', () => {
      for (const preference of ['ON_PAYMENT', 'PAYMENT_REQUEST_FIRST', 'TAX_INVOICE_FIRST', 'NO_DOCUMENT'] as const) {
        expect(nextStepAfterMoney(input({ customerId: null, preference, due: null }))).toEqual({ state: 'NEEDS_CUSTOMER', document: null, offers: [], place: null, why: null, reason: null, canSkip: true });
      }
      expect(nextStepAfterMoney(input({ customerId: null, offerAfterSaving: false, due: null })).state).toBe('NEEDS_CUSTOMER');
    });

    it('an explicit Skip offers a customer-less 320, which the issue request must name', () => {
      expect(nextStepAfterMoney(input({ customerId: null, skipCustomer: true, due: null }))).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, skipCustomer: true }] });
    });

    it('a Skip with the offer off, or put off for Later, is kept Without document', () => {
      // MUT-1956 (S3b): a skipped sale is remembered as a private sale and waits in To issue.
      expect(nextStepAfterMoney(input({ customerId: null, skipCustomer: true, due: null, offerAfterSaving: false }))).toMatchObject({ place: 'TO_ISSUE', why: 'PRIVATE_SALE' });
      expect(nextStepAfterMoney(input({ customerId: null, skipCustomer: true, due: null, attempt: { status: 'not_requested' } }))).toMatchObject({ place: 'TO_ISSUE', why: 'PRIVATE_SALE' });
    });
  });
});

describe('customerSkipAllowed (ADR-558 point 2)', () => {
  it('a receipt, or an invoice-receipt from a Received entry; never a tax invoice, a payment request or a credit note', () => {
    expect(customerSkipAllowed('RECEIPT', false)).toBe(true);
    expect(customerSkipAllowed('TAX_INVOICE_RECEIPT', true)).toBe(true);
    expect(customerSkipAllowed('TAX_INVOICE_RECEIPT', false)).toBe(false);
    for (const type of ['TAX_INVOICE', 'PAYMENT_REQUEST', 'CREDIT_NOTE'] as const) expect(customerSkipAllowed(type, true)).toBe(false);
  });
});

describe('nextStepAfterIssueItem (Issue all)', () => {
  it('issued names the document; held and refused wait in To issue with the refusal; never-due items have no step', () => {
    expect(nextStepAfterIssueItem('issued', null, DOC)).toMatchObject({ state: 'ISSUED', document: DOC });
    expect(nextStepAfterIssueItem('held', 'ALLOCATION_HELD', null)).toMatchObject({ place: 'TO_ISSUE', why: 'HELD', reason: 'ALLOCATION_HELD' });
    expect(nextStepAfterIssueItem('refused', 'CURRENCY_NOT_ILS', null)).toMatchObject({ why: 'NOT_ISSUABLE' });
    expect(nextStepAfterIssueItem('refused', 'ISSUING_SETUP_INCOMPLETE', null)).toMatchObject({ why: 'SETUP_INCOMPLETE' });
    expect(nextStepAfterIssueItem('refused', 'PLAN_LIMIT', null)).toMatchObject({ why: 'FAILED', reason: 'PLAN_LIMIT' });
    expect(nextStepAfterIssueItem('refused', 'NOT_DUE', null).state).toBe('NONE');
    expect(nextStepAfterIssueItem('refused', 'OTHER_CLIENT', null).state).toBe('NONE');
  });
});
