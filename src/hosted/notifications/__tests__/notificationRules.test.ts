import ar from '../../i18n/ar.json';
import en from '../../i18n/en.json';
import he from '../../i18n/he.json';
import { describe, expect, it } from 'vitest';
import { destinationOf, isNews, isReminderKind, moneyTitleKey, type NotificationItem } from '../notificationRules';

const P = '11111111-1111-4111-8111-111111111111';
const item = (over: Partial<NotificationItem>): NotificationItem => ({
  id: 'x:1', kind: 'reminder', reminderKind: null, profileId: P, profileName: 'Nour Studio', subject: null, at: '2026-12-16T08:00:00.000Z', read: false, target: { type: 'accountant' }, ...over,
});

describe('where a notification row leads', () => {
  it('a request opens its drawer over the current page', () => {
    expect(destinationOf(item({ kind: 'request', profileId: null, target: { type: 'request', requestId: 'r1' } }))).toEqual({ kind: 'request', requestId: 'r1' });
  });
  it('a thread opens the conversations of its own profile', () => {
    expect(destinationOf(item({ kind: 'message', target: { type: 'thread', threadId: 't1', profileId: P } }))).toEqual({ kind: 'page', to: `/p/${P}`, search: { talks: P } });
  });
  it('"Receipts read" opens that receipt; several, or a deleted one, the list of them (MUT-2606)', () => {
    const read = (target: Partial<NotificationItem['target']>) => item({ reminderKind: 'receipts_ready', target: { type: 'receipts', profileId: P, ...target } });
    for (const waiting of [false, true]) expect(destinationOf(read({ receiptId: 'r1' }), waiting)).toEqual({ kind: 'page', to: `/p/${P}/expenses/receipts/r1` });
    for (const several of [read({}), read({ deleted: true })]) {
      expect(destinationOf(several)).toEqual({ kind: 'page', to: `/p/${P}/expenses/receipts` });
      expect(destinationOf(several, true)).toEqual({ kind: 'page', to: `/p/${P}/waiting`, search: { filter: 'check' } });
    }
  });
  // MUT-2606: every kind the server sends, with a profile, leads somewhere. The record makes a new kind fail to compile until it is listed.
  it('every reminder kind with its profile has somewhere to go (MUT-2606)', () => {
    const types: Record<NonNullable<NotificationItem['reminderKind']>, NotificationItem['target']['type']> = {
      receipts_ready: 'receipts', receipts_asked: 'period', period_ready: 'period', accountant_accepted: 'accountant', quote_accepted: 'document', quote_changes_asked: 'quote', business_paper_expiring: 'business_papers',
      budget_ready: 'budget', approvals_waiting: 'expense_queue', expense_decided: 'expense', member_joined: 'people', period_taken: 'period', invoices_arrived: 'receipts',
    };
    for (const [reminderKind, type] of Object.entries(types)) {
      for (const waiting of [false, true]) expect(destinationOf(item({ reminderKind: reminderKind as never, target: { type, profileId: P } }), waiting), reminderKind).not.toBeNull();
    }
  });
  it('a period sent by a client opens the client’s book; an accountant’s ask opens the profile', () => {
    expect(destinationOf(item({ reminderKind: 'period_ready', target: { type: 'period', profileId: P, periodKey: '2026-10' } }))).toEqual({ kind: 'page', to: `/client-books/${P}` });
    expect(destinationOf(item({ reminderKind: 'receipts_asked', target: { type: 'period', profileId: P } }))).toEqual({ kind: 'page', to: `/p/${P}` });
  });
  it('an item with no profile and no page leads nowhere', () => {
    expect(destinationOf(item({ profileId: null, target: { type: 'accountant' } }))).toBeNull();
    expect(destinationOf(item({ kind: 'request', target: { type: 'request' } }))).toBeNull();
  });
  it('a quote accepted on its link opens that quote (MUT-2214)', () => {
    expect(destinationOf(item({ reminderKind: 'quote_accepted', target: { type: 'document', profileId: P, documentId: 'd1' } }))).toEqual({ kind: 'page', to: `/p/${P}/documents/issued/d1` });
  });
  it('knows the pushed reminders only', () => {
    expect(isReminderKind('quote_accepted')).toBe(true);
    expect(isReminderKind('quote_changes_asked')).toBe(true);
    expect(isReminderKind('period_ready')).toBe(true);
    expect(isReminderKind('later_kind')).toBe(false);
    expect(isReminderKind(null)).toBe(false);
  });
});

describe('approval notices (MUT-2525)', () => {
  it('what waits opens the queue; a decision opens that expense, or the list when several', () => {
    expect(destinationOf(item({ reminderKind: 'approvals_waiting', count: 3, target: { type: 'expense_queue', profileId: P } }))).toEqual({ kind: 'page', to: `/p/${P}/expenses/approve` });
    expect(destinationOf(item({ reminderKind: 'expense_decided', decision: 'REJECTED', target: { type: 'expense', profileId: P, expenseId: 'e1' } }))).toEqual({ kind: 'page', to: `/p/${P}/expenses`, search: { expense: 'e1' } });
    expect(destinationOf(item({ reminderKind: 'expense_decided', decision: 'APPROVED', count: 5, target: { type: 'expense', profileId: P } }))).toEqual({ kind: 'page', to: `/p/${P}/expenses` });
    expect(isReminderKind('approvals_waiting')).toBe(true);
    expect(isReminderKind('expense_decided')).toBe(true);
  });
  it('an approval is news; a sent-back expense is something to do', () => {
    const decided = (decision: 'APPROVED' | 'REJECTED') => item({ reminderKind: 'expense_decided', decision, target: { type: 'expense', profileId: P } });
    expect(isNews(decided('APPROVED'), P)).toBe(true);
    expect(isNews(decided('REJECTED'), P)).toBe(false);
  });
});

describe('the accountant took a period (MUT-2519)', () => {
  it('is news, and opens the business, Waiting for you on or off', () => {
    const taken = item({ reminderKind: 'period_taken', subject: '2026-B5', target: { type: 'period', profileId: P, periodKey: '2026-B5' } });
    expect(isReminderKind('period_taken')).toBe(true);
    expect(isNews(taken, P)).toBe(true);
    for (const waiting of [false, true]) expect(destinationOf(taken, waiting)).toEqual({ kind: 'page', to: `/p/${P}` });
  });
});

describe('a client’s month of hours arrived (MUT-2575)', () => {
  it('has a sentence, is no news of a business, and opens the client', () => {
    const arrived = item({ reminderKind: 'payroll_hours_filed', subject: '2026-11', target: { type: 'payroll', profileId: P, month: '2026-11' } });
    expect(isReminderKind('payroll_hours_filed')).toBe(true);
    expect(isNews(arrived, P)).toBe(false);
    for (const waiting of [false, true]) expect(destinationOf(arrived, waiting)).toEqual({ kind: 'page', to: `/client-books/${P}`, search: { view: 'payroll', month: '2026-11' } });
  });
});

describe('a client answered the accountant’s request (MUT-2696)', () => {
  it('has a sentence, is no news of a business, and opens the request on the client’s page', () => {
    const answered = item({ reminderKind: 'document_request_answered', answer: 'ARRIVED', target: { type: 'client_document_request', profileId: P, requestId: 'r' } });
    expect(isReminderKind('document_request_answered')).toBe(true);
    expect(isNews(answered, P)).toBe(false);
    for (const waiting of [false, true]) expect(destinationOf(answered, waiting)).toEqual({ kind: 'page', to: `/client-books/${P}`, search: { view: 'documents', docRequest: 'r' } });
  });
});

describe('someone joined (MUT-2528)', () => {
  it('is news, and opens the business’s settings', () => {
    const joined = item({ reminderKind: 'member_joined', target: { type: 'people', profileId: P } });
    expect(isReminderKind('member_joined')).toBe(true);
    expect(isNews(joined, P)).toBe(true);
    expect(destinationOf(joined)).toEqual({ kind: 'page', to: `/p/${P}/profiles/${P}` });
  });
});

describe('with Waiting for you (MUT-2542)', () => {
  const to = (over: Partial<NotificationItem>) => destinationOf(item(over), true);
  it('opens the item itself: the conversation, the question, the receipts, the period', () => {
    expect(to({ kind: 'message', target: { type: 'thread', threadId: 't1', profileId: P } })).toEqual({ kind: 'page', to: `/p/${P}`, search: { thread: 't1' } });
    expect(to({ kind: 'inquiry', target: { type: 'thread', threadId: 't2', profileId: P } })).toEqual({ kind: 'page', to: `/p/${P}`, search: { inquiry: 't2' } });
    expect(to({ reminderKind: 'receipts_ready', target: { type: 'receipts', profileId: P } })).toEqual({ kind: 'page', to: `/p/${P}/waiting`, search: { filter: 'check' } });
    expect(to({ reminderKind: 'receipts_asked', target: { type: 'period', profileId: P } })).toEqual({ kind: 'page', to: `/p/${P}/waiting`, search: { filter: 'documents' } });
    expect(to({ reminderKind: 'period_ready', target: { type: 'period', profileId: P, periodKey: '2026-10' } })).toEqual({ kind: 'page', to: '/client-books', search: { vat: P } });
  });
  it('leaves the rows that already open their item as they were', () => {
    const quote = { reminderKind: 'quote_accepted', target: { type: 'document', profileId: P, documentId: 'd1' } } as const;
    expect(to(quote)).toEqual(destinationOf(item(quote)));
    expect(to({ reminderKind: 'quote_changes_asked', target: { type: 'quote', profileId: P, documentId: 'd1' } })).toEqual({ kind: 'page', to: `/p/${P}/documents/issued/d1` });
  });
  it('News holds only what needs no answer, on its own profile', () => {
    expect(isNews(item({ reminderKind: 'accountant_accepted' }), P)).toBe(true);
    expect(isNews(item({ reminderKind: 'accountant_accepted' }), 'other')).toBe(false);
    expect(isNews(item({ reminderKind: 'receipts_ready' }), P)).toBe(false);
    expect(isNews(item({ kind: 'message' }), P)).toBe(false);
  });
});

describe('invoice copies arrived (MUT-2523)', () => {
  it('waits to be checked: not news, and opens Waiting for you’s Check, or To review without it', () => {
    const arrived = item({ reminderKind: 'invoices_arrived', count: 3, target: { type: 'receipts', profileId: P } });
    expect(isReminderKind('invoices_arrived')).toBe(true);
    expect(isNews(arrived, P)).toBe(false);
    expect(destinationOf(arrived, true)).toEqual({ kind: 'page', to: `/p/${P}/waiting`, search: { filter: 'check' } });
    expect(destinationOf(arrived, false)).toEqual({ kind: 'page', to: `/p/${P}/expenses` });
  });
});

describe('titles that name the money (MUT-2619)', () => {
  const money = (headline: string, amountMinor: string | null = '500', party: string | null = 'Aroma') => ({ headline, amountMinor, currency: amountMinor ? 'ILS' : null, party }) as NonNullable<NotificationItem['money']>;
  const HEADLINES = ['SPENT', 'BILL', 'CREDIT', 'TO_CHECK', 'AWAITING_APPROVAL', 'APPROVED', 'RETURNED', 'RECEIVED'];

  it('has a sentence in ar, en and he for every headline, with and without a name', () => {
    for (const headline of HEADLINES) {
      for (const [amount, party] of [['500', 'Aroma'], ['500', null]] as const) {
        const key = moneyTitleKey(money(headline, amount, party))!;
        for (const strings of [ar, en, he]) expect(key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], strings), key).toContain('{amount}');
      }
    }
  });

  it('states no amount without one: only a reading still to check keeps a sentence', () => {
    expect(moneyTitleKey(money('TO_CHECK', null))).toBe('hosted.notifications.money.toCheck.party');
    expect(moneyTitleKey(money('TO_CHECK', null, null))).toBe('hosted.notifications.money.toCheck.bare');
    for (const headline of HEADLINES.filter((h) => h !== 'TO_CHECK')) expect(moneyTitleKey(money(headline, null))).toBeNull();
  });

  it('money received is news, and opens that payment', () => {
    const received = item({ reminderKind: 'money_received', target: { type: 'payment', profileId: P, paymentId: 'p1' } });
    expect(isNews(received, P)).toBe(true);
    expect(destinationOf(received, true)).toEqual({ kind: 'page', to: `/p/${P}/owed`, search: { view: 'received', payment: 'p1' } });
  });
});
