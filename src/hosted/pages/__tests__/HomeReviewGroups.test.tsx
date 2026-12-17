import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2135 (epic MUT-2085): Home's To review, by what it is: four groups, each a count, Show all and the newest two rows. */

const HOME = `/p/${ORG_A}`;

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

type Item = ReturnType<typeof reviewItem>;

function portal(counts: { total: number; unknownDirection: number; byDirection: { IN: number; OUT: number } }, lists: { OUT?: Item[]; IN?: Item[]; UNKNOWN?: Item[]; STATEMENT?: Item[] } = {}, routes: Record<string, Handler> = {}) {
  const account = me();
  account.user.features = ['review_inbox'];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review/counts': () => ok(counts),
    'GET /v1/review': ({ url }) => {
      const direction = url.searchParams.get('direction');
      const kind = url.searchParams.get('kind');
      const items = kind === 'STATEMENT' ? lists.STATEMENT : direction ? lists[direction as 'OUT' | 'IN' | 'UNKNOWN'] : [];
      return ok({ items: (items ?? []).slice(0, Number(url.searchParams.get('limit') ?? 50)), nextCursor: null });
    },
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    ...routes,
  });
  return { ...renderPortal(HOME), api };
}

const out = (n: number, over: Partial<Item> = {}) => reviewItem({ id: `receipt:${REVIEW_ID[n]}`, opens: { kind: 'RECEIPT', id: REVIEW_ID[n] }, ...over });

describe('Home To review groups (MUT-2135)', () => {
  it('draws one group per kind of row, named for what it holds, and none at 0', async () => {
    portal({ total: 6, unknownDirection: 1, byDirection: { IN: 0, OUT: 3 } }, {
      OUT: [out(1)],
      UNKNOWN: [reviewItem({ id: `invoice:${REVIEW_ID[2]}`, kind: 'INVOICE_COPY', direction: 'UNKNOWN', missing: ['DIRECTION'], opens: { kind: 'INVOICE_COPY', id: REVIEW_ID[2] } })],
      STATEMENT: [reviewItem({ id: `statement:${REVIEW_ID[3]}`, kind: 'STATEMENT', direction: 'UNKNOWN', read: { party: null, amountMinor: null, currency: 'ILS', date: null }, account: { kind: 'CARD', label: 'Visa', tail: '4821' }, rows: 12, opens: { kind: 'STATEMENT', id: REVIEW_ID[3] } })],
    });
    const expenses = await screen.findByRole('region', { name: 'Expenses to review' });
    expect(within(expenses).getAllByText('3').length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Income or expense?' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Statements to review' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Income to review' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'To review' })).toBeNull();
  });

  it('shows the newest two rows with the party, the first missing word and the day, never an amount', async () => {
    const { api } = portal({ total: 3, unknownDirection: 0, byDirection: { IN: 0, OUT: 3 } }, {
      OUT: [
        out(1, { read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-11-05' }, missing: ['AMOUNT'] }),
        out(2, { read: { party: null, amountMinor: null, currency: null, date: '2026-11-04' }, missing: ['PARTY'] }),
        out(3),
      ],
    });
    const group = await screen.findByRole('region', { name: 'Expenses to review' });
    expect(await within(group).findByText('Shufersal')).toBeInTheDocument();
    expect(within(group).getByText('No name')).toBeInTheDocument();
    expect(within(group).getByText(/No amount · /)).toBeInTheDocument();
    expect(within(group).getByText(/No name · /)).toBeInTheDocument();
    expect(within(group).getAllByRole('listitem')).toHaveLength(2);
    expect(group.textContent).not.toMatch(/45|₪/);
    const call = api.calls.find((c) => c.url.pathname === '/v1/review')!;
    expect(call.url.searchParams.get('limit')).toBe('2');
    expect(call.url.searchParams.get('direction')).toBe('OUT');
  });

  it('a statement row shows its account and how many rows it holds', async () => {
    portal({ total: 1, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }, {
      STATEMENT: [reviewItem({ id: `statement:${REVIEW_ID[3]}`, kind: 'STATEMENT', direction: 'UNKNOWN', read: { party: null, amountMinor: null, currency: 'ILS', date: null }, account: { kind: 'CARD', label: 'Visa', tail: '4821' }, rows: 12, opens: { kind: 'STATEMENT', id: REVIEW_ID[3] } })],
    });
    const group = await screen.findByRole('region', { name: 'Statements to review' });
    // MUT-2090: the account as the product writes it everywhere, "Visa •••• 4821"
    expect(await within(group).findByRole('link', { name: 'Visa •••• 4821' })).toBeInTheDocument();
    expect(within(group).getByText(/12 rows/)).toBeInTheDocument();
  });

  it('a statement with no linked account keeps the word Statement', async () => {
    portal({ total: 1, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }, {
      STATEMENT: [reviewItem({ id: `statement:${REVIEW_ID[3]}`, kind: 'STATEMENT', direction: 'UNKNOWN', read: { party: null, amountMinor: null, currency: 'ILS', date: null }, account: null, rows: 4, opens: { kind: 'STATEMENT', id: REVIEW_ID[3] } })],
    });
    const group = await screen.findByRole('region', { name: 'Statements to review' });
    expect(await within(group).findByRole('link', { name: 'Statement' })).toBeInTheDocument();
  });

  it('Show all opens the review on that group, and a row opens it on that item; both say which group', async () => {
    const { router } = portal({ total: 2, unknownDirection: 0, byDirection: { IN: 2, OUT: 0 } }, { IN: [out(1, { direction: 'IN' })] });
    const group = await screen.findByRole('region', { name: 'Income to review' });
    const showAll = within(group).getByRole('link', { name: 'Income to review' });
    expect(showAll).toHaveTextContent('Show all');
    expect(showAll).toHaveAttribute('href', `${HOME}/review?view=income`);
    const row = await within(group).findByRole('link', { name: 'Shufersal' });
    expect(row.getAttribute('href')).toContain(`view=income&item=receipt%3A${REVIEW_ID[1]}`);
    fireEvent.click(row);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('home_review_group_opened', { group: 'income' }));
    await waitFor(() => expect(locationOf(router)).toContain('view=income'));
  });

  it('Show all on Income or expense? lands on a page whose matching tab is lit and which asks for UNKNOWN', async () => {
    const { api } = portal({ total: 1, unknownDirection: 1, byDirection: { IN: 0, OUT: 0 } }, { UNKNOWN: [reviewItem({ id: `invoice:${REVIEW_ID[2]}`, kind: 'INVOICE_COPY', direction: 'UNKNOWN', missing: ['DIRECTION'], opens: { kind: 'INVOICE_COPY', id: REVIEW_ID[2] } })] });
    const group = await screen.findByRole('region', { name: 'Income or expense?' });
    fireEvent.click(within(group).getByRole('link', { name: 'Income or expense?' }));
    expect(await screen.findByRole('tab', { name: /Income or expense\?/, selected: true })).toBeInTheDocument();
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/review' && c.url.searchParams.get('limit') === '50' && c.url.searchParams.get('direction') === 'UNKNOWN')).toBe(true));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('home_review_group_opened', { group: 'unknown' }));
  });

  it('Statements to review lists by the STATEMENT kind with no direction', async () => {
    const { api } = portal({ total: 1, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }, { STATEMENT: [reviewItem({ id: `statement:${REVIEW_ID[3]}`, kind: 'STATEMENT', direction: 'UNKNOWN', rows: 3, opens: { kind: 'STATEMENT', id: REVIEW_ID[3] } })] });
    const group = await screen.findByRole('region', { name: 'Statements to review' });
    fireEvent.click(within(group).getByRole('link', { name: 'Statements to review' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/review' && c.url.searchParams.get('limit') === '50' && c.url.searchParams.get('kind') === 'STATEMENT' && !c.url.searchParams.has('direction'))).toBe(true));
  });

  it('rows that fail leave the group with its title and count', async () => {
    portal({ total: 4, unknownDirection: 0, byDirection: { IN: 0, OUT: 4 } }, {}, { 'GET /v1/review': () => fail(500, 'INTERNAL', 'x') });
    const group = await screen.findByRole('region', { name: 'Expenses to review' });
    expect(within(group).getAllByText('4').length).toBeGreaterThan(0);
    expect(within(group).getByRole('link', { name: 'Expenses to review' })).toBeInTheDocument();
    expect(within(group).queryByRole('list')).toBeNull();
  });

  it('an empty inbox draws no group', async () => {
    portal({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } });
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
  });
});
