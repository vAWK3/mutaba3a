import { describe, expect, it } from 'vitest';
import type { ConversationList } from '../../conversations/conversationsApi';
import { accountantOptions, helpDraftText, helpTargets, supportCategoryOf, type HelpDraftWords } from '../issueHelp';
import { approvedHoldFor, type AllocationHold } from '../allocationHolds';

/** MUT-1952 part 2: who Ask for help goes to, what the message says, and which held invoice is this draft's. */
const words: HelpDraftWords = {
  head: (v) => `I couldn't issue a ${v.docType} to ${v.customer} for ${v.amount}.`,
  headNoCustomer: (v) => `I couldn't issue a ${v.docType} for ${v.amount}.`,
  code: (v) => `Code: ${v.code}`,
  reference: (v) => `Reference: ${v.requestId}`,
  line: (v) => `- ${v.line} ${v.amount}`,
};
const input = { docType: 'tax invoice', customerName: 'Al-Nada Ltd', amount: '₪4,720.00', code: 'ALLOCATION_HELD', requestId: 'req_8f3a91c2', lines: [{ description: 'Brand identity', amount: '₪3,200.00' }, { description: 'Website page', amount: '₪1,520.00' }], withDraft: true };

describe('who Ask for help goes to', () => {
  it('the accountant when there is one, else support, else nobody', () => {
    expect(helpTargets('accountant', true, false, true)).toEqual(['accountant']);
    expect(helpTargets('accountant', false, false, true)).toEqual(['support']);
    expect(helpTargets('accountant', false, false, false)).toEqual([]);
    expect(helpTargets('accountant', true, false, false)).toEqual(['accountant']);
  });

  it('a system fault goes to both (support first), whatever the person switches', () => {
    expect(helpTargets('system', true, false, true)).toEqual(['support', 'accountant']);
    expect(helpTargets('system', true, true, true)).toEqual(['support', 'accountant']);
    expect(helpTargets('system', false, false, true)).toEqual(['support']);
  });

  it('the person may ask support instead of the accountant, except on a system fault', () => {
    expect(helpTargets('accountant', true, true, true)).toEqual(['support']);
  });

  it('a signed-out or offline refusal asks nobody', () => {
    expect(helpTargets('none', true, false, true)).toEqual([]);
  });

  it('the Tax Authority codes go to the tax_authority category, the rest to money', () => {
    for (const code of ['ALLOCATION_HELD', 'ALLOCATION_REFUSED', 'TAX_AUTHORITY_UNAVAILABLE', 'TAX_AUTHORITY_NOT_CONNECTED', 'ALLOCATION_GRANT_NUMBER_MOVED', 'ACCOUNTANT_APPROVAL_REQUIRED']) expect(supportCategoryOf(code), code).toBe('tax_authority');
    for (const code of ['INTERNAL', 'LINES_REQUIRED', 'PERIOD_CLOSED']) expect(supportCategoryOf(code), code).toBe('money');
  });

  it('lists the open conversations and the startable accountants, never an ended one', () => {
    const list = {
      threads: [
        { id: 't1', state: 'open', accountantName: 'Sami' },
        { id: 't2', state: 'ended', accountantName: 'Old' },
      ],
      startable: [{ grantId: 'g1', accountantName: 'Hadi' }],
      nextCursor: null,
    } as unknown as ConversationList;
    expect(accountantOptions(list)).toEqual([
      { kind: 'thread', id: 't1', name: 'Sami' },
      { kind: 'start', grantId: 'g1', name: 'Hadi' },
    ]);
    expect(accountantOptions(undefined)).toEqual([]);
  });
});

describe('the message the person can edit', () => {
  it('has the draft summary, the code, the reference and one row per line', () => {
    expect(helpDraftText(input, words)).toBe(["I couldn't issue a tax invoice to Al-Nada Ltd for ₪4,720.00.", 'Code: ALLOCATION_HELD', 'Reference: req_8f3a91c2', '- Brand identity ₪3,200.00', '- Website page ₪1,520.00'].join('\n'));
  });

  it('without the draft, only the code and the reference stay', () => {
    expect(helpDraftText({ ...input, withDraft: false }, words)).toBe('Code: ALLOCATION_HELD\nReference: req_8f3a91c2');
  });

  it('has no client line when there is no client, no reference line when there is no request id, at most 10 rows', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ description: `Line ${i + 1}`, amount: '₪1.00' }));
    const text = helpDraftText({ ...input, customerName: null, requestId: null, lines: many }, words).split('\n');
    expect(text[0]).toBe("I couldn't issue a tax invoice for ₪4,720.00.");
    expect(text).not.toContain('Reference: req_8f3a91c2');
    expect(text.filter((row) => row.startsWith('- '))).toHaveLength(10);
  });

  it('carries no email, phone or note: only what the input holds', () => {
    expect(helpDraftText(input, words)).not.toMatch(/@|tel|\+972/i);
  });
});

describe('the approved hold that is this draft', () => {
  const hold = (over: Partial<AllocationHold> = {}): AllocationHold => ({
    heldKey: 'key-1111-1111',
    docType: 'TAX_INVOICE',
    documentDate: '2026-12-14',
    currency: 'ILS',
    grossMinor: '472000',
    customerName: 'Al-Nada Ltd',
    authorityMessage: null,
    status: 'CONTINUE_APPROVED',
    decidedVia: 'ACCOUNTANT',
    decidedAt: '2026-12-14T10:00:00Z',
    createdAt: '2026-12-14T09:00:00Z',
    ...over,
  });
  const draft = { docType: 'TAX_INVOICE', documentDate: '2026-12-14', currency: 'ILS', gross: '4720.00' };

  it('is the one with the key of this session’s held refusal', () => {
    expect(approvedHoldFor([hold()], { ...draft, gross: null }, 'key-1111-1111')?.heldKey).toBe('key-1111-1111');
  });

  it('after a reload is found by type, date, currency and total', () => {
    expect(approvedHoldFor([hold()], draft, null)?.heldKey).toBe('key-1111-1111');
    expect(approvedHoldFor([hold()], { ...draft, gross: '4721.00' }, null)).toBeNull();
    expect(approvedHoldFor([hold()], { ...draft, documentDate: '2026-12-13' }, null)).toBeNull();
    expect(approvedHoldFor([hold()], { ...draft, gross: null }, null)).toBeNull();
  });

  it('MUT-2004: a drawer from an entry finds the entry’s hold first, whatever its date or total (an approval given on a later day)', () => {
    const entry = { kind: 'owed' as const, id: '11111111-1111-4111-8111-111111111111' };
    const ofEntry = hold({ heldKey: 'key-2222-2222', documentDate: '2026-12-10', grossMinor: '100', entry: { ...entry, shareOf: null } });
    expect(approvedHoldFor([hold(), ofEntry], { ...draft, entry }, null)?.heldKey).toBe('key-2222-2222');
    // Another entry's hold is never this draft's, even with the same summary; a hold with no entry (made before) still matches by summary.
    const other = hold({ heldKey: 'key-3333-3333', entry: { kind: 'owed', id: '22222222-2222-4222-8222-222222222222', shareOf: null } });
    expect(approvedHoldFor([other], { ...draft, entry }, null)).toBeNull();
    expect(approvedHoldFor([other], draft, null)).toBeNull();
    expect(approvedHoldFor([other, hold()], { ...draft, entry }, null)?.heldKey).toBe('key-1111-1111');
  });

  it('is never one the accountant has not approved', () => {
    expect(approvedHoldFor([hold({ status: 'HELD', decidedVia: null })], draft, 'key-1111-1111')).toBeNull();
    expect(approvedHoldFor([hold({ status: 'CANCELLED' })], draft, null)).toBeNull();
    expect(approvedHoldFor(undefined, draft, null)).toBeNull();
  });
});
