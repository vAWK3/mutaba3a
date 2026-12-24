import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-2236 (epic MUT-2232, ADR-708, wireframe A with Basel's amendment): expenses Claude added wait in To review as one
 * group, «Expenses from Claude», with Confirm and Delete per row and Confirm all. Rows are bare: no mark on them.
 */
const REVIEW = `/p/${ORG_A}/review`;
const agent = (n: 1 | 2 | 3, over: Partial<ReturnType<typeof reviewItem>> = {}) =>
  reviewItem({ id: `expense:${REVIEW_ID[n]}`, source: 'CLAUDE', kind: 'ENTRY', opens: { kind: 'EXPENSE', id: REVIEW_ID[n] }, categoryId: null, read: { party: `Vendor ${n}`, amountMinor: '8600', currency: 'ILS', date: '2026-12-12' }, ...over });

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(items: ReturnType<typeof reviewItem>[], routes: Record<string, Handler> = {}) {
  const account = me();
  account.user.features = ['review_inbox'];
  const fromAgent = items.filter((i) => i.opens.kind === 'EXPENSE').length;
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review': () => ok({ items, nextCursor: null }),
    'GET /v1/review/counts': () => ok({ total: items.length, unknownDirection: 0, byDirection: { IN: 0, OUT: items.length }, fromAgent }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    ...routes,
  });
  return { ...renderPortal(REVIEW), api };
}

const confirmed = (ids: string[]) => () => ok({ results: ids.map((id) => ({ id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: id.split(':')[1] } })), confirmed: ids.length });

describe('To review: expenses from Claude', () => {
  it('shows them as one group with its count, bare rows, and Confirm and Delete on each', async () => {
    portal([agent(1), agent(2), reviewItem({ id: `receipt:${REVIEW_ID[3]}`, opens: { kind: 'RECEIPT', id: REVIEW_ID[3] } })]);
    const group = await screen.findByRole('region', { name: 'Expenses from Claude' });
    expect(within(group).getByRole('heading', { name: 'Expenses from Claude · 2' })).toBeInTheDocument();
    expect(within(group).getByText('Vendor 1')).toBeInTheDocument();
    expect(within(group).getAllByRole('button', { name: 'Confirm' })).toHaveLength(2);
    expect(within(group).getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
    expect(within(group).getByRole('button', { name: 'Confirm all' })).toBeInTheDocument();
    // Bare rows: no checkbox for the generic bulk, no «Added by» chip, no recorded mark.
    expect(within(group).queryByRole('checkbox')).toBeNull();
    expect(within(group).queryByText(/Added by|Recorded/)).toBeNull();
  });

  it('Confirm sends that one row and counts it', async () => {
    const a = agent(1);
    const { api } = portal([a, agent(2)], { 'POST /v1/review/confirm': confirmed([a.id]) });
    const group = await screen.findByRole('region', { name: 'Expenses from Claude' });
    fireEvent.click(within(group).getAllByRole('button', { name: 'Confirm' })[0]!);
    await waitFor(() => expect(api.count('POST /v1/review/confirm')).toBe(1));
    expect(api.calls.find((c) => c.url.pathname === '/v1/review/confirm')!.body).toEqual({ items: [{ id: a.id, version: 1 }] });
    expect(await screen.findByText('1 expense confirmed')).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('agent_expense_reviewed', { action: 'confirm', count: 1 }));
  });

  it('Confirm all sends every row of the group in one request', async () => {
    const rows = [agent(1), agent(2), agent(3)];
    const { api } = portal(rows, { 'POST /v1/review/confirm': confirmed(rows.map((r) => r.id)) });
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm all' }));
    await waitFor(() => expect(api.count('POST /v1/review/confirm')).toBe(1));
    expect(api.calls.find((c) => c.url.pathname === '/v1/review/confirm')!.body).toEqual({ items: rows.map((r) => ({ id: r.id, version: 1 })) });
    expect(await screen.findByText('3 expenses confirmed')).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('agent_expense_reviewed', { action: 'confirm_all', count: 3 }));
  });

  it('Delete asks first, then deletes the expense', async () => {
    const a = agent(1);
    const { api } = portal([a], { [`DELETE /v1/expenses/${REVIEW_ID[1]}`]: () => new Response(null, { status: 204 }) });
    const group = await screen.findByRole('region', { name: 'Expenses from Claude' });
    fireEvent.click(within(group).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this expense?')).toBeInTheDocument();
    expect(api.count(`DELETE /v1/expenses/${REVIEW_ID[1]}`)).toBe(0);
    const ask = screen.getByRole('group', { name: 'Delete this expense?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.count(`DELETE /v1/expenses/${REVIEW_ID[1]}`)).toBe(1));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('agent_expense_reviewed', { action: 'delete', count: 1 }));
  });
});

describe('To review: checking an expense from Claude (MUT-2553)', () => {
  it('opens with the business’s VAT field', async () => {
    const business = me([profile({ business: true, writerOfRecord: null, access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' } })]);
    business.user.features = ['review_inbox'];
    const { user } = portal([agent(1)], {
      'GET /v1/me': () => ok(business),
      [`GET /v1/expenses/${REVIEW_ID[1]}`]: () => ok({ id: REVIEW_ID[1], occurredOn: '2026-10-05', amount: '86.00', currency: 'ILS', title: 'Vendor 1', categoryId: null, customerId: null, projectId: null, vendor: 'Vendor 1', notes: null, receipts: [], version: 1, createdAt: '', updatedAt: '' }),
      'GET /v1/expense-categories': () => ok({ items: [], nextCursor: null }),
    });
    const group = await screen.findByRole('region', { name: 'Expenses from Claude' });
    await user.click(within(group).getByRole('button', { name: 'Vendor 1' }));
    expect(await within(await screen.findByRole('dialog')).findAllByText(/VAT/)).not.toHaveLength(0);
  });
});
