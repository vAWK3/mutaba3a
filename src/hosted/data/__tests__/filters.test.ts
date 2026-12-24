import { describe, it, expect } from 'vitest';
import { legacyOwedSearch, omitShellOverlay, parseClientDetail, parseHome, parseReports, parseGroupDetail, parseGroupsPage, parseConversionsPage, parseDeskSearch, parseGlance, parseExpenseDrawer, parseIncomeDrawer, parsePaymentsPage, parseProfileDrawer, parseReceivablesPage, pickShellOverlay, splitIncomeDrawer, clearOverlay } from '../filters';

const R = 'b1111111-1111-4111-8111-111111111111';

describe('the cheque method keys (MUT-1942)', () => {
  it('`by=cheque` rides with the Add income drawer and is split off with it', () => {
    expect(parseIncomeDrawer({ newIncome: 'received', by: 'cheque' })).toEqual({ newIncome: 'received', by: 'cheque' });
    expect(parseIncomeDrawer({ newIncome: 'received', by: 'cash' })).toEqual({ newIncome: 'received' });
    expect(splitIncomeDrawer({ view: 'received' as const, newIncome: 'received' as const, by: 'cheque' as const })).toEqual({ filters: { view: 'received' }, drawer: { newIncome: 'received', by: 'cheque' } });
  });

  it('`paidBy=cheque` rides with the new-expense drawer only', () => {
    expect(parseExpenseDrawer({ newExpense: '1', paidBy: 'cheque' })).toEqual({ newExpense: true, paidBy: 'cheque' });
    expect(parseExpenseDrawer({ newExpense: true, paidBy: 'cheque' })).toEqual({ newExpense: true, paidBy: 'cheque' });
    expect(parseExpenseDrawer({ paidBy: 'cheque' })).toEqual({});
    expect(parseExpenseDrawer({ newExpense: '1', paidBy: 'cash' })).toEqual({ newExpense: true });
  });
});

describe('the Add invoices overlay (MUT-1941)', () => {
  it('`?addInvoices=1` is a shell overlay key: read by the shell, stripped before a page sees it', () => {
    expect(parseProfileDrawer({ addInvoices: '1' })).toEqual({ addInvoices: true });
    expect(omitShellOverlay({ addInvoices: '1', view: 'received' })).toEqual({ view: 'received' });
    expect(pickShellOverlay({ addInvoices: '1', view: 'received' })).toEqual({ addInvoices: '1' });
  });
});

describe('income drawer URL state (MUT-133)', () => {
  it('accepts only received or owed for newIncome', () => {
    expect(parseIncomeDrawer({ newIncome: 'owed' })).toEqual({ newIncome: 'owed' });
    expect(parseIncomeDrawer({ newIncome: 'received' })).toEqual({ newIncome: 'received' });
    expect(parseIncomeDrawer({ newIncome: 'expense' })).toEqual({});
  });

  it('accepts only a uuid for settle', () => {
    expect(parseIncomeDrawer({ settle: R })).toEqual({ settle: R });
    expect(parseIncomeDrawer({ settle: 'nope' })).toEqual({});
  });

  it('accepts only a known currency for ?settleClient= and splits it out with the drawers (MUT-1025)', () => {
    expect(parseIncomeDrawer({ settleClient: 'ILS' })).toEqual({ settleClient: 'ILS' });
    expect(parseIncomeDrawer({ settleClient: 'XYZ' })).toEqual({});
    expect(parseClientDetail({ currency: 'USD', settleClient: 'ILS' })).toEqual({ currency: 'USD', settleClient: 'ILS' });
    const { filters, drawer } = splitIncomeDrawer({ currency: 'USD' as const, settleClient: 'ILS' as const });
    expect(filters).toEqual({ currency: 'USD' });
    expect(drawer).toEqual({ settleClient: 'ILS' });
  });

  it('?applyPayment= is a payment id beside ?settleClient=, split out with the drawers (MUT-412)', () => {
    expect(parseIncomeDrawer({ settleClient: 'ILS', applyPayment: R })).toEqual({ settleClient: 'ILS', applyPayment: R });
    expect(parseIncomeDrawer({ applyPayment: 'nope' })).toEqual({});
    const { filters, drawer } = splitIncomeDrawer({ currency: 'USD' as const, settleClient: 'ILS' as const, applyPayment: R });
    expect(filters).toEqual({ currency: 'USD' });
    expect(drawer).toEqual({ settleClient: 'ILS', applyPayment: R });
  });

  it('parses drawer state beside each page\'s filters', () => {
    expect(parseReceivablesPage({ status: 'SETTLED', settle: R })).toEqual({ status: 'SETTLED', settle: R });
    expect(parsePaymentsPage({ status: 'POSTED', newIncome: 'received' })).toEqual({ status: 'POSTED', newIncome: 'received' });
    expect(parseClientDetail({ tab: 'receivables', settle: R })).toEqual({ tab: 'ledger', settle: R });
  });

  it('accepts only a uuid for the re-date drawers ?income= and ?payment= (MUT-224)', () => {
    expect(parseIncomeDrawer({ income: R })).toEqual({ income: R });
    expect(parseIncomeDrawer({ payment: R })).toEqual({ payment: R });
    expect(parseIncomeDrawer({ income: 'nope', payment: '1' })).toEqual({});
    expect(parseReceivablesPage({ status: 'ALL', income: R })).toEqual({ status: 'ALL', income: R });
    expect(parsePaymentsPage({ status: 'POSTED', payment: R })).toEqual({ status: 'POSTED', payment: R });
    expect(parseClientDetail({ tab: 'payments', payment: R })).toEqual({ tab: 'ledger', payment: R });
  });

  it('splits the re-date drawers out with the others (MUT-224)', () => {
    const { filters, drawer } = splitIncomeDrawer({ status: 'OPEN' as const, income: R, payment: R });
    expect(filters).toEqual({ status: 'OPEN' });
    expect(drawer).toEqual({ income: R, payment: R });
  });

  it('splits drawer state out so a list never receives it (eng review R1)', () => {
    const { filters, drawer } = splitIncomeDrawer({ status: 'OPEN' as const, customerId: 'x', newIncome: 'owed' as const, settle: R });
    expect(filters).toEqual({ status: 'OPEN', customerId: 'x' });
    expect(drawer).toEqual({ newIncome: 'owed', settle: R });
  });
});

describe('conversions page URL state (MUT-194)', () => {
  const ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

  it('keeps a uuid ?conversion=<id> to edit, and drops a malformed one', () => {
    expect(parseConversionsPage({ conversion: ID })).toEqual({ conversion: ID });
    expect(parseConversionsPage({ conversion: 'not-an-id' })).toEqual({});
  });

  it('keeps the create flag beside it', () => {
    expect(parseConversionsPage({ newConversion: '1' })).toEqual({ newConversion: true });
  });

  it('keeps a JOD currency filter (D7, TD-117)', () => {
    expect(parseConversionsPage({ currency: 'JOD' })).toEqual({ currency: 'JOD' });
    expect(parseConversionsPage({ currency: 'GBP' })).toEqual({});
  });

  it('drops a Gulf currency filter: MUT-388 removed them', () => {
    for (const currency of ['AED', 'SAR', 'QAR', 'BHD', 'OMR']) {
      expect(parseConversionsPage({ currency })).toEqual({});
    }
  });

});

describe('shell overlay keys (MUT-183 R1)', () => {
  it('drops the profile drawers\' keys and keeps every other key', () => {
    const search = { status: 'OPEN', customerId: 'x', settle: R, newProfile: 1, manageProfiles: '1', editProfile: R };
    expect(omitShellOverlay(search)).toEqual({ status: 'OPEN', customerId: 'x', settle: R });
  });

  it('returns the same keys when there is nothing to drop', () => {
    expect(omitShellOverlay({ tab: 'receivables' })).toEqual({ tab: 'receivables' });
  });

  it('pickShellOverlay keeps only the drawer keys, dropping page filters', () => {
    const search = { status: 'OPEN', customerId: 'x', newProfile: 1, manageProfiles: '1', editProfile: R };
    expect(pickShellOverlay(search)).toEqual({ newProfile: 1, manageProfiles: '1', editProfile: R });
  });

  it('pickShellOverlay returns nothing when no drawer is open', () => {
    expect(pickShellOverlay({ tab: 'receivables' })).toEqual({});
  });

  it('a page search rewrite carries an open drawer forward (router.tsx useReplaceSearch, review finding)', () => {
    // Regression: useReplaceSearch used to replace the whole URL search, so a
    // background setFilters() call (e.g. a stale-anchor refetch) silently
    // closed whatever profile drawer the shell had open. The fix merges the
    // shell's own keys back in — this is that merge, exercised directly.
    const prev = { status: 'OPEN', customerId: 'x', manageProfiles: '1' };
    const next = { status: 'PAID', customerId: 'x' };
    expect({ ...pickShellOverlay(prev), ...next }).toEqual({ status: 'PAID', customerId: 'x', manageProfiles: '1' });
  });

  it('carries the account menu\'s Change password drawer the same way (MUT-237)', () => {
    const search = { status: 'OPEN', changePassword: 'true' };
    expect(omitShellOverlay(search)).toEqual({ status: 'OPEN' });
    expect(pickShellOverlay(search)).toEqual({ changePassword: 'true' });
  });

  it('parses and carries the Billing drawer, its Subscribe step and Stripe’s return (MUT-362)', () => {
    expect(parseProfileDrawer({ billing: 'true', step: 'subscribe', checkout: 'success' })).toEqual({ billing: true, step: 'subscribe', checkout: 'success' });
    expect(parseProfileDrawer({ billing: 'true', step: 'pay', checkout: 'maybe' })).toEqual({ billing: true });
    expect(parseProfileDrawer({ billing: 'true', portal: 'returned' })).toEqual({ billing: true, portal: 'returned' });
    expect(parseProfileDrawer({ billing: 'true', portal: 'yes' })).toEqual({ billing: true });
    const search = { status: 'OPEN', billing: 'true', checkout: 'cancelled' };
    expect(omitShellOverlay(search)).toEqual({ status: 'OPEN' });
    expect(pickShellOverlay(search)).toEqual({ billing: 'true', checkout: 'cancelled' });
  });

  it('parses and carries the billing period a chosen plan opens Subscribe on (MUT-365)', () => {
    expect(parseProfileDrawer({ billing: 'true', step: 'subscribe', billingPlan: 'solo', billingInterval: 'year' })).toEqual({ billing: true, step: 'subscribe', billingPlan: 'solo', billingInterval: 'year' });
    expect(parseProfileDrawer({ billing: 'true', billingInterval: 'month' })).toEqual({ billing: true, billingInterval: 'month' });
    for (const bad of ['week', 'YEAR', '', 1, true]) expect(parseProfileDrawer({ billing: 'true', billingInterval: bad }), String(bad)).toEqual({ billing: true });
    const search = { status: 'OPEN', billing: 'true', billingInterval: 'year' };
    expect(omitShellOverlay(search)).toEqual({ status: 'OPEN' });
    expect(pickShellOverlay(search)).toEqual({ billing: 'true', billingInterval: 'year' });
  });

  it('parses ?guide=<id> as a lower-case slug and drops anything else (MUT-674)', () => {
    expect(parseProfileDrawer({ guide: 'tax-authority' })).toEqual({ guide: 'tax-authority' });
    expect(parseProfileDrawer({ guide: 'guide-2' })).toEqual({ guide: 'guide-2' });
    for (const bad of ['', 'Tax Authority', '../x', 'a'.repeat(41), 'tax_authority', 7, true, null, ['a']]) {
      expect(parseProfileDrawer({ guide: bad }), String(bad)).toEqual({});
    }
  });

  it('strips the guide key from a page and carries it across a filter change (MUT-674)', () => {
    const search = { status: 'OPEN', guide: 'tax-authority' };
    expect(omitShellOverlay(search)).toEqual({ status: 'OPEN' });
    expect(pickShellOverlay(search)).toEqual({ guide: 'tax-authority' });
    expect({ ...pickShellOverlay(search), status: 'PAID' }).toEqual({ guide: 'tax-authority', status: 'PAID' });
  });
});

describe('expense groups URL state (MUT-268)', () => {
  it('opens New group with ?newGroup=1', () => {
    expect(parseGroupsPage({ newGroup: '1' })).toEqual({ newGroup: true });
    // What TanStack's search parser actually hands over for ?newGroup=1
    expect(parseGroupsPage({ newGroup: 1 })).toEqual({ newGroup: true });
    expect(parseGroupsPage({ newGroup: 'yes' })).toEqual({});
  });

  it('keeps the detail page\'s currency, category (uuid or none) and drawers', () => {
    expect(parseGroupDetail({ currency: 'JOD', category: R, editGroup: '1', addToGroup: true })).toEqual({ currency: 'JOD', category: R, editGroup: true, addToGroup: true });
    expect(parseGroupDetail({ category: 'none' })).toEqual({ category: 'none' });
    expect(parseGroupDetail({ currency: 'GBP', category: 'rent' })).toEqual({});
  });
});

describe('Reports search (MUT-175): one filters object in the URL', () => {
  it('keeps a valid period, day and the All-profiles scope', () => {
    expect(parseReports({ period: 'year', at: '2026-03-04', scope: 'all' })).toEqual({ period: 'year', at: '2026-03-04', scope: 'all' });
  });

  it('drops bad values, and the default scope (one profile) never reaches the URL', () => {
    expect(parseReports({ period: 'quarter', at: '2026-3-4', scope: 'profile', skip: R })).toEqual({});
    expect(parseReports({ scope: 'everyone' })).toEqual({});
  });
});

describe('Glance search (MUT-448): period, day and the page the Reports icon was pressed on', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  it('keeps a valid period, day and a back path inside a profile', () => {
    expect(parseGlance({ period: 'week', at: '2026-10-22', back: `/p/${A}/payments` })).toEqual({ period: 'week', at: '2026-10-22', back: `/p/${A}/payments` });
  });

  it('drops a back that could leave the portal or carry a query, and any unknown key', () => {
    for (const back of ['//evil.example', 'https://evil.example', `/p/${A}/payments?x=1`, `/p/${A}/../you`, '/reports']) {
      expect(parseGlance({ back })).toEqual({});
    }
    expect(parseGlance({ scope: 'all', period: 'quarter' })).toEqual({});
  });
});

/** MUT-657: home's view lives only in the URL; a bare `?currency=` was the old overview's and now means Owed. */
describe('home search (MUT-657)', () => {
  it('keeps only the In & out view and the income drawer keys', () => {
    expect(parseHome({ view: 'in-out' })).toEqual({ view: 'in-out' });
    expect(parseHome({ view: 'todo' })).toEqual({});
    expect(parseHome({ view: 'in-out', newIncome: 'owed', currency: 'USD', bogus: 1 })).toEqual({ view: 'in-out', newIncome: 'owed' });
    expect(parseHome({})).toEqual({});
  });

  it('sends a bare currency to Owed with every shell key, and nothing else', () => {
    expect(legacyOwedSearch({ currency: 'USD', billing: 'true', checkout: 'success', view: 'in-out' })).toEqual({ currency: 'USD', billing: 'true', checkout: 'success' });
    expect(legacyOwedSearch({ currency: 'XYZ' })).toBeNull();
    expect(legacyOwedSearch({ billing: true })).toBeNull();
  });
});

describe('MUT-664: client tabs', () => {
  it('Ledger card | Documents | Details; links from before keep working', () => {
    expect(parseClientDetail({ tab: 'ledger' }).tab).toBe('ledger');
    expect(parseClientDetail({ tab: 'details', period: 'quarter' })).toEqual({ tab: 'details', period: 'quarter' });
    expect(parseClientDetail({ tab: 'summary' }).tab).toBe('details');
    expect(parseClientDetail({ tab: 'documents' }).tab).toBe('documents');
    expect(parseClientDetail({ tab: 'nope', period: 'decade' })).toEqual({});
  });
});

describe('MUT-9: the statement drawer key', () => {
  it('?statement=true opens it beside the period; anything else is dropped', () => {
    expect(parseClientDetail({ period: 'quarter', statement: 'true' })).toEqual({ period: 'quarter', statement: true });
    expect(parseClientDetail({ statement: true })).toEqual({ statement: true });
    expect(parseClientDetail({ statement: 'false' })).toEqual({});
    expect(parseClientDetail({ statement: 'yes' })).toEqual({});
  });
});

describe('MUT-1415: Received › To clear', () => {
  it('?toClear=1 (or true) shows the cheques still to clear; anything else is dropped', () => {
    expect(parsePaymentsPage({ toClear: '1' })).toEqual({ toClear: true });
    expect(parsePaymentsPage({ toClear: true })).toEqual({ toClear: true });
    expect(parsePaymentsPage({ toClear: 1 })).toEqual({ toClear: true });
    expect(parsePaymentsPage({ toClear: 'no' })).toEqual({});
  });
});

describe('MUT-2002: the invites and request keys', () => {
  it('keeps the Invites tab, the row a mail link names, and the send drawer on the desk', () => {
    const id = 'a1111111-1111-4111-8111-111111111111';
    expect(parseDeskSearch({ view: 'invites', invite: id, inviteClient: 'true' })).toEqual({ view: 'invites', invite: id, inviteClient: true });
  });

  it('names a row only on the Invites tab, and only by a real id', () => {
    expect(parseDeskSearch({ invite: 'a1111111-1111-4111-8111-111111111111' })).toEqual({});
    expect(parseDeskSearch({ view: 'invites', invite: 'not-an-id' })).toEqual({ view: 'invites' });
  });

  it('carries a request through the desk and as a shell key, so any page keeps it', () => {
    const id = 'f1111111-1111-4111-8111-111111111111';
    expect(parseDeskSearch({ request: id })).toEqual({ request: id });
    expect(parseProfileDrawer({ request: id })).toEqual({ request: id });
    expect(pickShellOverlay({ request: id, currency: 'ILS' })).toEqual({ request: id });
    expect(omitShellOverlay({ request: id, currency: 'ILS' })).toEqual({ currency: 'ILS' });
    expect(parseProfileDrawer({ request: 'x' })).toEqual({});
  });
});

/** MUT-2541: Help, two-step sign-in and Upgrade opened inside a + form leave it, and what was typed, where it was. */
describe('clearOverlay', () => {
  it('clears every shell drawer but the + form under it', () => {
    expect(clearOverlay({ create: 'issue_document', twoFactor: true, billing: true, step: 'subscribe', help: 'expenses', view: 'received' })).toEqual({ create: 'issue_document', view: 'received' });
  });
  it('is omitShellOverlay without one', () => {
    expect(clearOverlay({ billing: true, view: 'received' })).toEqual({ view: 'received' });
  });
  it('never hands the form to a page', () => {
    expect(omitShellOverlay({ create: 'expense', view: 'received' })).toEqual({ view: 'received' });
  });
});
