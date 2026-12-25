import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { resetHeldGoals } from '../../../data/goalQueries';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2461 (ADR-776): Goals on You, behind `portal_nav` and `savings_goals`. The server keeps the plan; the page asks and shows. */
const G1 = '7a000000-0000-4000-8000-000000000001';
const G2 = '7a000000-0000-4000-8000-000000000002';
const E1 = '7b000000-0000-4000-8000-000000000001';
const YOU = profile({ id: ORG_A, name: 'Nour', type: 'PERSONAL', isPersonalDefault: true, owned: true, writerOfRecord: null, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } as never });
const ON = ['portal_nav', 'savings_goals'];
const month = { month: '2026-12', currency: 'ILS', basis: 'budget', reason: null, monthsUsed: 0, income: '12000.00', spending: '8200.00', setAside: '0.00', left: '3800.00', paidFromGoals: '0.00', rates: null };
const goal = (o: Record<string, unknown> = {}) => ({
  id: G1, name: 'Istanbul', kind: 'TRIP', main: true, position: 0, state: 'ACTIVE', currency: 'ILS', amount: '7000.00', opening: '3400.00', saved: '3400.00', remaining: '3600.00', percent: 49, targetDate: '2027-08-15', monthly: null,
  plan: { monthly: '450.00', monthsLeft: 8, finishMonth: '2027-08', expected: '3400.00', behind: '0.00' }, thisMonth: { setAside: '0.00', done: false, skipped: false, suggested: '450.00', limited: false, basis: 'budget' },
  bought: null, stillSetAsideOn: null, createdAt: '2026-12-01T10:00:00.000Z', version: 3, ...o,
});
const car = goal({ id: G2, name: 'Car', kind: 'CAR', main: false, position: 1, percent: 12, plan: null, targetDate: null, thisMonth: { setAside: '0.00', done: false, skipped: false, suggested: null, limited: false, basis: 'budget' } });
const entry = (o: Record<string, unknown> = {}) => ({ id: E1, kind: 'MONTH', amount: '450.00', occurredOn: '2026-12-05', original: null, createdAt: '2026-12-05T10:00:00.000Z', ...o });

function portal(goals: Array<Record<string, unknown>>, options: { routes?: Record<string, Handler>; entries?: unknown[]; path?: string; features?: string[]; open?: ReturnType<typeof profile>; lang?: string } = {}) {
  if (options.lang) localStorage.setItem(PORTAL_LANGUAGE_KEY, options.lang);
  const person = me([options.open ?? YOU]);
  person.user.features = options.features ?? ON;
  const state = { goals };
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(person),
    'GET /v1/savings-goals': () => ok({ goals: state.goals, month }),
    ...Object.fromEntries([G1, G2].map((id) => [`GET /v1/savings-goals/${id}`, () => { const g = state.goals.find((x) => x.id === id); return g ? ok({ goal: g, month, entries: options.entries ?? [] }) : fail(404, 'NOT_FOUND'); }])),
    ...options.routes,
  });
  return { ...api, state, ...renderPortal(options.path ?? `/p/${ORG_A}/goals`) };
}
const sent = (calls: StubRequest[], method: string) => calls.filter((c) => c.method === method && c.url.pathname.includes('savings-goals'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:00:00Z') });
  localStorage.clear();
  resetHeldGoals();
  trackPortal.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Goals', () => {
  it('shows the main goal: its picture, this month’s amount, its figures, and the others', async () => {
    portal([goal(), car], { entries: [entry({ occurredOn: '2026-11-05' })] });
    expect(await screen.findByRole('img', { name: 'Istanbul, 49 percent' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set aside ₪450 for December' })).toBeEnabled();
    for (const text of ['₪3,600', '₪7,000', 'August 2027', '8 months to go']) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    expect(within(screen.getByRole('region', { name: 'All goals' })).getAllByRole('button')).toHaveLength(2);
    expect(await screen.findByText('Set aside so far')).toBeInTheDocument();
  });

  it('opens another goal in the address', async () => {
    const { user, router } = portal([goal(), car]);
    await user.click(await screen.findByRole('button', { name: /Car/ }));
    expect(await screen.findByRole('heading', { name: 'Car' })).toBeInTheDocument();
    expect(locationOf(router)).toContain(`goal=${G2}`);
  });

  it('sets the month aside once, however often it is pressed, and takes it back', async () => {
    let release = () => {};
    const done = goal({ saved: '3850.00', thisMonth: { ...goal().thisMonth, setAside: '450.00', done: true, suggested: '0.00' } });
    const { user, calls, state } = portal([goal()], {
      entries: [entry()],
      routes: {
        [`POST /v1/savings-goals/${G1}/entries`]: () => new Promise((resolve) => { release = () => { state.goals = [done]; resolve(ok({ goal: done, month }, 201)); }; }),
        [`DELETE /v1/savings-goals/${G1}/entries/${E1}`]: () => { state.goals = [goal()]; return ok({ goal: goal(), month }); },
      },
    });
    await user.dblClick(await screen.findByRole('button', { name: 'Set aside ₪450 for December' }));
    await act(async () => release());
    expect(await screen.findByText('Done for December')).toBeInTheDocument();
    expect(sent(calls, 'POST')).toHaveLength(1);
    expect(sent(calls, 'POST')[0]!.body).toEqual({ kind: 'MONTH', amount: '450.00', currency: 'ILS', occurredOn: '2026-12-25' });
    expect(sent(calls, 'POST')[0]!.headers.get('idempotency-key')).toBeTruthy();
    expect(trackPortal).toHaveBeenCalledWith('goal_month_confirmed', { kind: 'trip' });
    await user.click(within(screen.getByTestId('goal-month')).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('button', { name: 'Set aside ₪450 for December' })).toBeInTheDocument();
  });

  it('another amount for the month, or none', async () => {
    const { user, calls } = portal([goal()], { routes: { [`POST /v1/savings-goals/${G1}/entries`]: () => ok({ goal: goal(), month }, 201) } });
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    const field = await screen.findByRole('textbox', { name: /Amount/ });
    expect(field).toHaveValue('450');
    await user.clear(field);
    await user.type(field, '300');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('goal_month_changed', { kind: 'trip' }));
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    await user.click(await screen.findByRole('button', { name: 'Skip this month' }));
    await waitFor(() => expect(sent(calls, 'POST').map((c) => c.body)).toEqual([expect.objectContaining({ kind: 'MONTH', amount: '300.00' }), { kind: 'SKIP', occurredOn: '2026-12-25' }]));
  });

  it('says so and reads again when the month was already set aside elsewhere', async () => {
    const { user, count } = portal([goal()], { routes: { [`POST /v1/savings-goals/${G1}/entries`]: () => fail(409, 'CONFLICT', { reason: 'MONTH_DONE' }) } });
    await user.click(await screen.findByRole('button', { name: 'Set aside ₪450 for December' }));
    expect(await screen.findByText('Already set aside for December')).toBeInTheDocument();
    await waitFor(() => expect(count('GET /v1/savings-goals')).toBe(2));
  });

  it('never takes out more than is saved, and says what the server refuses', async () => {
    const { user, calls } = portal([goal()], { routes: { [`POST /v1/savings-goals/${G1}/entries`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'SAVED_BELOW_ZERO' }) } });
    await user.click(await screen.findByRole('button', { name: 'Take out' }));
    const field = await screen.findByRole('textbox', { name: /Amount/ });
    await user.type(field, '5000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Up to ₪3,400');
    expect(sent(calls, 'POST')).toHaveLength(0);
    await user.clear(field);
    await user.type(field, '100');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That is more than was set aside')).toBeInTheDocument();
  });

  it('What if answers without changing anything', async () => {
    const { calls } = portal([goal()]);
    const slider = await screen.findByRole('slider', { name: 'A month' });
    expect(slider).toHaveAttribute('aria-valuetext', '₪450 · 8 months to go');
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('a new goal: what for, how much and by when; the kind alone is counted', async () => {
    const { user, calls, state } = portal([], { routes: { 'POST /v1/savings-goals': () => { state.goals = [goal()]; return ok({ goal: goal(), month }, 201); } } });
    await user.click(await screen.findByRole('button', { name: 'New goal' }));
    await user.click(await screen.findByRole('button', { name: 'A trip' }));
    await user.click(await screen.findByRole('button', { name: 'Save goal' }));
    expect(await screen.findByText('Enter a valid amount')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'How much?' }), '7000');
    await user.type(screen.getByRole('textbox', { name: 'A month' }), '500');
    expect(await screen.findByText(/₪500 a month · By February 2028 · 14 months to go/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    expect(await screen.findByRole('heading', { name: 'Istanbul' })).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ name: 'A trip', kind: 'TRIP', currency: 'ILS', amount: '7000.00', monthly: '500.00' });
    expect(trackPortal.mock.calls.filter(([e]) => String(e).startsWith('goal_'))).toEqual([['goal_started', { kind: 'trip' }], ['goal_saved', { kind: 'trip' }]]);
  });

  it('an edit sends only what changed, at the version read', async () => {
    const { user, calls } = portal([goal()], { routes: { [`PATCH /v1/savings-goals/${G1}`]: () => ok({ goal: goal({ version: 4 }), month }) } });
    await user.click(await screen.findByRole('button', { name: 'Edit goal' }));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Rome');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent(calls, 'PATCH')).toHaveLength(1));
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ name: 'Rome' });
    expect(sent(calls, 'PATCH')[0]!.headers.get('if-match')).toContain('3');
  });

  it('a delete waits for its Undo, and goes as the tab closes', async () => {
    const { user, calls } = portal([goal(), car], { routes: { [`DELETE /v1/savings-goals/${G1}`]: () => ok({ id: G1 }) } });
    const remove = async () => {
      await user.click(await screen.findByRole('button', { name: 'Edit goal' }));
      await user.click(await screen.findByRole('button', { name: 'Delete goal' }));
      expect(await screen.findByText('Goal deleted')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Istanbul' })).toBeNull();
    };
    await remove();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('heading', { name: 'Istanbul' })).toBeInTheDocument();
    expect(sent(calls, 'DELETE')).toHaveLength(0);
    await remove();
    act(() => void window.dispatchEvent(new Event('pagehide')));
    await waitFor(() => expect(sent(calls, 'DELETE')).toHaveLength(1));
  });

  it('a goal that is there: bought with the real expense, or closed', async () => {
    const full = goal({ state: 'REACHED', saved: '7000.00', remaining: '0.00', percent: 100, plan: null });
    const { user, calls } = portal([full], {
      entries: [entry()],
      routes: {
        'GET /v1/expenses': () => ok({ items: [{ id: E1, title: 'Hotel', vendor: null, amount: '6900.00', currency: 'ILS', occurredOn: '2026-12-20', receipts: [] }], nextCursor: null }),
        [`POST /v1/savings-goals/${G1}/bought`]: () => fail(409, 'CONFLICT', { reason: 'EXPENSE_LINKED' }),
      },
    });
    expect(await screen.findByRole('heading', { name: 'You did it' })).toBeInTheDocument();
    expect(await screen.findByText('Istanbul, ₪7,000 in 1 month')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bought it' }));
    await user.click(await screen.findByRole('button', { name: /Hotel/ }));
    expect(await screen.findByText('Linked to another goal')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.body).toEqual({ expenseId: E1 });
  });

  it('after a missed month, the ways on; leaving it passes that month', async () => {
    const { user, calls } = portal([goal({ plan: { monthly: '520.00', monthsLeft: 8, finishMonth: '2027-08', expected: '3850.00', behind: '450.00' } })], { routes: { [`POST /v1/savings-goals/${G1}/entries`]: () => ok({ goal: goal(), month }, 201) } });
    await user.click(await screen.findByRole('button', { name: 'Istanbul needs a small change' }));
    expect(await screen.findByRole('button', { name: /A smaller trip/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Leave it as it is' }));
    await waitFor(() => expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ kind: 'SKIP', occurredOn: '2026-11-30' }]));
  });

  it('is You’s alone, and only with both switches', async () => {
    const off = portal([goal()], { features: ['portal_nav'] });
    await waitFor(() => expect(locationOf(off.router)).not.toContain('goals'));
    expect(sent(off.calls, 'GET')).toHaveLength(0);
    off.unmount();
    const business = portal([goal()], { open: profile({ ...YOU, type: 'BUSINESS', isPersonalDefault: false, business: true }) });
    await waitFor(() => expect(locationOf(business.router)).not.toContain('goals'));
  });

  it('reads right in Arabic', async () => {
    portal([goal()], { lang: 'ar' });
    expect(await screen.findByRole('button', { name: /توفير .*450.* لشهر كانون الأول/ })).toBeInTheDocument();
    expect(screen.getByText('بقي 8 أشهر')).toBeInTheDocument();
  });

  it('says so when goals can’t be read', async () => {
    portal([], { routes: { 'GET /v1/savings-goals': () => fail(500, 'INTERNAL') } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('+ sets money aside for the goal picked: the month’s amount while it asks, else money added', async () => {
    const other = { ...car, plan: null };
    const { user, calls, router } = portal([goal(), other], { path: `/p/${ORG_A}/goals?create=set_aside`, routes: { [`POST /v1/savings-goals/${G2}/entries`]: () => ok({ goal: other, month }, 201) } });
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Goal' }), 'Car');
    await user.type(screen.getByRole('textbox', { name: /Amount/ }), '200');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(locationOf(router)).toContain(`goal=${G2}`));
    expect(sent(calls, 'POST')[0]!.body).toEqual({ kind: 'ADD', amount: '200.00', currency: 'ILS', occurredOn: '2026-12-25' });
  });
});
