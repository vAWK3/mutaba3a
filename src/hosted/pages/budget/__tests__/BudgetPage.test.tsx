import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import type { Schemas } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-1518, 1519 (ADR-743): the Budget page over a stubbed API: first build, approve and undo, a line on an approved budget, reading. */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

const YEAR = new Date().getFullYear();
const NOW = `${YEAR}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
const monthsOf = (year: number) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
const every = (amount: string) => Object.fromEntries(monthsOf(YEAR).map((m) => [m, amount]));
const FUEL = 'c1111111-1111-4111-8111-111111111111';
const ADS = 'c2222222-2222-4222-8222-222222222222';
const BUDGET = 'b1111111-1111-4111-8111-111111111111';
const L1 = 'e1111111-1111-4111-8111-111111111111';
const L2 = 'e2222222-2222-4222-8222-222222222222';

const budget = (over: Partial<Schemas['Budget']> = {}): Schemas['Budget'] => ({ id: BUDGET, fiscalYear: YEAR, startMonth: 1, months: monthsOf(YEAR), status: 'DRAFT', approved: null, prepared: null, version: 1, ...over });
const list = (over: Partial<Schemas['BudgetList']> = {}): Schemas['BudgetList'] => ({ budgets: [], startMonth: 1, currentYear: YEAR, years: [YEAR, YEAR + 1].map((y) => ({ fiscalYear: y, months: monthsOf(y), allowed: true })), baseCurrency: 'ILS', lineCap: null, canEdit: true, canApprove: true, ...over });
const line = (over: Partial<Schemas['BudgetLine']> = {}): Schemas['BudgetLine'] => ({ id: L1, budgetId: BUDGET, direction: 'OUT', name: null, currency: 'ILS', amounts: every('1100.00'), everyMonth: true, categoryId: FUEL, customerId: null, projectId: null, transfer: null, source: 'TYPED', office: null, endedFrom: null, canEdit: true, version: 1, ...over });
const category = (id: string, name: string) => ({ id, name, otherNames: [], color: null, group: { key: 'other', order: 11, name: 'Other' }, icon: 'tag', archived: false, version: 1, expenseCount: 0, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' });
const figures = { incomeBudgeted: '0.00', incomeActual: '0.00', expenseBudgeted: '2600.00', expenseActual: '2460.00', expenseRemaining: '140.00', leftOver: '-2600.00' };
const month = (over: Partial<Schemas['BudgetMonth']> = {}): Schemas['BudgetMonth'] => ({
  month: NOW, started: true,
  lines: [{ lineId: L1, group: 'everyMonth', budgeted: '1100.00', actual: '640.00', remaining: '460.00', over: false }, { lineId: L2, group: 'everyMonth', budgeted: '1500.00', actual: '1820.00', remaining: '-320.00', over: true }],
  notBudgeted: [], totals: [{ currency: 'ILS', ...figures }], base: { currency: 'ILS', ...figures }, rates: null, ...over,
});
const LINES = [line(), line({ id: L2, categoryId: ADS, amounts: every('1500.00'), office: { action: 'changed', name: 'Haddad Office', at: '2026-12-18T10:00:00Z' } })];

function portal(routes: Record<string, Handler> = {}, features = ['budget'], path = `/p/${ORG_A}/budget`) {
  const mine = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS' }), profile({ id: ORG_B, name: 'Personal', writerOfRecord: null, owned: true, type: 'PERSONAL' })]);
  mine.user.features = [...mine.user.features, ...features];
  const api = stubApi({
    'GET /v1/me': () => ok(mine),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [category(FUEL, 'Fuel'), category(ADS, 'Ads')] }),
    'GET /v1/budgets/glimpse': () => ok({ budgetId: null, categories: [] }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}
const built = (over: Partial<Schemas['Budget']> = {}, extra: Partial<Schemas['BudgetList']> = {}): Record<string, Handler> => ({
  'GET /v1/budgets': () => ok(list({ budgets: [budget(over)], ...extra })),
  [`GET /v1/budgets/${BUDGET}`]: () => ok({ budget: budget(over), lines: LINES, lineLimit: { used: 2, cap: null } }),
  [`GET /v1/budgets/${BUDGET}/month/${NOW}`]: () => ok(month()),
});

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the first build', () => {
  const start = (history: 'rich' | 'none', suggestions: unknown[] = []): Record<string, Handler> => ({
    'GET /v1/budgets': () => ok(list({ years: [{ fiscalYear: YEAR, months: monthsOf(YEAR), allowed: true }], lineCap: 2 })),
    'GET /v1/budgets/suggestions': () => ok({ history, monthsUsed: history === 'rich' ? 6 : 0, suggestions }),
    'GET /v1/budgets/question-sets': () => ok({ sets: [{ key: 'vehicles', name: 'Vehicles', icon: 'truck', open: false, questions: [{ key: FUEL, direction: 'OUT', name: 'Fuel', categoryId: FUEL }] }, { key: 'income', name: 'Expected income', icon: 'received', open: true, questions: [{ key: 'income', direction: 'IN', name: 'Monthly income', categoryId: null }] }] }),
    'POST /v1/budgets': () => ok({ budget: budget(), lines: [], lineLimit: { used: 0, cap: 2 } }, 201),
  });
  const suggested = (categoryId: string, amount: string) => ({ direction: 'OUT', currency: 'ILS', categoryId, customerId: null, customerName: null, cadence: 'monthly', intervalMonths: 1, amounts: every(amount), source: 'SUGGESTED', repeating: false });

  it('opens by itself with the suggestions ticked, never asks what they cover, and saves the draft', async () => {
    const { user, api } = portal(start('rich', [suggested(FUEL, '1100.00')]));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('From the last 6 months')).toBeInTheDocument();
    expect(within(drawer).queryByText('Vehicles')).not.toBeInTheDocument();
    const amount = within(drawer).getByLabelText('Amount for Fuel (ILS)');
    await user.clear(amount);
    await user.type(amount, '1,250');
    await user.click(within(drawer).getByRole('switch', { name: 'Expected income' }));
    await user.type(within(drawer).getByLabelText('Monthly income (ILS)'), '9000');
    await user.click(within(drawer).getByRole('button', { name: 'Add 2 lines' }));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/budgets')?.body).toMatchObject({ fiscalYear: YEAR, lines: [{ categoryId: FUEL, amounts: every('1250.00'), source: 'SUGGESTED' }, { direction: 'IN', amounts: every('9000.00'), source: 'QUESTION' }] }));
    expect(await screen.findByText('2 lines added')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('budget_built', { lines: 2, history: 'rich' });
  });

  it('with no history the open sets are the content; an amount that isn’t one is said in place', async () => {
    const { user, api } = portal(start('none'));
    const drawer = await screen.findByRole('dialog');
    await user.type(await within(drawer).findByLabelText('Monthly income (ILS)'), 'lots');
    await user.click(within(drawer).getByRole('button', { name: 'Add 1 line' }));
    expect(within(drawer).getByText('Enter an amount')).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/budgets')).toBe(false);
  });

  it('at the plan’s cap the rest can’t be ticked and the limit is said once', async () => {
    portal(start('rich', [suggested(FUEL, '1.00'), suggested(ADS, '2.00'), { ...suggested(FUEL, '3.00'), currency: 'USD' }]));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes.map((b) => [(b as HTMLInputElement).checked, (b as HTMLInputElement).disabled])).toEqual([[true, false], [true, false], [false, true]]);
    expect(screen.getByTestId('budget-limit')).toHaveTextContent('Your plan includes 2 lines');
    expect(screen.getByTestId('budget-builder-count')).toHaveTextContent('2/2 lines');
  });
});

describe('the month', () => {
  it('shows spent and remaining, and red only on the line that is over', async () => {
    portal(built());
    const rows = await screen.findAllByTestId('budget-row');
    expect(rows[0]).toHaveTextContent(/Fuel.*₪1,100.*₪640.*₪460/);
    expect(rows[1]).toHaveTextContent(/Ads.*Over by ₪320.*₪1,500.*₪1,820.*₪0/);
    expect(screen.getAllByTestId('budget-over')).toHaveLength(1);
    expect(screen.getByRole('img', { name: 'Edited by Haddad Office' })).toBeInTheDocument();
    expect(within(rows[0]!).getByRole('link', { name: 'Expenses: Fuel' })).toHaveAttribute('href', expect.stringContaining(`categoryId=${FUEL}`));
  });

  it('a month ahead shows the budget alone', async () => {
    portal({ ...built(), [`GET /v1/budgets/${BUDGET}/month/${NOW}`]: () => ok(month({ started: false })) });
    await screen.findAllByTestId('budget-row');
    expect(screen.queryByText('Remaining')).not.toBeInTheDocument();
    expect(screen.getByText('Income budget')).toBeInTheDocument();
  });

  it('several currencies: all in one with the rate and its day, or one at a time', async () => {
    const usd = { ...figures, expenseBudgeted: '310.00', expenseActual: '296.00', expenseRemaining: '14.00' };
    const { user } = portal({ ...built(), [`GET /v1/budgets/${BUDGET}/month/${NOW}`]: () => ok(month({ totals: [{ currency: 'ILS', ...figures }, { currency: 'USD', ...usd }], base: { currency: 'ILS', ...figures, expenseBudgeted: '3731.50' }, rates: { date: '2026-12-18', source: 'ECB', stale: false, rates: [{ currency: 'USD', rate: 0.273973 }] } })) });
    const shown = await screen.findByTestId('budget-figures');
    expect(shown).toHaveTextContent('₪3,731.50');
    expect(shown).toHaveTextContent('₪2,600 + $310');
    expect(screen.getByTestId('budget-rates')).toHaveTextContent(/\$1 = ₪3\.65.*European Central Bank/);
    await user.click(screen.getByRole('tab', { name: 'USD' }));
    expect(screen.getByTestId('budget-figures')).toHaveTextContent('$310');
    expect(screen.queryByTestId('budget-rates')).not.toBeInTheDocument();
  });

  it('MUT-2421: a blended rate is not put under the ECB\u2019s name', async () => {
    portal({ ...built(), [`GET /v1/budgets/${BUDGET}/month/${NOW}`]: () => ok(month({ totals: [{ currency: 'ILS', ...figures }, { currency: 'EGP', ...figures }], base: { currency: 'ILS', ...figures }, rates: { date: '2026-12-18', source: 'ECB', stale: false, rates: [{ currency: 'EGP', rate: 14.5, source: 'BLEND', rateDate: '2026-12-18' }] } })) });
    expect(await screen.findByTestId('budget-rates')).toHaveTextContent('EGP 1');
    expect(screen.getByTestId('budget-rates')).not.toHaveTextContent('European Central Bank');
  });

  it('spending with no line can become one, with its category filled', async () => {
    const { user, api } = portal({ ...built(), [`GET /v1/budgets/${BUDGET}/month/${NOW}`]: () => ok(month({ lines: [], notBudgeted: [{ direction: 'OUT', currency: 'USD', categoryId: ADS, customerId: null, total: '45.00', count: 1 }] })), [`POST /v1/budgets/${BUDGET}/lines`]: () => ok({ lines: [] }, 201) });
    await user.click(await screen.findByRole('button', { name: 'Add line: Ads' }));
    const drawer = await screen.findByRole('dialog');
    await user.type(within(drawer).getByLabelText('Amount'), '50');
    await user.click(within(drawer).getByTestId('budget-line-save'));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname.endsWith('/lines'))?.body).toMatchObject({ lines: [{ direction: 'OUT', categoryId: ADS, currency: 'USD', amounts: every('50.00') }] }));
  });
});

describe('approving', () => {
  it('an owner approves with one press, and Undo puts the draft back', async () => {
    let status: 'DRAFT' | 'APPROVED' = 'DRAFT';
    let version = 1;
    const now = () => budget({ status, version, approved: status === 'APPROVED' ? { name: 'Rana', accountant: false, at: '2026-12-19T10:00:00Z' } : null, prepared: { name: 'Haddad Office', accountant: true, at: '2026-12-18T10:00:00Z' } });
    const { user, api } = portal({
      ...built(),
      'GET /v1/budgets': () => ok(list({ budgets: [now()] })),
      [`POST /v1/budgets/${BUDGET}/approve`]: () => { status = 'APPROVED'; version = 2; return ok(now()); },
      [`POST /v1/budgets/${BUDGET}/unapprove`]: () => { status = 'DRAFT'; version = 3; return ok(now()); },
    });
    expect(await screen.findByTestId('budget-prepared')).toHaveTextContent('Prepared by accountant Haddad Office');
    await user.click(screen.getByTestId('budget-approve'));
    expect(await screen.findByText(`${YEAR} budget approved`)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('budget-status')).not.toBeInTheDocument(), { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByTestId('budget-approve', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(api.calls.find((c) => c.url.pathname.endsWith('/unapprove'))?.headers.get('if-match')).toBe('2');
    expect(trackPortal).toHaveBeenCalledWith('budget_approved', { prepared_by: 'accountant' });
  });

  it('an accountant’s or bookkeeper’s page has the draft and no Approve; a reader has no way to change anything', async () => {
    portal(built({}, { canApprove: false }));
    expect(await screen.findByText('Draft')).toBeInTheDocument();
    expect(screen.queryByTestId('budget-approve')).not.toBeInTheDocument();
  });
  it('read only', async () => {
    portal(built({ status: 'APPROVED' }, { canApprove: false, canEdit: false }));
    expect(await screen.findByText('Read only')).toBeInTheDocument();
    expect(screen.queryByTestId('budget-add-line')).not.toBeInTheDocument();
  });
});

describe('a line', () => {
  const open = (over: Partial<Schemas['BudgetLine']> = {}) => ({ [`GET /v1/budget-lines/${L1}`]: () => ok({ line: line(over), history: [{ name: 'Rana', accountant: false, at: '2026-12-01T10:00:00Z', before: { [NOW]: '1000.00' }, after: { [NOW]: '1100.00' } }] }) });

  it('on an approved budget changes from this month on and shows its history', async () => {
    const { user, api } = portal({ ...built({ status: 'APPROVED', approved: { name: 'Rana', accountant: false, at: '2026-01-02T10:00:00Z' } }), ...open(), [`PATCH /v1/budget-lines/${L1}`]: () => ok(line({ version: 2 })) }, ['budget'], `/p/${ORG_A}/budget?budgetLine=${L1}`);
    const drawer = await screen.findByRole('dialog', { name: 'Fuel' });
    expect(within(drawer).getByLabelText('Applies from')).toHaveValue(NOW);
    await waitFor(() => expect(within(drawer).getByTestId('budget-history')).toHaveTextContent(/Changed by Rana.*₪1,000 → ₪1,100.*Budget approved by Rana/));
    const amount = within(drawer).getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '1300');
    await user.click(within(drawer).getByTestId('budget-line-save'));
    await waitFor(() => {
      const call = api.calls.find((c) => c.method === 'PATCH');
      expect(call?.body).toMatchObject({ applyFrom: NOW, amounts: { [NOW]: '1300.00' } });
      if (!NOW.endsWith('-01')) expect((call!.body as { amounts: Record<string, string> }).amounts[`${YEAR}-01`]).toBe('1100.00');
    });
  });

  it('is deleted after a confirm in place, with Undo', async () => {
    const { user, api } = portal({ ...built(), ...open(), 'POST /v1/budget-lines/remove': () => ok({ lineIds: [L1] }), 'POST /v1/budget-lines/restore': () => ok({ lines: [line()] }) }, ['budget'], `/p/${ORG_A}/budget?budgetLine=${L1}`);
    await user.click(await screen.findByTestId('budget-line-remove'));
    expect(api.calls.some((c) => c.url.pathname.endsWith('/remove'))).toBe(false);
    await user.click(within(screen.getByRole('group', { name: 'Delete “Fuel”?' })).getByRole('button', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname.endsWith('/restore'))?.body).toEqual({ lineIds: [L1] }));
  });
});

describe('where it shows', () => {
  it('off for the person: no More row, and the address goes Home', async () => {
    const { router } = portal({}, []);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}`));
  });

  it('Expenses › By category reads against an approved budget, red only when over', async () => {
    portal({
      'GET /v1/budgets/glimpse': () => ok({ budgetId: BUDGET, categories: [{ categoryId: FUEL, currency: 'ILS', budgeted: '1100.00', actual: '640.00', remaining: '460.00', over: false }, { categoryId: ADS, currency: 'ILS', budgeted: '1500.00', actual: '1820.00', remaining: '-320.00', over: true }] }),
      'GET /v1/summaries/expenses': () => ok({ from: `${NOW}-01`, to: `${NOW}-28`, currencies: [{ currency: 'ILS', total: '2910.00', count: 3, byCategory: [{ categoryId: ADS, total: '1820.00', count: 1 }, { categoryId: FUEL, total: '640.00', count: 1 }, { categoryId: null, total: '450.00', count: 1 }], byCustomer: [] }] }),
    }, ['budget'], `/p/${ORG_A}/expenses?view=categories`);
    const rows = within(await screen.findByTestId('expense-categories')).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('AdsOver by ₪320₪1,820');
    expect(rows[1]).toHaveTextContent('Fuelof ₪1,100₪640');
    expect(rows[2]).toHaveTextContent('Uncategorized₪450');
    expect(screen.getByTestId('budget-glimpse-link')).toHaveAttribute('href', expect.stringContaining('/budget'));
  });
});
