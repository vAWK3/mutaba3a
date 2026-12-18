import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID } from './reviewFixtures';
import { reviewItem } from './reviewFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-1491: To review on the portal (the list, the direction question, confirm in place and in bulk, filing an entry, the flag). */

const REVIEW = `/p/${ORG_A}/review`;

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, items: ReturnType<typeof reviewItem>[], routes: Record<string, Handler> = {}, features: string[] = ['review_inbox']) {
  const account = me();
  account.user.features = features;
  const counts = { total: items.length, unknownDirection: items.filter((i) => i.missing.includes('DIRECTION')).length, byDirection: { IN: items.filter((i) => i.direction === 'IN').length, OUT: items.filter((i) => i.direction === 'OUT').length } };
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review': () => ok({ items, nextCursor: null }),
    'GET /v1/review/counts': () => ok(counts),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

describe('To review', () => {
  it('lists every source as one row: where it came from, what was read, the one thing it lacks', async () => {
    portal(REVIEW, [
      reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'RECEIPT', source: 'SCAN', read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-11-05' } }),
      reviewItem({ id: `receipt:${REVIEW_ID[2]}`, kind: 'RECEIPT', source: 'EMAIL', read: { party: null, amountMinor: null, currency: null, date: '2026-11-04' }, missing: ['AMOUNT', 'PARTY'] }),
      reviewItem({ id: `statement:${REVIEW_ID[3]}`, kind: 'STATEMENT', source: 'STATEMENT', direction: 'UNKNOWN', read: { party: null, amountMinor: null, currency: 'ILS', date: null }, rows: 12, expiresOn: '2026-12-16', opens: { kind: 'STATEMENT', id: REVIEW_ID[3] } }),
    ]);
    expect(await screen.findByText('Receipt Shufersal')).toBeInTheDocument();
    expect(screen.getByText(/Scan · /)).toBeInTheDocument();
    expect(screen.getByText('No amount')).toBeInTheDocument();
    expect(screen.getByText(/From a statement/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Confirm' })).toHaveLength(1);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('review_opened', { place: 'list', count: 3, unknown_count: 0 }));
  });

  it('asks Income or expense? first, and an Expense answer routes the item in place', async () => {
    const unknown = reviewItem({ id: `invoice:${REVIEW_ID[1]}`, kind: 'INVOICE_COPY', source: 'POS', direction: 'UNKNOWN', missing: ['DIRECTION', 'AMOUNT'], opens: { kind: 'INVOICE_COPY', id: REVIEW_ID[1] } });
    const clean = reviewItem({ id: `receipt:${REVIEW_ID[2]}`, kind: 'RECEIPT' });
    const { api } = portal(REVIEW, [clean, unknown], {
      [`POST /v1/review/invoice%3A${REVIEW_ID[1]}/route`]: () => ok({ ...unknown, kind: 'RECEIPT', direction: 'OUT', id: `receipt:${REVIEW_ID[1]}` }),
    });
    const group = await screen.findByRole('region', { name: 'Income or expense?' });
    expect(within(group).getByText('Income or expense? · 1')).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('button', { name: 'Expense' }));
    await waitFor(() => expect(api.count(`POST /v1/review/invoice%3A${REVIEW_ID[1]}/route`)).toBe(1));
    const call = api.calls.find((c) => c.url.pathname.endsWith('/route'))!;
    expect(call.headers.get('if-match')).toBe('1');
    expect(call.body).toEqual({ direction: 'OUT' });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('review_item_rerouted', { from_kind: 'invoice_copy', to_kind: 'receipt', changed_profile: false }));
  });

  it('confirms a clean row in place and says so', async () => {
    const item = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'RECEIPT' });
    const { api } = portal(REVIEW, [item], { 'POST /v1/review/confirm': () => ok({ results: [{ id: item.id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: REVIEW_ID[4] } }], confirmed: 1 }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.count('POST /v1/review/confirm')).toBe(1));
    const body = api.calls.find((c) => c.url.pathname === '/v1/review/confirm')!.body;
    expect(body).toEqual({ items: [{ id: item.id, version: 1 }] });
    expect(await screen.findByText('1 confirmed')).toBeInTheDocument();
  });

  it('confirms the selected clean rows together, and names the ones that need a look', async () => {
    const a = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'RECEIPT' });
    const b = reviewItem({ id: `receipt:${REVIEW_ID[2]}`, kind: 'RECEIPT' });
    const { api } = portal(REVIEW, [a, b], {
      'POST /v1/review/confirm': () =>
        ok({ results: [{ id: a.id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: REVIEW_ID[4] } }, { id: b.id, status: 'refused', reason: 'REVIEW_ITEM_CHANGED', entry: null }], confirmed: 1 }),
    });
    const boxes = await screen.findAllByRole('checkbox');
    boxes.forEach((box) => fireEvent.click(box));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm 2' }));
    await waitFor(() => expect(api.count('POST /v1/review/confirm')).toBe(1));
    expect(await screen.findByText('1 confirmed · 1 needs a look')).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('review_item_confirmed', expect.objectContaining({ bulk: true, kind: 'receipt' })));
  });

  it('files an unsorted entry here', async () => {
    const entry = reviewItem({ id: `inbox:${REVIEW_ID[1]}`, kind: 'ENTRY', source: 'CAPTURE', direction: 'OUT', profileId: null, missing: ['PROFILE'], opens: { kind: 'INBOX_ENTRY', id: REVIEW_ID[1] } });
    const { api } = portal(REVIEW, [entry], { [`POST /v1/inbox/${REVIEW_ID[1]}/file-as-expense`]: () => ok({}) });
    fireEvent.click(await screen.findByRole('button', { name: 'File here' }));
    await waitFor(() => expect(api.count(`POST /v1/inbox/${REVIEW_ID[1]}/file-as-expense`)).toBe(1));
  });

  it('says so when nothing waits', async () => {
    portal(REVIEW, []);
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
  });

  it('is not there without the server\'s review_inbox: the path goes Home and asks for nothing', async () => {
    const { api, router } = portal(REVIEW, [], {}, []);
    await waitFor(() => expect(locationOf(router)).not.toContain('/review'));
    expect(api.count('GET /v1/review')).toBe(0);
  });

  it('Expenses gets one To review line with the expenses count, only while the flag is on (MUT-2150)', async () => {
    portal(`/p/${ORG_A}/expenses`, [reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'RECEIPT' })], { 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
    expect(await screen.findByRole('link', { name: 'To review · 1 ›' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^To review/ })).toHaveLength(1);
  });

  it('the Expenses line counts what its list holds, and opening it reports the door (MUT-2150)', async () => {
    const out = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'RECEIPT' });
    const income = reviewItem({ id: `receipt:${REVIEW_ID[2]}`, kind: 'RECEIPT', direction: 'IN' });
    const { router } = portal(`/p/${ORG_A}/expenses`, [out, income], { 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
    fireEvent.click(await screen.findByRole('link', { name: 'To review · 1 ›' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${REVIEW}?view=expenses`));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('review_opened', { place: 'expenses', count: 2, unknown_count: 0 }));
  });

  it('shows what kind of document a receipt is, and a correction is one pick that saves as the person\'s', async () => {
    const item = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'BILL', documentKind: 'BILL' });
    const { api } = portal(REVIEW, [item], { [`PATCH /v1/receipts/${REVIEW_ID[1]}`]: () => ok({ id: REVIEW_ID[1], documentKind: 'RECEIPT', documentKindSource: 'PERSON', version: 2 }) });
    const menu = await screen.findByRole('combobox', { name: 'Kind' });
    expect(menu).toHaveValue('BILL');
    fireEvent.change(menu, { target: { value: 'RECEIPT' } });
    await waitFor(() => expect(api.count(`PATCH /v1/receipts/${REVIEW_ID[1]}`)).toBe(1));
    const call = api.calls.find((c) => c.method === 'PATCH')!;
    expect(call.headers.get('if-match')).toBe('1');
    expect(call.body).toEqual({ documentKind: 'RECEIPT' });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('receipt_kind_corrected', { from: 'bill', to: 'receipt' }));
  });

  it('shows no kind chip where the reader said nothing', async () => {
    portal(REVIEW, [reviewItem({ id: `receipt:${REVIEW_ID[1]}`, documentKind: null })]);
    await screen.findByText('Receipt Shufersal');
    expect(screen.queryByRole('combobox', { name: 'Kind' })).not.toBeInTheDocument();
  });
});
