import { describe, expect, it } from 'vitest';
import { getStartedSteps, type GetStartedFacts, type IssuingProfileFacts } from '../steps.js';

/**
 * MUT-675 (plan D2): which Get started steps apply to a person and which are done. Pure: the facts are read elsewhere,
 * so every rule is stated here against plain values. Completion follows the facts and un-completes when a fact reverses.
 */

const none: GetStartedFacts = {
  categoriesReviewed: null,
  accountantWithGrant: false,
  agentAccess: false,
  accountantAccess: false,
  ownsProfile: true,
  issuingProfiles: [],
  taxAuthorityConfigured: true,
  scanned: false,
  accountantInvited: false,
  claudeConnected: false,
  business: false,
  hasClient: false,
  hasExpense: false,
};
const profile = (over: Partial<IssuingProfileFacts> = {}): IssuingProfileFacts => ({ canIssue: false, taxPlanAllowed: true, taxConnected: false, ...over });
const facts = (over: Partial<GetStartedFacts> = {}): GetStartedFacts => ({ ...none, ...over });
const ids = (f: GetStartedFacts) => getStartedSteps(f).map((s) => s.id);
const doneOf = (f: GetStartedFacts) => Object.fromEntries(getStartedSteps(f).map((s) => [s.id, s.done]));

describe('getStartedSteps (MUT-675)', () => {
  it('a plain account has only the scan step, not done', () => {
    expect(getStartedSteps(none)).toEqual([{ id: 'scan', done: false }]);
  });

  it('shows each step only when its feature is on for the account', () => {
    expect(ids(facts({ agentAccess: true }))).toEqual(['scan', 'claude']);
    expect(ids(facts({ accountantAccess: true }))).toEqual(['scan', 'accountant']);
    expect(ids(facts({ issuingProfiles: [profile()] }))).toEqual(['invoicing', 'tax_authority', 'scan']);
    expect(ids(facts({ agentAccess: false, accountantAccess: false, issuingProfiles: [] }))).toEqual(['scan']);
  });

  it('keeps one fixed order: invoicing, Tax Authority, scan, accountant, Claude', () => {
    expect(ids(facts({ agentAccess: true, accountantAccess: true, issuingProfiles: [profile()] }))).toEqual(['invoicing', 'tax_authority', 'scan', 'accountant', 'claude']);
  });

  it('the accountant step needs a profile the person owns', () => {
    expect(ids(facts({ accountantAccess: true, ownsProfile: false }))).toEqual(['scan']);
  });

  it('invoicing is done when any issuing profile can issue, and not before', () => {
    expect(doneOf(facts({ issuingProfiles: [profile({ canIssue: false })] })).invoicing).toBe(false);
    expect(doneOf(facts({ issuingProfiles: [profile({ canIssue: false }), profile({ canIssue: true })] })).invoicing).toBe(true);
  });

  it('the Tax Authority step follows the connection, and un-completes when it ends', () => {
    expect(doneOf(facts({ issuingProfiles: [profile({ taxConnected: true })] })).tax_authority).toBe(true);
    expect(doneOf(facts({ issuingProfiles: [profile({ taxConnected: false })] })).tax_authority).toBe(false);
  });

  it('has no Tax Authority step on a plan without the connection, nor where the server has none configured', () => {
    expect(ids(facts({ issuingProfiles: [profile({ taxPlanAllowed: false })] }))).toEqual(['invoicing', 'scan']);
    expect(ids(facts({ issuingProfiles: [profile()], taxAuthorityConfigured: false }))).toEqual(['invoicing', 'scan']);
  });

  it('the Tax Authority step shows when any issuing profile is on a plan with it', () => {
    expect(ids(facts({ issuingProfiles: [profile({ taxPlanAllowed: false }), profile({ taxPlanAllowed: true })] }))).toContain('tax_authority');
  });

  it('scan, accountant and Claude are done by their own facts', () => {
    const all = doneOf(facts({ agentAccess: true, accountantAccess: true, scanned: true, accountantInvited: true, claudeConnected: true }));
    expect(all).toEqual({ scan: true, accountant: true, claude: true });
    const reversed = doneOf(facts({ agentAccess: true, accountantAccess: true, scanned: true, accountantInvited: false, claudeConnected: false }));
    expect(reversed).toEqual({ scan: true, accountant: false, claude: false });
  });

  it('an accountant with a grant gets no steps, whatever else they hold', () => {
    expect(getStartedSteps(facts({ accountantWithGrant: true, agentAccess: true, accountantAccess: true, issuingProfiles: [profile({ canIssue: true })], scanned: true }))).toEqual([]);
  });

  it('MUT-788: a business starts with its first client and first expense, ahead of every other step', () => {
    expect(ids(facts({ business: true }))).toEqual(['client', 'expense', 'scan']);
    expect(ids(facts({ business: true, agentAccess: true, issuingProfiles: [profile()] }))).toEqual(['client', 'expense', 'invoicing', 'tax_authority', 'scan', 'claude']);
  });

  it('MUT-788: the client and expense steps are done by their own facts, and only for a business', () => {
    expect(doneOf(facts({ business: true, hasClient: true }))).toMatchObject({ client: true, expense: false });
    expect(doneOf(facts({ business: true, hasClient: true, hasExpense: true }))).toMatchObject({ client: true, expense: true });
    expect(ids(facts({ business: false, hasClient: true, hasExpense: true }))).toEqual(['scan']);
  });

  it('MUT-788: an accountant with a grant gets no business steps either', () => {
    expect(getStartedSteps(facts({ accountantWithGrant: true, business: true }))).toEqual([]);
  });
});
