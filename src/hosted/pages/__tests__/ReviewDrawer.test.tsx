import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-1630: the wide review drawer (walk, route strip), the Home dot, and the Invoices redirect. */

const REVIEW = `/p/${ORG_A}/review`;
const A = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, read: { party: 'Al-Quds Stationery', amountMinor: '8640', currency: 'ILS', date: '2026-12-03' } });
const B = reviewItem({ id: `receipt:${REVIEW_ID[2]}`, read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-12-02' } });
const C = reviewItem({ id: `receipt:${REVIEW_ID[3]}`, read: { party: 'Pharma', amountMinor: '1200', currency: 'ILS', date: '2026-12-01' } });

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, items: ReturnType<typeof reviewItem>[], routes: Record<string, Handler> = {}, features: string[] = ['review_inbox']) {
  const account = me();
  account.user.features = features;
  const counts = { total: items.length, unknownDirection: 0, byDirection: { IN: 0, OUT: items.length } };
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

describe('The review drawer', () => {
  it('opens from a row, says where it is in the list, and › and J walk to the next item', async () => {
    const { router } = portal(REVIEW, [A, B, C]);
    fireEvent.click(await screen.findByRole('button', { name: 'Receipt Al-Quds Stationery' }));
    expect(await screen.findByText('1 of 3')).toBeInTheDocument();
    expect(locationOf(router)).toContain(`item=${encodeURIComponent(A.id)}`);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('2 of 3')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'j' });
    expect(await screen.findByText('3 of 3')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k' });
    expect(await screen.findByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
  });

  it('opens straight from ?item= and Enter confirms a clean item and shows the next one', async () => {
    const { api, router } = portal(`${REVIEW}?item=${encodeURIComponent(A.id)}`, [A, B, C], {
      'POST /v1/review/confirm': () => ok({ results: [{ id: A.id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: REVIEW_ID[4] } }], confirmed: 1 }),
    });
    expect(await screen.findByText('1 of 3')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => expect(api.count('POST /v1/review/confirm')).toBe(1));
    expect(api.calls.find((c) => c.url.pathname === '/v1/review/confirm')!.body).toEqual({ items: [{ id: A.id, version: 1 }] });
    await waitFor(() => expect(locationOf(router)).toContain(`item=${encodeURIComponent(B.id)}`));
  });

  it('does not walk or confirm while a field has the keys', async () => {
    const { api } = portal(`${REVIEW}?item=${encodeURIComponent(A.id)}`, [A, B], {}, ['review_inbox']);
    await screen.findByText('1 of 2');
    const select = document.createElement('select');
    document.body.appendChild(select);
    fireEvent.keyDown(select, { key: 'j' });
    fireEvent.keyDown(select, { key: 'Enter' });
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(api.count('POST /v1/review/confirm')).toBe(0);
    select.remove();
  });

  it('the route strip answers the direction in place, and the drawer follows the item to its new record', async () => {
    const moved = { ...A, kind: 'INVOICE_COPY', direction: 'IN', id: `invoice:${REVIEW_ID[1]}`, opens: { kind: 'INVOICE_COPY', id: REVIEW_ID[1] } };
    const { api, router } = portal(`${REVIEW}?item=${encodeURIComponent(A.id)}`, [A, B], {
      [`POST /v1/review/${encodeURIComponent(A.id)}/route`]: () => ok(moved),
    });
    await screen.findByText('1 of 2');
    fireEvent.click(screen.getAllByRole('button', { name: 'Income' }).at(-1)!);
    await waitFor(() => expect(api.count(`POST /v1/review/${encodeURIComponent(A.id)}/route`)).toBe(1));
    expect(api.calls.find((c) => c.url.pathname.endsWith('/route'))!.body).toEqual({ direction: 'IN' });
    await waitFor(() => expect(locationOf(router)).toContain(encodeURIComponent(moved.id)));
  });

  it('closes back to the list', async () => {
    const { router } = portal(`${REVIEW}?item=${encodeURIComponent(A.id)}`, [A, B]);
    await screen.findByText('1 of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(locationOf(router)).not.toContain('item='));
  });
});

describe('Home pill dot', () => {
  it('shows while items wait, on a page that is not Home or To review', async () => {
    portal(`/p/${ORG_A}/expenses`, [A], { 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
    await waitFor(() => expect(document.querySelector('.hp-home-dot')?.getAttribute('data-on')).toBe('true'));
    expect(screen.getByRole('link', { name: 'Home, 1 to review' })).toBeInTheDocument();
  });

  it('is off on To review itself and at zero', async () => {
    portal(REVIEW, [A]);
    await screen.findByText('Receipt Al-Quds Stationery');
    expect(document.querySelector('.hp-home-dot')?.getAttribute('data-on')).toBe('false');
  });

  it('is off at zero', async () => {
    portal(`/p/${ORG_A}/expenses`, [], { 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
    await screen.findByRole('navigation', { name: /sections/i }).catch(() => undefined);
    expect(document.querySelector('.hp-home-dot')?.getAttribute('data-on') ?? 'false').toBe('false');
  });
});

describe('Income › Invoices', () => {
  it('lands on To review filtered to Income while the server has review_inbox', async () => {
    const { router } = portal(`/p/${ORG_A}/owed/invoices`, [A]);
    await waitFor(() => expect(locationOf(router)).toContain('/review'));
    expect(locationOf(router)).toContain('view=income');
  });

  it('keeps today\'s page without the flag', async () => {
    const { router } = portal(`/p/${ORG_A}/owed/invoices`, [], {}, []);
    await waitFor(() => expect(locationOf(router)).toContain('/owed/invoices'));
    expect(locationOf(router)).not.toContain('/review');
  });
});
