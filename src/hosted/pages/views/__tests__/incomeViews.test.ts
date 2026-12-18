import { describe, expect, it } from 'vitest';
import { incomeChipTarget, incomeChipsFor, incomeStatesFor, incomeViewAvailable, nextStepForOwed, nextStepForReceived, type IncomeViewFacts } from '../incomeViews';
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

/** MUT-2073 (ADR-603, wireframe B): the one State filter on Income's Documents. */
describe('incomeStatesFor', () => {
  const states = (facts: Partial<IncomeViewFacts>) => incomeStatesFor({ ...base, ...facts }).map((s) => s.value);
  it('is All · To collect · Collected where nothing else is set up', () => {
    expect(states({})).toEqual(['all', 'to-collect', 'collected']);
  });
  it('adds To issue where issuing is on, and it reads To attach while the profile issues elsewhere', () => {
    expect(states({ issuing: true })).toEqual(['all', 'to-collect', 'collected', 'to-issue']);
    expect(incomeStatesFor({ ...base, issuing: true }).at(-1)!.key).toBe('toIssue');
    expect(incomeStatesFor({ ...base, issuing: true, issuesElsewhere: true }).at(-1)!.key).toBe('toAttach');
  });
  it('adds To review last where the invoice inbox or To review is on, with the count of invoices waiting', () => {
    expect(states({ issuing: true, review: true })).toEqual(['all', 'to-collect', 'collected', 'to-issue', 'to-review']);
    expect(incomeStatesFor({ ...base, invoices: { toReview: 3 } }).at(-1)).toEqual({ value: 'to-review', key: 'toReview', count: 3 });
    expect(incomeStatesFor({ ...base, invoices: { toReview: 0 } }).at(-1)).toEqual({ value: 'to-review', key: 'toReview' });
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
    // MUT-2073: a bare address is Income's opening view; an old Receivables link names Owed on purpose and keeps it.
    expect(parseIncomePage({ view: 'owed' })).toEqual({ view: 'owed' });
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

/** MUT-2030 (layout C): a business profile's Income is Documents (and Invoices), Owed and Received open Documents. */
describe('layout C', () => {
  it('has Documents and Invoices only, and keeps today\'s chips with the flag off or while issuing elsewhere', () => {
    expect(keys({ documents: true, issuing: true })).toEqual(['documents']);
    expect(keys({ documents: true, issuing: true, invoices: { toReview: 0 } })).toEqual(['documents', 'invoices']);
    expect(keys({ documents: false, issuing: true })).toEqual(['owed', 'received', 'toIssue', 'documents']);
  });

  it('reads Owed as To collect, Received as Collected and a bare Documents as All', async () => {
    const { incomeDocumentState, incomeViewForDocuments } = await import('../incomeViews');
    expect(incomeDocumentState('owed', undefined)).toBe('to-collect');
    expect(incomeDocumentState('received', undefined)).toBe('collected');
    expect(incomeDocumentState('documents', undefined)).toBe('all');
    expect(incomeDocumentState('documents', 'collected')).toBe('collected');
    expect(incomeViewForDocuments('owed', { documents: true })).toBe('documents');
    expect(incomeViewForDocuments('owed', { documents: false })).toBe('owed');
    expect(incomeViewForDocuments('to-issue', { documents: true })).toBe('to-issue');
  });

  it('keeps the segment in a Documents address and drops it elsewhere', () => {
    expect(parseIncomePage({ view: 'documents', state: 'to-collect' })).toEqual({ view: 'documents', state: 'to-collect' });
    expect(parseIncomePage({ view: 'documents', state: 'unpaid' })).toEqual({ view: 'documents', state: 'unpaid' });
    expect(parseIncomePage({ view: 'received', state: 'collected' })).toEqual({ view: 'received' });
  });
});
