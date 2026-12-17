import { describe, expect, it } from 'vitest';
import { quickEntriesFor, quickEntryOpen, quickEntryTarget, type QuickEntryFacts } from '../quickEntries';

const P = '11111111-1111-4111-8111-111111111111';
const ALL: QuickEntryFacts = { submitter: false, business: true, recordsReceived: true, writesExpenses: true, issues: true, invoiceInbox: true, cheques: true, statements: true };

/** MUT-1935: the ✦ corner's Add tiles follow the phone's `quickEntriesFor`: hidden, never greyed. */
describe('quickEntriesFor', () => {
  it('gives an owner with everything on every tile, in the phone\'s order, Allocation number last', () => {
    expect(quickEntriesFor(ALL)).toEqual(['issue_document', 'invoice', 'cheque_in', 'cheque_out', 'expense', 'statement', 'allocation_check']);
  });

  it.each([
    ['a personal profile: no Issue document, Invoice, Cheque in or Allocation number', { business: false, issues: false, invoiceInbox: false }, ['cheque_out', 'expense', 'statement']],
    ['a firm submitter: Expense and Cheque out only', { submitter: true }, ['cheque_out', 'expense']],
    ['a firm submitter without cheques: Expense only', { submitter: true, cheques: false }, ['expense']],
    ['no Received on the profile: no Invoice, no Cheque in', { recordsReceived: false }, ['issue_document', 'cheque_out', 'expense', 'statement', 'allocation_check']],
    ['cheques off: no cheque tiles', { cheques: false }, ['issue_document', 'invoice', 'expense', 'statement', 'allocation_check']],
    ['invoicing not set up or the role does not issue', { issues: false }, ['invoice', 'cheque_in', 'cheque_out', 'expense', 'statement', 'allocation_check']],
    ['no invoice inbox', { invoiceInbox: false }, ['issue_document', 'cheque_in', 'cheque_out', 'expense', 'statement', 'allocation_check']],
    ['statements off', { statements: false }, ['issue_document', 'invoice', 'cheque_in', 'cheque_out', 'expense', 'allocation_check']],
    ['view only (no writes)', { recordsReceived: false, writesExpenses: false, issues: false, statements: false }, ['allocation_check']],
  ] as const)('%s', (_name, over, expected) => {
    expect(quickEntriesFor({ ...ALL, ...over })).toEqual(expected);
  });
});

describe('quickEntryTarget', () => {
  it('opens Issue document and Invoice over the page and the others on the page that owns their drawer', () => {
    expect(quickEntryTarget(P, 'issue_document')).toEqual({ overlay: 'issueDocument' });
    expect(quickEntryTarget(P, 'invoice')).toEqual({ overlay: 'addInvoices' });
    // MUT-1942: the cheque tiles ask the same drawers for the Cheque method
    expect(quickEntryTarget(P, 'cheque_in')).toEqual({ to: `/p/${P}/owed`, search: { view: 'received', newIncome: 'received', by: 'cheque' } });
    expect(quickEntryTarget(P, 'cheque_out')).toEqual({ to: `/p/${P}/expenses`, search: { newExpense: true, paidBy: 'cheque' } });
    expect(quickEntryTarget(P, 'expense')).toEqual({ to: `/p/${P}/expenses`, search: { newExpense: true } });
    expect(quickEntryTarget(P, 'statement')).toEqual({ to: `/p/${P}/expenses/statements`, search: {} });
  });

  it('opens the allocation check when connected, else the Tax Authority step (MUT-574)', () => {
    expect(quickEntryTarget(P, 'allocation_check', true)).toEqual({ to: `/p/${P}/expenses`, search: { allocationCheck: true } });
    expect(quickEntryTarget(P, 'allocation_check', false)).toEqual({ to: `/p/${P}/you/invoicing`, search: { step: 'taxAuthority' } });
  });
});

describe('quickEntryOpen', () => {
  it('reads each flow from the address', () => {
    expect(quickEntryOpen('issue_document', `/p/${P}/owed`, { issueDocument: true })).toBe(true);
    expect(quickEntryOpen('issue_document', `/p/${P}/owed`, {})).toBe(false);
    expect(quickEntryOpen('expense', `/p/${P}/expenses`, { newExpense: true })).toBe(true);
    expect(quickEntryOpen('expense', `/p/${P}/expenses`, {})).toBe(false);
    expect(quickEntryOpen('cheque_in', `/p/${P}/owed`, { view: 'received', newIncome: 'received' })).toBe(true);
    expect(quickEntryOpen('invoice', `/p/${P}/owed`, { addInvoices: true })).toBe(true);
    expect(quickEntryOpen('invoice', `/p/${P}/owed`, {})).toBe(false);
    expect(quickEntryOpen('invoice', `/p/${P}/owed/invoices`, {})).toBe(false);
    expect(quickEntryOpen('statement', `/p/${P}/expenses/statements/abc`, {})).toBe(true);
    expect(quickEntryOpen('statement', `/p/${P}/expenses`, {})).toBe(false);
  });

  it('keeps the allocation check open through Add as expense', () => {
    expect(quickEntryOpen('allocation_check', `/p/${P}/expenses`, { allocationCheck: true })).toBe(true);
    expect(quickEntryOpen('allocation_check', `/p/${P}/expenses`, { newExpense: true })).toBe(true);
    expect(quickEntryOpen('allocation_check', `/p/${P}/profiles/${P}/invoicing`, { step: 'taxAuthority' })).toBe(true);
    expect(quickEntryOpen('allocation_check', `/p/${P}/expenses`, {})).toBe(false);
  });
});
