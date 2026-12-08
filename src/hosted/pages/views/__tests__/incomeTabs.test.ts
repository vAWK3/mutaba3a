import { describe, expect, it } from 'vitest';
import { incomeTabsFor, type IncomeTabFacts } from '../incomeTabs';

const P = '11111111-1111-4111-8111-111111111111';
const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${params.count}` : key);
const base: IncomeTabFacts = { profileId: P, invoices: null, issuing: false, issuesElsewhere: false };
const labels = (facts: Partial<IncomeTabFacts>) => incomeTabsFor({ ...base, ...facts }, t).map((tab) => tab.label.replace('hosted.invoices.tabs.', ''));

/** MUT-1430 (ADR-474): Income's tabs, Owed · Received · To issue · Documents, plus Invoices where the inbox is on. */
describe('incomeTabsFor', () => {
  it('is Owed · Received · Documents where nothing is set up', () => {
    expect(labels({})).toEqual(['owed', 'received', 'documents']);
  });

  it('adds To issue where issuing is on, and Documents opens the issued list', () => {
    expect(labels({ issuing: true })).toEqual(['owed', 'received', 'toIssue', 'documents']);
    expect(incomeTabsFor({ ...base, issuing: true }, t).at(-1)?.to).toBe(`/p/${P}/documents/issued`);
    expect(incomeTabsFor(base, t).at(-1)?.to).toBe(`/p/${P}/documents`);
  });

  it('puts Invoices after Owed, with its count when invoices wait', () => {
    expect(labels({ invoices: { toReview: 0 }, issuing: true })).toEqual(['owed', 'invoices', 'received', 'toIssue', 'documents']);
    expect(labels({ invoices: { toReview: 9 } })).toEqual(['owed', 'invoicesCount:9', 'received', 'documents']);
  });

  it('while the profile issues elsewhere: Invoices first, no To issue (MUT-1296)', () => {
    expect(labels({ invoices: { toReview: 9 }, issuing: true, issuesElsewhere: true })).toEqual(['invoicesCount:9', 'owed', 'received', 'documents']);
  });

  it('points Owed at /owed (exact) and Received at /payments', () => {
    const [owed, received] = incomeTabsFor(base, t);
    expect(owed).toMatchObject({ to: `/p/${P}/owed`, exact: true });
    expect(received.to).toBe(`/p/${P}/payments`);
  });
});
