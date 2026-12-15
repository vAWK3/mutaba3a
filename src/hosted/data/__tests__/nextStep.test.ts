import { describe, expect, it } from 'vitest';
import type { NextStep } from '../../api/client';
import { actedProps, nextOfIssueResult, nextStateOf, nextStepCardKind, offerLabelKey, placeLocation, shownProps, waitsLineKey, waitsReasonKey } from '../nextStep';

const base: NextStep = { state: 'NONE', document: null, offers: [], place: null, why: null, reason: null, canSkip: null };
const doc = { id: 'd1111111-1111-4111-8111-111111111111', docType: 'TAX_INVOICE_RECEIPT' as const, number: 70045, documentDate: '2026-12-14' };
const issued: NextStep = { ...base, state: 'ISSUED', document: doc };
const offer: NextStep = { ...base, state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, skipCustomer: false }] };
const waits = (place: 'TO_ISSUE' | 'WITHOUT_DOCUMENT', why: NonNullable<NextStep['why']>, reason: string | null = null): NextStep => ({ ...base, state: 'WAITS', place, why, reason });
const has = () => true;

describe('nextStepCardKind (MUT-1957): NONE and a missing answer show no card', () => {
  it('maps each state to its card', () => {
    expect(nextStepCardKind(issued)).toBe('issued');
    expect(nextStepCardKind(offer)).toBe('offer');
    expect(nextStepCardKind(waits('TO_ISSUE', 'LATER'))).toBe('waits');
    expect(nextStepCardKind({ ...base, state: 'NEEDS_CUSTOMER', canSkip: true })).toBe('needs_customer');
  });
  it('shows nothing for NONE, no answer, or a state with nothing to show', () => {
    expect(nextStepCardKind(base)).toBeNull();
    expect(nextStepCardKind(undefined)).toBeNull();
    expect(nextStepCardKind(null)).toBeNull();
    expect(nextStepCardKind({ ...base, state: 'ISSUED' })).toBeNull();
    expect(nextStepCardKind({ ...base, state: 'OFFER' })).toBeNull();
    expect(nextStepCardKind({ ...base, state: 'WAITS' })).toBeNull();
  });
});

describe('the WAITS lines', () => {
  it('names the place: To issue, the tax invoice first, or Without document', () => {
    expect(waitsLineKey(waits('TO_ISSUE', 'LATER'))).toBe('hosted.settleClient.doc.held');
    expect(waitsLineKey(waits('TO_ISSUE', 'OFFER_OFF'))).toBe('hosted.settleClient.doc.held');
    expect(waitsLineKey(waits('TO_ISSUE', 'TAX_INVOICE_FIRST'))).toBe('hosted.nextStep.taxInvoiceWaits');
    expect(waitsLineKey(waits('WITHOUT_DOCUMENT', 'NO_DOCUMENT'))).toBe('hosted.nextStep.keptWithout');
    expect(waitsLineKey(waits('WITHOUT_DOCUMENT', 'NOT_FOR_INVOICE'))).toBe('hosted.nextStep.keptWithout');
  });

  it('adds a second line only for a held or refused document: MUT-1952 message first, the existing held or failed line otherwise', () => {
    expect(waitsReasonKey(waits('TO_ISSUE', 'LATER'), has)).toBeNull();
    expect(waitsReasonKey(waits('TO_ISSUE', 'OFFER_OFF'), has)).toBeNull();
    expect(waitsReasonKey(waits('WITHOUT_DOCUMENT', 'NO_DOCUMENT'), has)).toBeNull();
    // a code the map has its own message for
    expect(waitsReasonKey(waits('TO_ISSUE', 'FAILED', 'ALLOCATION_NUMBER_REQUIRED'), has)).toBe('hosted.issue.refusals.ALLOCATION_NUMBER_REQUIRED');
    // MUT-1952 gave the held and Tax Authority codes their own messages
    expect(waitsReasonKey(waits('TO_ISSUE', 'HELD', 'ALLOCATION_HELD'), has)).toBe('hosted.issue.refusals.ALLOCATION_HELD');
    expect(waitsReasonKey(waits('TO_ISSUE', 'FAILED', 'TAX_AUTHORITY_UNAVAILABLE'), has)).toBe('hosted.issue.refusals.TAX_AUTHORITY_UNAVAILABLE');
    // no code, or a code that keeps the general line (a drawer prompt), falls to the existing held / failed lines (no copy invented)
    expect(waitsReasonKey(waits('TO_ISSUE', 'HELD', null), has)).toBe('hosted.settle.issue.held');
    expect(waitsReasonKey(waits('TO_ISSUE', 'FAILED', 'PLAN_LIMIT'), has)).toBe('hosted.settle.issue.failed');
    expect(waitsReasonKey(waits('TO_ISSUE', 'SETUP_INCOMPLETE', 'ISSUING_SETUP_INCOMPLETE'), has)).toBe('hosted.issue.refusals.ISSUING_SETUP_INCOMPLETE');
  });

  it('explains a not-issuable payment by its due reason when the portal has one, else says nothing', () => {
    expect(waitsReasonKey(waits('TO_ISSUE', 'NOT_ISSUABLE', 'RECORDED_ELSEWHERE'), has)).toBe('hosted.documentsDue.reasons.RECORDED_ELSEWHERE');
    expect(waitsReasonKey(waits('TO_ISSUE', 'NOT_ISSUABLE', 'CURRENCY_NOT_ILS'), () => false)).toBeNull();
    expect(waitsReasonKey(waits('TO_ISSUE', 'NOT_ISSUABLE', null), has)).toBeNull();
  });

  it('links To issue to Income and Without document to the Documents bucket', () => {
    expect(placeLocation('p1', 'TO_ISSUE')).toEqual({ to: '/p/p1/documents/to-issue', search: {} });
    expect(placeLocation('p1', 'WITHOUT_DOCUMENT')).toEqual({ to: '/p/p1/documents/issued', search: { withoutDocument: '1' } });
  });

  it('labels an offer with the approved document names', () => {
    expect(offerLabelKey('TAX_INVOICE_RECEIPT')).toBe('hosted.issue.offer.TAX_INVOICE_RECEIPT');
    expect(offerLabelKey('RECEIPT')).toBe('hosted.issue.offer.RECEIPT');
  });
});

describe('analytics properties (contract 2.154.0): closed lists only', () => {
  it('income_recorded carries next_state when there is an answer', () => {
    expect(nextStateOf(offer)).toEqual({ next_state: 'offer' });
    expect(nextStateOf({ ...base, state: 'NEEDS_CUSTOMER' })).toEqual({ next_state: 'needs_customer' });
    expect(nextStateOf(undefined)).toEqual({});
  });

  it('shown: state, the place and why for a WAITS, the document type for an offer or an issued document, preference and currency', () => {
    expect(shownProps(waits('WITHOUT_DOCUMENT', 'NO_DOCUMENT'), 'settle', 'USD', 'NO_DOCUMENT')).toEqual({ path: 'settle', state: 'waits', place: 'without_document', why: 'no_document', preference: 'no_document', currency: 'USD' });
    expect(shownProps(offer, 'received', 'USD', 'PAYMENT_REQUEST_FIRST')).toEqual({ path: 'received', state: 'offer', doc_type: 'tax_invoice_receipt', preference: 'payment_request_first', currency: 'USD' });
    expect(shownProps(issued, 'cheque', 'ILS', null)).toEqual({ path: 'cheque', state: 'issued', doc_type: 'tax_invoice_receipt', currency: 'ILS' });
  });

  it('never carries an amount, a name, a number or an id', () => {
    const all = JSON.stringify([shownProps(issued, 'settle', 'ILS', 'ON_PAYMENT'), shownProps(waits('TO_ISSUE', 'FAILED', 'SOME_CODE'), 'issue_all', 'ILS', null), actedProps('issue', 'settle', 'RECEIPT', 'ON_PAYMENT')]);
    expect(all).not.toContain(doc.id);
    expect(all).not.toContain('70045');
    expect(all).not.toContain('SOME_CODE');
  });

  it('acted: the doc type only with Issue', () => {
    expect(actedProps('issue', 'received', 'TAX_INVOICE_RECEIPT', 'ON_PAYMENT')).toEqual({ action: 'issue', path: 'received', doc_type: 'tax_invoice_receipt', preference: 'on_payment' });
    expect(actedProps('later', 'received', 'TAX_INVOICE_RECEIPT', null)).toEqual({ action: 'later', path: 'received' });
    expect(actedProps('open_place', 'settle', null, 'NO_DOCUMENT')).toEqual({ action: 'open_place', path: 'settle', preference: 'no_document' });
  });
});

describe('nextOfIssueResult: what Issue on an offered payment answers', () => {
  it("takes the server's next as it is", () => {
    const next = waits('TO_ISSUE', 'HELD', 'ALLOCATION_HELD');
    expect(nextOfIssueResult({ status: 'held', reason: 'ALLOCATION_HELD', document: null, next })).toBe(next);
  });
  it('falls back to ISSUED with the document, or WAITS in To issue with the refusal code', () => {
    expect(nextOfIssueResult({ status: 'issued', reason: null, document: doc })).toMatchObject({ state: 'ISSUED', document: { number: 70045 } });
    expect(nextOfIssueResult({ status: 'refused', reason: 'MATTER_REQUIRED', document: null })).toMatchObject({ state: 'WAITS', place: 'TO_ISSUE', why: 'FAILED', reason: 'MATTER_REQUIRED' });
    expect(nextOfIssueResult({ status: 'held', reason: null, document: null })).toMatchObject({ why: 'HELD' });
    expect(nextOfIssueResult(undefined)).toMatchObject({ state: 'WAITS', why: 'FAILED' });
  });
});
