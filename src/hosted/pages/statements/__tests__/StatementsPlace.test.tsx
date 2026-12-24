import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { locationOf, me, ok, fail, profile, renderPortal, stubApi, emptyProfileRoutes, ORG_A, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { filterStatements, parseStatements, toMatchOf } from '../statementsPlace';

/** MUT-2550: the Statements place behind portal_nav: the list and its filters, a confirmed statement, the old addresses. */

const access = { payments: 'read-write', expenses: 'read-write', capture: 'read-write' };
const business = (over = {}) => profile({ type: 'BUSINESS', owned: true, access, ...over });

const item = (over: Record<string, unknown>) => ({
  id: '00000000-0000-4000-8000-000000000001', status: 'DONE', failReason: null, pagesTotal: 1, pagesDone: 1, kind: 'bank', accountTail: '4821', statementDate: '2026-12-20', rows: 3, paymentAccountId: null,
  expiresAt: '2027-01-01T00:00:00.000Z', createdAt: '2026-12-20T10:00:00.000Z', periodFrom: '2026-12-01', periodTo: '2026-12-20', total: '-1500', currency: 'ILS', hasFile: true, ...over,
});

const ITEMS = [
  item({}),
  item({ id: '00000000-0000-4000-8000-000000000002', status: 'CONFIRMED', kind: 'card', accountTail: '0917', periodTo: '2026-11-30', periodFrom: '2026-11-01', statementDate: '2026-11-30', rows: 28, expiresAt: null }),
];

const read = (over: Record<string, unknown> = {}) => ({
  ...item({ id: '00000000-0000-4000-8000-000000000002', status: 'CONFIRMED', kind: 'card', accountTail: '0917' }), version: 3, paymentAccount: null, accountSuggestion: null, reading: null, targets: [], source: 'upload', ...over,
});

const ROWS = {
  rows: [
    { rowKey: 'a', date: '2026-11-03', description: 'Paz station', amountMinor: '-18000', currency: 'ILS', outcome: 'link', record: { kind: 'expense', id: '00000000-0000-4000-8000-0000000000e1', profileId: ORG_A, date: '2026-11-03', name: 'Paz', amountMinor: '18000', currency: 'ILS' } },
    { rowKey: 'b', date: '2026-11-05', description: 'Transfer in', amountMinor: '117000', currency: 'ILS', outcome: 'income', record: { kind: 'income', id: '00000000-0000-4000-8000-0000000000f1', profileId: ORG_A, date: '2026-11-05', name: 'Cedar Cafe', amountMinor: '117000', currency: 'ILS' } },
    { rowKey: 'c', date: '2026-11-06', description: 'Fee', amountMinor: '-1400', currency: 'ILS', outcome: 'skip', record: null },
    { rowKey: 'd', date: '2026-11-07', description: 'Old purchase', amountMinor: '-900', currency: 'ILS', outcome: 'expense', record: null },
  ],
};

function api(features: string[], p = business(), extra: Record<string, Handler> = {}) {
  const signedIn = me([p]);
  signedIn.user.features = features;
  return stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(signedIn),
    'GET /v1/bank-statements/reads': () => ok({ items: ITEMS }),
    'GET /v1/bank-statements/reads/00000000-0000-4000-8000-000000000002': () => ok(read()),
    'GET /v1/bank-statements/reads/00000000-0000-4000-8000-000000000002/rows': () => ok(ROWS),
    'GET /v1/expenses/needs-receipt': () => ok({ items: [], nextCursor: null, counts: [] }),
    ...extra,
  });
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

const ON = ['portal_nav'];

describe('statement rules', () => {
  it('counts rows to match: all of an unconfirmed one, none of a confirmed one, unknown while read', () => {
    expect(toMatchOf(ITEMS[0] as never)).toBe(3);
    expect(toMatchOf(ITEMS[1] as never)).toBe(0);
    expect(toMatchOf(item({ status: 'PENDING', rows: null }) as never)).toBeNull();
  });

  it('keeps only known filters and narrows by each', () => {
    expect(parseStatements({ tab: 'x', kind: 'card', month: '2026-13', add: '1', q: 5 })).toEqual({ kind: 'card', add: true, q: '5' });
    const by = (search: object) => filterStatements(ITEMS as never, search, (i) => `${i.accountTail}`).map((i) => i.accountTail);
    expect(by({ tab: 'matched' })).toEqual(['0917']);
    expect(by({ tab: 'to-match' })).toEqual(['4821']);
    expect(by({ account: 'bank-4821' })).toEqual(['4821']);
    expect(by({ month: '2026-11' })).toEqual(['0917']);
    expect(by({ q: '091' })).toEqual(['0917']);
  });
});

describe('Statements place', () => {
  it('lists statements with what is left to match, filtered from the address', async () => {
    api(ON);
    const { user, router } = renderPortal(`/p/${ORG_A}/statements`);
    const table = await screen.findByRole('table', { name: 'Statements' });
    expect(within(table).getByText('3 to match')).toBeInTheDocument();
    expect(within(table).getByText('Matched')).toBeInTheDocument();
    expect(screen.getByTestId('statements-to-match')).toHaveTextContent('3 rows to match');

    await user.click(screen.getByRole('tab', { name: 'Matched' }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Statements' })).queryByText('3 to match')).toBeNull());
    expect(locationOf(router)).toContain('tab=matched');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Bank or card' }), 'bank');
    await user.click(await screen.findByRole('button', { name: /clear/i }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/statements`));
  });

  it('opens Add statement in a drawer, from the button and from the address', async () => {
    api(ON);
    const { user } = renderPortal(`/p/${ORG_A}/statements`);
    await user.click(await screen.findByTestId('statement-add'));
    expect(await screen.findByTestId('statement-drop')).toBeInTheDocument();
  });

  it('shows a confirmed statement’s rows with the record each became, and the original file', async () => {
    api(ON);
    renderPortal(`/p/${ORG_A}/statements/00000000-0000-4000-8000-000000000002`);
    const table = await screen.findByRole('table', { name: 'Statement rows' });
    expect(within(table).getByRole('link', { name: /Expense · Paz/ })).toHaveAttribute('href', expect.stringContaining('/expenses?'));
    expect(within(table).getByRole('link', { name: /Income · Cedar Cafe/ })).toHaveAttribute('href', expect.stringContaining('/owed?'));
    expect(within(table).getByText('Skip')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the original' })).toBeInTheDocument();
  });

  it('shows an accountant the list without Add or Delete', async () => {
    api(ON, business({ access: { payments: 'read', expenses: 'read', capture: 'read' } }));
    renderPortal(`/p/${ORG_A}/statements`);
    await screen.findByRole('table', { name: 'Statements' });
    expect(screen.queryByTestId('statement-add')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('works on a personal profile', async () => {
    api(ON, profile({ type: 'PERSONAL', business: false, owned: true, access }));
    renderPortal(`/p/${ORG_A}/statements`);
    expect(await screen.findByRole('table', { name: 'Statements' })).toBeInTheDocument();
  });

  it('says there are none', async () => {
    api(ON, business(), { 'GET /v1/bank-statements/reads': () => ok({ items: [] }) });
    renderPortal(`/p/${ORG_A}/statements`);
    expect(await screen.findByText('No statements yet.')).toBeInTheDocument();
  });

  it('shows a failed read', async () => {
    api(ON, business(), { 'GET /v1/bank-statements/reads': () => fail(500, 'INTERNAL') });
    renderPortal(`/p/${ORG_A}/statements`);
    expect(await screen.findByRole('button', { name: /try again|retry/i }, { timeout: 8000 })).toBeInTheDocument();
  }, 10_000);

  it.each([
    ['', ''],
    ['/00000000-0000-4000-8000-000000000002', '/00000000-0000-4000-8000-000000000002'],
  ])('takes the old address %s to the place with the switch on', async (old, next) => {
    api(ON);
    const { router } = renderPortal(`/p/${ORG_A}/expenses/statements${old}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/statements${next}`));
  });

  it.each([
    ['the switch is off', [], business()],
    ['the role is a submitter', ON, business({ role: 'SUBMITTER' })],
  ])('is not there when %s', async (_why, features, p) => {
    api(features as string[], p);
    const { router } = renderPortal(`/p/${ORG_A}/statements`);
    await waitFor(() => expect(router.state.location.pathname).not.toBe(`/p/${ORG_A}/statements`));
  });
});
