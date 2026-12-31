import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';

vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal: vi.fn(async () => {}) }));

/** MUT-2793: a day's walk-in receipts as one row in To review, confirmed as one total, with Undo. */

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const RECEIVABLE = '7a1b2c3d-0000-4000-8000-000000000001';
const ids = [REVIEW_ID[1], REVIEW_ID[2]] as string[];
const dayTotal = { date: '2026-12-03', currency: 'ILS', vatRateBasisPoints: 1800, count: 2, totalMinor: '32050', complete: true, ids };
const paper = (n: number, amountMinor: string) =>
  reviewItem({
    id: `invoice:${ids[n]}`, kind: 'INVOICE_COPY', source: 'POS', direction: 'IN', missing: ['PARTY'],
    read: { party: null, amountMinor, currency: 'ILS', date: '2026-12-03' },
    opens: { kind: 'INVOICE_COPY', id: ids[n]! },
    paper: { docType: 'RECEIPT', number: `204${n}` },
    dayTotal,
  });

function portal(routes: Record<string, Handler> = {}) {
  const account = me();
  account.user.features = ['review_inbox'];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review': () => ok({ items: [paper(0, '12000'), paper(1, '20050')], nextCursor: null }),
    'GET /v1/review/counts': () => ok({ total: 2, unknownDirection: 0, byDirection: { IN: 2, OUT: 0 } }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'POST /v1/income-invoices/approve': () => ok({ results: ids.map((id) => ({ id, status: 'approved', reason: null, outcome: { action: 'daily', receivableId: RECEIVABLE }, entry: { kind: 'OWED', id: RECEIVABLE } })), approved: 2 }),
    [`POST /v1/income-invoices/daily-totals/${RECEIVABLE}/undo`]: () => ok({ invoices: [] }),
    ...routes,
  });
  renderPortal(`/p/${ORG_A}/review`);
  return api;
}
const approveBody = (api: ReturnType<typeof portal>) => api.calls.find((c) => c.url.pathname === '/v1/income-invoices/approve')!.body;

describe('a day in To review', () => {
  it('is one row in place of its receipts; one Confirm adds the day, and Undo takes it back', async () => {
    const api = portal();
    const day = await screen.findByTestId('review-day');
    expect(day).toHaveTextContent('total');
    expect(day).toHaveTextContent('2 receipts');
    expect(day).toHaveTextContent('320.50');
    expect(screen.queryByText('Receipt 2040')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Confirm' })).toHaveLength(1);
    fireEvent.click(within(day).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.count('POST /v1/income-invoices/approve')).toBe(1));
    expect(approveBody(api)).toEqual({ dailyTotals: [{ ids, day: '2026-12-03', currency: 'ILS' }] });
    expect(await screen.findByText('Daily total added')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.count(`POST /v1/income-invoices/daily-totals/${RECEIVABLE}/undo`)).toBe(1));
  });

  it('opens to its receipts by type and number; one left out stays out of the total', async () => {
    const api = portal();
    const day = await screen.findByTestId('review-day');
    fireEvent.click(within(day).getByRole('button', { name: /total/ }));
    expect(await screen.findByText('Receipt 2040')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Leave out' })[0]!);
    expect(day).toHaveTextContent('1 of 2');
    expect(day).toHaveTextContent('200.50');
    fireEvent.click(within(day).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.count('POST /v1/income-invoices/approve')).toBe(1));
    expect(approveBody(api)).toEqual({ dailyTotals: [{ ids: [ids[1]], day: '2026-12-03', currency: 'ILS' }] });
  });

  it('is picked as one, counted as its receipts', async () => {
    const api = portal();
    fireEvent.click(within(await screen.findByTestId('review-day')).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm 2' }));
    await waitFor(() => expect(api.count('POST /v1/income-invoices/approve')).toBe(1));
    expect(api.count('POST /v1/review/confirm')).toBe(0);
  });

  it('says why an Undo was refused', async () => {
    portal({ [`POST /v1/income-invoices/daily-totals/${RECEIVABLE}/undo`]: () => new Response(JSON.stringify({ error: { code: 'PERIOD_CLOSED', message: 'closed', requestId: 'r' } }), { status: 409, headers: { 'content-type': 'application/json' } }) });
    fireEvent.click(within(await screen.findByTestId('review-day')).getByRole('button', { name: 'Confirm' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('That month is closed')).toBeInTheDocument();
  });
});
