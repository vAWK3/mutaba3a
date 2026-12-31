import { describe, expect, it } from 'vitest';
import { ORG_A } from '../../../__tests__/harness';
import { DESK_WAITING_FILTER_KEYS, WAITING_FILTER_KEYS, parseDeskWaiting, parseWaitingPage } from '../../../data/filters';
import type { Waiting, WaitingGroup, WaitingItem, WaitingSource } from '../../../data/waitingQueries';
import ar from '../../../i18n/ar.json';
import en from '../../../i18n/en.json';
import he from '../../../i18n/he.json';
import { waitingDoor } from '../useWaitingDoor';
import { chipsOf, deskDoorOf, doorOf, offerOf, openedOf } from '../waitingRules';
import { SOURCE_TITLE } from '../waitingWords';
import { group, item, waiting } from './waitingFixture';

const read = (dictionary: unknown, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], dictionary);

describe('the words', () => {
  const ACTIONS: Record<WaitingItem['action'], true> = { CHECK: true, FIX: true, APPROVE: true, OPEN: true, INVOICE: true, ATTACH: true, PAY: true, DEPOSIT: true, ANSWER: true, ASK: true, DECIDE: true, RESEND: true };
  it.each([['ar', ar], ['en', en], ['he', he]] as const)('names every source, filter and action in %s', (_l, dictionary) => {
    const keys = [
      ...Object.values(SOURCE_TITLE),
      ...['all', ...WAITING_FILTER_KEYS, ...DESK_WAITING_FILTER_KEYS].map((k) => `hosted.waiting.filter.${k}`),
      ...Object.keys(ACTIONS).map((k) => `hosted.waiting.action.${k}`),
      ...['nothing', 'allDone', 'done', 'next', 'offline', 'missing', 'edit', 'deleted', 'undo'].map((k) => `hosted.waiting.${k}`),
      ...['hosted.home.showAll', 'hosted.emailIn.loadFailed', 'hosted.papers.retry', 'hosted.deliveryNote.numberMeta', 'hosted.issue.line.due', 'hosted.documentsDue.noClient', 'hosted.review.unnamed', 'hosted.notifications.inquiry', 'hosted.invites.request.title', 'hosted.close.home', 'hosted.vat.title', 'hosted.documentsDue.issuedOne'],
    ];
    for (const key of keys) expect(read(dictionary, key), key).toEqual(expect.any(String));
  });
});

describe('the address', () => {
  it('keeps a filter and an open item, and drops what it does not know', () => {
    expect(parseWaitingPage({ filter: 'pay', item: 'bill:x1', view: 'income' })).toEqual({ filter: 'pay', item: 'bill:x1' });
    expect(parseWaitingPage({ filter: 'check', view: 'income', item: `receipt:${ORG_A}` })).toEqual({ filter: 'check', view: 'income', item: `receipt:${ORG_A}` });
    expect(parseWaitingPage({ filter: 'vat', item: '<script>' })).toEqual({});
    expect(parseDeskWaiting({ filter: 'vat' })).toEqual({ filter: 'vat' });
    expect(parseWaitingPage({ section: 'to_issue' })).toEqual({ section: 'to_issue' });
    expect(parseWaitingPage({ section: 'review', view: 'income' })).toEqual({ section: 'review', view: 'income' });
    expect(parseWaitingPage({ section: 'To issue<' })).toEqual({});
    expect(parseDeskWaiting({ section: 'vat_missing' })).toEqual({ section: 'vat_missing' });
  });
});

describe('the filters', () => {
  const data = waiting([group('bill', 'PAY', [item('bill', '1')], 7), group('cheque_in', 'PAY', [item('cheque_in', '2')])]);
  it('counts each filter’s groups together and leaves an empty one out', () => {
    expect(chipsOf(data, WAITING_FILTER_KEYS, undefined)).toEqual([{ key: 'all' }, { key: 'pay', count: 8 }]);
  });
  it('keeps the open filter when it empties, and News without a count', () => {
    expect(chipsOf(data, WAITING_FILTER_KEYS, 'check', true)).toEqual([{ key: 'all' }, { key: 'check', count: 0 }, { key: 'pay', count: 8 }, { key: 'news' }]);
  });
  it('shows one that failed without a number, and no number while loading', () => {
    expect(chipsOf({ ...data, failed: [{ source: 'conversation', filter: 'MESSAGES' }] }, WAITING_FILTER_KEYS, undefined)).toContainEqual({ key: 'messages' });
    expect(chipsOf(undefined, WAITING_FILTER_KEYS, 'pay')).toEqual([{ key: 'all' }, { key: 'pay' }]);
  });
});

describe('where a row opens', () => {
  const at = (source: WaitingSource, over: Partial<WaitingItem> = {}) => doorOf(source, item(source, 'x', over), ORG_A);
  it('opens the thing itself, over the list or on its page', () => {
    expect(at('bill')).toEqual({ at: 'here' });
    expect(at('conversation')).toEqual({ at: 'overlay', search: { thread: 'x' } });
    expect(at('inquiry')).toEqual({ at: 'overlay', search: { inquiry: 'x' } });
    expect(at('accountant_request')).toEqual({ at: 'overlay', search: { request: 'x' } });
    // MUT-2553: a takeover offer is answered in the profile's Owners section
    expect(at('handover')).toEqual({ at: 'page', to: `/p/${ORG_A}/firm` });
    expect(at('quote_changes_asked')).toEqual({ at: 'page', to: `/p/${ORG_A}/documents/issued/x` });
    expect(at('quote_accepted')).toEqual({ at: 'page', to: `/p/${ORG_A}/documents/issued/x` });
    expect(at('needs_receipt', { opens: { kind: 'EXPENSE', id: 'x' } })).toEqual({ at: 'here' });
    expect(at('needs_receipt', { opens: { kind: 'INCOME', id: 'x' } })).toEqual({ at: 'page', to: `/p/${ORG_A}/expenses/needs-receipt` });
  });
  it('opens the client’s own book, period or conversation on the desk', () => {
    const client = { profileId: ORG_A, name: 'Cedar' };
    expect(deskDoorOf('conversation', item('conversation', 't', { client }))).toEqual({ at: 'overlay', search: { talk: ORG_A } });
    expect(deskDoorOf('inquiry', item('inquiry', 't', { client }))).toEqual({ at: 'page', to: `/client-books/${ORG_A}`, search: { inquiry: 't' } });
    expect(deskDoorOf('vat_ready', item('vat_ready', '2026-11', { client }))).toEqual({ at: 'page', to: `/client-books/${ORG_A}` });
    expect(deskDoorOf('payroll_hours', item('payroll_hours', '2026-11', { client }))).toEqual({ at: 'page', to: `/client-books/${ORG_A}`, search: { view: 'payroll', month: '2026-11' } });
    expect(deskDoorOf('document_request', item('document_request', 'r', { client }))).toEqual({ at: 'page', to: `/client-books/${ORG_A}`, search: { view: 'documents', docRequest: 'r' } });
    expect(deskDoorOf('client_invite', item('client_invite', 'u'))).toEqual({ at: 'page', to: '/client-books', search: { customer: 'u' } });
  });
});

describe('Home’s doors', () => {
  it('leads each list to its filter and leaves every other address alone', () => {
    const p = `/p/${ORG_A}`;
    expect(waitingDoor({ to: `${p}/expenses/bills` })).toEqual({ to: `${p}/waiting`, search: { filter: 'pay', section: 'bill' } });
    expect(waitingDoor({ to: `${p}/documents/to-issue` })).toEqual({ to: `${p}/waiting`, search: { filter: 'documents', section: 'to_issue' } });
    expect(waitingDoor({ to: `${p}/review`, search: { view: 'income' } })).toEqual({ to: `${p}/waiting`, search: { filter: 'check', section: 'review', view: 'income' } });
    expect(waitingDoor({ to: `${p}/firm/close` })).toEqual({ to: `${p}/firm/close`, search: undefined });
    expect(waitingDoor({ to: p })).toEqual({ to: p, search: undefined });
  });
});

describe('the next one', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => item('bill', id));
  const bills = (items: WaitingItem[], count?: number): WaitingGroup => group('bill', 'PAY', items, count);
  const opened = openedOf(ORG_A, bills([a, b, c]), b.id, 100);
  const offer = (data: Waiting, readAt = 200) => offerOf(opened, ORG_A, data, readAt);

  it('offers the row after the finished one, then the ones before it', () => {
    expect(offer(waiting([bills([a, c])]))?.next?.id).toBe('bill:c');
    expect(offer(waiting([bills([a])]))?.next?.id).toBe('bill:a');
  });
  it('says so when that was the last', () => expect(offer(waiting([]))).toEqual({ source: 'bill', next: null }));
  it('offers nothing while the item still waits, before a new reading, elsewhere, or when the reading failed', () => {
    expect(offer(waiting([bills([a, b, c])]))).toBeNull();
    expect(offer(waiting([bills([a, c])]), 100)).toBeNull();
    expect(offerOf(opened, 'desk', waiting([]), 200)).toBeNull();
    expect(offer({ ...waiting([]), failed: [{ source: 'bill', filter: 'PAY' }] })).toBeNull();
  });
  it('does not take a row that slipped past the first fifty for a finished one', () => {
    const many = openedOf(ORG_A, bills([a, b], 60), b.id, 100);
    expect(offerOf(many, ORG_A, waiting([bills([a, c], 61)]), 200)).toBeNull();
    expect(offerOf(many, ORG_A, waiting([bills([a, c], 59)]), 200)?.next?.id).toBe('bill:a');
  });
});
