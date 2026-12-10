import { describe, expect, it } from 'vitest';
import { incomeChipTarget, incomeChipsFor, incomeViewAvailable, nextStepForOwed, nextStepForReceived, type IncomeViewFacts } from '../incomeViews';
import { parseIncomePage } from '../../../data/filters';

const P = '11111111-1111-4111-8111-111111111111';
const base: IncomeViewFacts = { invoices: null, issuing: false, issuesElsewhere: false };
const keys = (facts: Partial<IncomeViewFacts>) => incomeChipsFor({ ...base, ...facts }).map((c) => c.key);

/** MUT-1413 (ADR-486): Income's views, Owed · Received · To issue · Documents, plus Invoices where the inbox is on. */
describe('incomeChipsFor', () => {
  it('is Owed · Received · Documents where nothing is set up', () => {
    expect(keys({})).toEqual(['owed', 'received', 'documents']);
  });

  it('adds To issue where issuing is on', () => {
    expect(keys({ issuing: true })).toEqual(['owed', 'received', 'toIssue', 'documents']);
  });

  it('puts Invoices after Owed, with its count when invoices wait', () => {
    expect(keys({ invoices: { toReview: 0 }, issuing: true })).toEqual(['owed', 'invoices', 'received', 'toIssue', 'documents']);
    expect(incomeChipsFor({ ...base, invoices: { toReview: 9 } })[1]).toEqual({ value: 'invoices', key: 'invoicesCount', count: 9 });
  });

  it('while the profile issues elsewhere: Invoices first, and To issue is To attach (MUT-1296, MUT-1652 D9)', () => {
    expect(keys({ invoices: { toReview: 9 }, issuing: true, issuesElsewhere: true })).toEqual(['invoicesCount', 'owed', 'received', 'toAttach', 'documents']);
  });
});

describe('incomeChipTarget', () => {
  it('opens Owed on the bare page and the others on ?view=; Invoices is its own page', () => {
    expect(incomeChipTarget(P, 'owed')).toEqual({ to: `/p/${P}/owed`, search: {} });
    expect(incomeChipTarget(P, 'received')).toEqual({ to: `/p/${P}/owed`, search: { view: 'received' } });
    expect(incomeChipTarget(P, 'invoices')).toEqual({ to: `/p/${P}/owed/invoices`, search: {} });
  });
});

describe('incomeViewAvailable', () => {
  it('sends To issue to Documents where the profile does not issue here', () => {
    expect(incomeViewAvailable('to-issue', { issuing: false, issuesElsewhere: false })).toBe('documents');
    expect(incomeViewAvailable('to-issue', { issuing: true, issuesElsewhere: true })).toBe('to-issue');
    expect(incomeViewAvailable('to-issue', { issuing: true, issuesElsewhere: false })).toBe('to-issue');
    expect(incomeViewAvailable('received', { issuing: false, issuesElsewhere: false })).toBe('received');
  });
});

describe('parseIncomePage', () => {
  it('keeps no key for Owed, the view for the others, and each view its own filters', () => {
    expect(parseIncomePage({})).toEqual({});
    expect(parseIncomePage({ view: 'nonsense', status: 'SETTLED' })).toEqual({ status: 'SETTLED' });
    expect(parseIncomePage({ view: 'received', status: 'POSTED', currency: 'USD' })).toEqual({ view: 'received', status: 'POSTED' });
    expect(parseIncomePage({ view: 'to-issue', status: 'POSTED', newIncome: 'owed' })).toEqual({ view: 'to-issue', newIncome: 'owed' });
  });
});

describe('next steps', () => {
  const owed = { canIssue: true, issuable: true, notForInvoice: false, settleable: true };
  it('an Owed with no document and issuing open is for Issue; with a document it waits for its payment', () => {
    expect(nextStepForOwed(owed)).toBe('issue');
    expect(nextStepForOwed({ ...owed, issuable: false })).toBe('record-payment');
    expect(nextStepForOwed({ ...owed, canIssue: false })).toBe('record-payment');
    expect(nextStepForOwed({ ...owed, notForInvoice: true })).toBe('record-payment');
  });
  it('a settled Owed has no next step', () => {
    expect(nextStepForOwed({ ...owed, issuable: false, settleable: false })).toBeNull();
  });
  it('a Received with a receipt due is for Issue receipt, only where the person can issue', () => {
    expect(nextStepForReceived({ canIssue: true, receiptDue: true })).toBe('issue-receipt');
    expect(nextStepForReceived({ canIssue: false, receiptDue: true })).toBeNull();
    expect(nextStepForReceived({ canIssue: true, receiptDue: false })).toBeNull();
  });
});
