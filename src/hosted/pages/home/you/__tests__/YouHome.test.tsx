import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../../__tests__/harness';
import type { WaitingItem } from '../../../../data/waitingQueries';
import { PORTAL_LANGUAGE_KEY } from '../../../../i18n/HostedLanguageProvider';
import { homeRows, monthSlots } from '../youHomeRules';

/** MUT-2455 (ADR-775): You's Home, "The goal": behind `portal_nav` and `savings_goals`; its figures are read only on Show. */
const YOU = profile({ id: ORG_A, name: 'Nour', type: 'PERSONAL', isPersonalDefault: true, owned: true, writerOfRecord: null, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } as never });
const month = { month: '2026-12', currency: 'ILS', basis: null, reason: 'NO_HISTORY', monthsUsed: 0, income: null, spending: null, setAside: '0.00', left: null, paidFromGoals: '0.00', rates: null };
const goal = (id: string, o: Record<string, unknown> = {}) => ({
  id, name: 'Istanbul', kind: 'TRIP', main: true, position: 0, state: 'ACTIVE', currency: 'ILS', amount: '7000.00', opening: '3400.00', saved: '3400.00', remaining: '3600.00', percent: 49, targetDate: null, monthly: '450.00',
  plan: { monthly: '450.00', monthsLeft: 8, finishMonth: '2027-08', expected: '3400.00', behind: '0.00' }, thisMonth: { setAside: '0.00', done: false, skipped: false, suggested: '450.00', limited: false, basis: 'goal' },
  bought: null, stillSetAsideOn: null, createdAt: '2026-12-01T10:00:00.000Z', version: 1, ...o,
});
const G1 = '7a000000-0000-4000-8000-000000000001';
const G2 = '7a000000-0000-4000-8000-000000000002';
const SO_FAR = [
  { currency: 'ILS', cameIn: '12000.00', spent: '12500.00', setAside: '450.00', left: '-950.00' },
  { currency: 'USD', cameIn: '200.00', spent: '0.00', setAside: '0.00', left: '200.00' },
];
const item = (id: string, o: Partial<WaitingItem> = {}): WaitingItem => ({ id, action: 'REVIEW', opens: { kind: 'RECEIPT', id: 'r' }, party: null, number: null, amountMinor: null, currency: null, dueOn: null, at: null, note: null, count: null, period: null, client: null, ...o }) as WaitingItem;
const waiting = (groups: unknown[], failed: unknown[] = []) => ({ status: 'ok', failed, total: (groups as Array<{ count: number }>).reduce((n, g) => n + g.count, 0), groups, generatedAt: '2026-12-25T10:00:00.000Z' });

function home(goals: unknown[], o: { routes?: Record<string, Handler>; waits?: unknown; features?: string[]; path?: string } = {}) {
  const person = me([YOU]);
  person.user.features = o.features ?? ['portal_nav', 'savings_goals'];
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(person),
    'GET /v1/waiting': () => ok(o.waits ?? waiting([])),
    'GET /v1/savings-goals': (r) => ok({ goals, month, ...(r.url.searchParams.get('soFar') ? { soFar: SO_FAR } : {}) }),
    ...o.routes,
  });
  const asked = () => api.calls.filter((c) => c.url.searchParams.get('soFar') === 'true').length;
  return { ...api, asked, ...renderPortal(o.path ?? `/p/${ORG_A}`) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:00:00Z') });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("You's Home", () => {
  it('opens on the main goal and this month’s one press, with the other goals under it', async () => {
    const { user, router } = home([goal(G1), goal(G2, { name: 'Car', kind: 'CAR', main: false, position: 1, percent: 12 })]);
    const area = await screen.findByTestId('you-goal');
    expect(await within(area).findByText('8 months to go')).toBeInTheDocument();
    expect(within(area).getByRole('button', { name: 'Set aside ₪450 for December' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /In & out/ })).toBeNull();
    await user.click(within(area).getByRole('link', { name: /Car/ }));
    await waitFor(() => expect(locationOf(router)).toContain(`/goals?goal=${G2}`));
  });

  it('with no goal, asks what to save for, and makes one here', async () => {
    const { user } = home([]);
    const area = await screen.findByTestId('you-goal');
    expect(await within(area).findByText('What would you like to save for?')).toBeInTheDocument();
    await user.click(within(area).getByRole('button', { name: 'New goal' }));
    expect(await screen.findByRole('dialog', { name: 'What are you saving for?' })).toBeInTheDocument();
  });

  it('reads the month’s figures only on Show, each currency apart, and forgets them on Hide', async () => {
    const { user, asked, queryClient } = home([goal(G1)]);
    const block = await screen.findByRole('region', { name: 'This month' });
    await screen.findByText('8 months to go');
    expect(asked()).toBe(0);
    expect(block.textContent).not.toMatch(/\d/);
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await waitFor(() => expect(within(block).getByRole('group', { name: 'Left' }).textContent).toMatch(/950\.00.*200\.00/s));
    expect(within(block).getByRole('group', { name: 'Spent' }).textContent).toMatch(/12,500\.00/);
    expect(asked()).toBe(1);
    await user.click(within(block).getByRole('button', { name: /Hide/ }));
    await waitFor(() => expect(block.textContent).not.toMatch(/\d/));
    expect(queryClient.getQueryCache().findAll({ queryKey: ['p', ORG_A, 'savings-month'] }).filter((q) => q.state.data !== undefined)).toHaveLength(0);
    // Escape does the same
    await user.click(within(block).getByRole('button', { name: /Show/ }));
    await waitFor(() => expect(block.textContent).toMatch(/12,500/));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(block.textContent).not.toMatch(/\d/));
  });

  it('shows the first of what waits and leads to the rest', async () => {
    const items = [1, 2, 3, 4, 5, 6].map((n) => item(`review:receipt:${n}`, { party: `Shop ${n}` }));
    home([goal(G1)], { waits: waiting([{ source: 'review', filter: 'CHECK', count: 9, items }]) });
    const area = await screen.findByTestId('you-waiting');
    const all = await within(area).findByRole('link', { name: 'Show all 9' });
    expect(all).toHaveAttribute('href', `/p/${ORG_A}/waiting`);
    expect(within(area).getAllByRole('listitem')).toHaveLength(4);
    expect(within(area).getAllByRole('link')[0]!.getAttribute('href')).toContain('filter=check&item=receipt%3A1');
  });

  it('nothing waiting is one calm line; a goals reading that fails leaves the rest of the page', async () => {
    home([], { routes: { 'GET /v1/savings-goals': () => fail(500, 'INTERNAL') } });
    expect(await within(await screen.findByTestId('you-waiting')).findByText(/./, { selector: '.hp-home-calm-title' })).toBeInTheDocument();
    expect(await within(screen.getByTestId('you-goal')).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'This month' })).toBeInTheDocument();
  });

  it('without the goals switch Home stays as it was, and In & out keeps its address', async () => {
    const off = home([goal(G1)], { features: ['portal_nav'] });
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByTestId('you-goal')).toBeNull();
    off.unmount();
    home([goal(G1)], { path: `/p/${ORG_A}?view=in-out` });
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByTestId('you-goal')).toBeNull();
  });
});

describe('where a row leads', () => {
  it('its own page, an open item on Waiting for you, or the shell’s drawer over Home', () => {
    const rows = homeRows(
      waiting([
        { source: 'budget', filter: 'DOCUMENTS', count: 1, items: [item('budget:1')] },
        { source: 'bill', filter: 'PAY', count: 1, items: [item('bill:1')] },
        { source: 'conversation', filter: 'MESSAGES', count: 1, items: [item('conversation:1', { opens: { kind: 'THREAD', id: 't1' } as never })] },
        { source: 'review', filter: 'CHECK', count: 1, items: [item('review:receipt:9')] },
      ]) as never,
      ORG_A,
    );
    expect(rows.map((r) => r.door)).toEqual([
      { at: 'page', to: `/p/${ORG_A}/budget` },
      { at: 'page', to: `/p/${ORG_A}/waiting`, search: { item: 'bill:1' } },
      { at: 'page', to: `/p/${ORG_A}`, search: { thread: 't1' } },
      { at: 'page', to: `/p/${ORG_A}/waiting`, search: { filter: 'check', item: 'receipt:9' } },
    ]);
  });

  it('a figure with nothing in it is a zero in the first currency; covered, it has no lines', () => {
    expect(monthSlots([{ currency: 'ILS', cameIn: '0.00', spent: '5.00', setAside: '0.00', left: '-5.00' }] as never, (k) => k).map((s) => s.lines)).toEqual([[{ currency: 'ILS', value: '0' }], [{ currency: 'ILS', value: '5.00' }], [{ currency: 'ILS', value: '0' }], [{ currency: 'ILS', value: '-5.00' }]]);
    expect(monthSlots(null, (k) => k).every((s) => s.lines === null)).toBe(true);
  });
});

describe('money in (MUT-2622)', () => {
  const ITEM = '7b000000-0000-4000-8000-000000000001';
  const regular = () =>
    ok({
      month: '2026-12', suggestions: [], yearly: [],
      items: [{ id: ITEM, kind: 'INCOME', currency: 'ILS', amount: '11400.00', name: 'Al-Madar', moneyKind: 'SALARY', payDay: 10, version: 1 }],
      questions: [{ itemId: ITEM, month: '2026-12', dueOn: '2026-12-10', amount: '11400.00', currency: 'ILS', statement: null }],
    });

  it('asks about the month beside what waits, and shows no total', async () => {
    home([goal(G1)], { features: ['portal_nav', 'savings_goals', 'money_in'], routes: { 'GET /v1/regular-items': regular } });
    const area = await screen.findByTestId('you-waiting');
    expect(await within(area).findByRole('group', { name: 'Salary · December' })).toBeInTheDocument();
    expect(screen.queryByText(/12,000/)).not.toBeInTheDocument();
  });

  it('asks nothing with money_in off', async () => {
    const { count } = home([goal(G1)], { routes: { 'GET /v1/regular-items': regular } });
    await screen.findByTestId('you-waiting');
    expect(screen.queryByTestId('money-questions')).not.toBeInTheDocument();
    expect(count('GET /v1/regular-items')).toBe(0);
  });
});
