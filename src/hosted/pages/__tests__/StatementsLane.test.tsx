import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { PaymentAccount, ProfileHome, StatementScheduleItem } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { todayInZone } from '../../format/dates';
import { CUSTOMERS } from './fixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-2090 (epic MUT-2085): the Add lane's statements. One row per account in the server's order, Late only when the server
 * says so, three accounts then Show all (a late one never folded away), Add uploads for that account, the day is set from
 * the row, and the block is absent when statements are off. Business profiles read the Home read, personal ones the schedule.
 */

const HOME = `/p/${ORG_A}`;
const TZ = 'Asia/Jerusalem';
const shift = (days: number) => {
  const d = new Date(`${todayInZone(TZ)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const acc = (n: number): string => `a000000${n}-0000-4000-8000-000000000000`;
const item = (n: number, over: Partial<StatementScheduleItem> = {}): StatementScheduleItem => ({
  paymentAccountId: acc(n),
  kind: 'CARD',
  label: n === 1 ? 'Isracard' : `Card ${n}`,
  issuer: null,
  tail: `48${n}1`.slice(0, 4),
  expectedDay: 10,
  source: 'DEFAULT',
  state: 'DUE',
  dueOn: shift(10),
  lastAddedOn: null,
  readId: null,
  ...over,
});
const account = (n: number, over: Partial<PaymentAccount> = {}) =>
  ({ id: acc(n), kind: 'CARD', label: `Card ${n}`, tail: '4821', bankCode: null, currency: 'ILS', isDefault: false, archived: false, version: 3, statementDay: null, createdAt: '', updatedAt: '', ...over }) as PaymentAccount;

function homeRead(accounts: StatementScheduleItem[] | null, status: 'ok' | 'error' = 'ok'): ProfileHome {
  return {
    profileId: ORG_A,
    generatedAt: '2026-12-17T10:00:00.000Z',
    needsYou: { status: 'ok', cards: [], overflow: {} },
    documents: { status: 'ok', items: [] },
    received: { status: 'ok', items: [] },
    customers: { status: 'ok', items: [] },
    accountant: null,
    statements: accounts === null ? null : { status, accounts },
  } as ProfileHome;
}

function portal(options: { accounts?: StatementScheduleItem[] | null; business?: boolean; routes?: Record<string, Handler>; scheduleStatus?: number } = {}) {
  const shop = profile({
    owned: true,
    writerOfRecord: null,
    type: options.business === false ? 'PERSONAL' : 'BUSINESS',
    issuesInvoicesElsewhere: false,
    income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false },
    access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' },
  });
  const account_ = me([shop]);
  account_.user.features = [...account_.user.features, 'business_home', 'review_inbox'];
  const accounts = options.accounts === undefined ? [item(1)] : options.accounts;
  const api = stubApi({
    'GET /v1/me': () => ok(account_),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok({ items: CUSTOMERS, nextCursor: null }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/review/counts': () => ok({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }),
    ...(accounts === null ? {} : { 'GET /v1/bank-statements/reads': () => ok({ items: [] }) }),
    [`GET /v1/profiles/${ORG_A}/home`]: () => ok(homeRead(accounts)),
    'GET /v1/bank-statements/schedule': () => (options.scheduleStatus ? fail(options.scheduleStatus, 'NOT_FOUND') : ok({ accounts: accounts ?? [] })),
    'GET /v1/payment-accounts': () => ok({ items: (accounts ?? []).map((_, i) => account(i + 1)) }),
    ...options.routes,
  });
  return { ...renderPortal(HOME), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const card = () => screen.findByRole('group', { name: 'Add statement' });
const rowOf = async (name: RegExp) => (await within(await card()).findByRole('button', { name })).closest('li') as HTMLElement;

describe('Add statement: the rows', () => {
  it('names each account and its line in the server\'s order: late with its mark, a passed day with none, next, added, to review', async () => {
    portal({
      accounts: [
        item(1, { state: 'LATE', dueOn: shift(-8) }),
        item(2, { state: 'TO_CONFIRM', dueOn: shift(-2), readId: 'b0000001-0000-4000-8000-000000000000' }),
        item(3, { dueOn: shift(-3) }),
      ],
    });
    const rows = await within(await card()).findAllByTestId('home-statement-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByRole('button', { name: /^Isracard •••• 4811, Late, Due / })).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Late')).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('button', { name: 'Card 2 •••• 4821, To review' })).toBeInTheDocument();
    // a passed day is only a date: no mark until the server says LATE
    expect(within(rows[2]!).queryByText('Late')).toBeNull();
    expect(within(rows[2]!).getByRole('button', { name: /^Card 3 •••• 4831, Due / })).toBeInTheDocument();
  });

  it('words today, the next day and an added statement', async () => {
    portal({
      accounts: [item(1, { dueOn: shift(0) }), item(2, { dueOn: shift(12) }), item(3, { state: 'ADDED', lastAddedOn: shift(-20), dueOn: shift(10) })],
    });
    const rows = await within(await card()).findAllByTestId('home-statement-row');
    expect(within(rows[0]!).getByRole('button', { name: /Due today$/ })).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('button', { name: /, Next / })).toBeInTheDocument();
    expect(within(rows[2]!).getByRole('button', { name: /, Added .* · Next / })).toBeInTheDocument();
    // Add where one is wanted, none where the month is in or waiting
    expect(within(rows[0]!).getByRole('button', { name: 'Add statement, Isracard •••• 4811' })).toHaveClass('btn-tonal');
    expect(within(rows[1]!).getByRole('button', { name: /^Add statement/ })).toHaveClass('btn-secondary');
    expect(within(rows[2]!).queryByRole('button', { name: /^Add statement/ })).toBeNull();
  });

  it('shows three accounts, then Show all with every account in a drawer', async () => {
    const { user } = portal({ accounts: [1, 2, 3, 4, 5].map((n) => item(n)) });
    expect(await within(await card()).findAllByTestId('home-statement-row')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Show all, Add statement' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getAllByTestId('home-statement-row')).toHaveLength(5);
  });

  it('never folds a late account away', async () => {
    portal({ accounts: [1, 2, 3, 4].map((n) => item(n, { state: 'LATE', dueOn: shift(-9) })).concat([item(5)]) });
    expect(await within(await card()).findAllByTestId('home-statement-row')).toHaveLength(4);
  });

  it('with no account yet is one Choose file with no dates', async () => {
    portal({ accounts: [] });
    const c = await card();
    expect(await within(c).findByRole('button', { name: 'Choose file' })).toBeInTheDocument();
    expect(within(c).queryByTestId('home-statement-row')).toBeNull();
  });

  it('when the schedule cannot be read is one Choose file without dates', async () => {
    portal({ accounts: [item(1)], routes: { [`GET /v1/profiles/${ORG_A}/home`]: () => ok(homeRead([item(1)], 'error')) } });
    expect(await within(await card()).findByRole('button', { name: 'Choose file' })).toBeInTheDocument();
    expect(screen.queryByTestId('home-statement-row')).toBeNull();
  });

  it('is absent when statements are off', async () => {
    portal({ accounts: null });
    await screen.findByRole('region', { name: 'Add' });
    await screen.findByRole('group', { name: 'Add receipt' });
    expect(screen.queryByRole('group', { name: 'Add statement' })).toBeNull();
  });

  it('reads the schedule route on a personal profile, and a 404 there means no block', async () => {
    portal({ business: false, accounts: [item(1)] });
    expect(await within(await card()).findAllByTestId('home-statement-row')).toHaveLength(1);
  });

  it('a personal profile whose schedule answers 404 has no block', async () => {
    portal({ business: false, accounts: [item(1)], scheduleStatus: 404 });
    await screen.findByRole('group', { name: 'Add receipt' });
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Add statement' })).toBeNull());
  });
});

describe('Add statement: acting on a row', () => {
  it('Add uploads the file for that account', async () => {
    const read = { id: 'b0000009-0000-4000-8000-000000000000', status: 'PENDING', version: 1 };
    const { user, api } = portal({ accounts: [item(1, { dueOn: shift(-2) })], routes: { 'POST /v1/bank-statements/reads': () => ok(read, 202), [`GET /v1/bank-statements/reads/${read.id}`]: () => ok(read) } });
    await user.click(await screen.findByRole('button', { name: 'Add statement, Isracard •••• 4811' }));
    const file = new File(['%PDF-1.4'], 'statement.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByTestId('home-statement-input'), file);
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/bank-statements/reads')).toBe(true));
    const post = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/bank-statements/reads')!;
    expect(post.url.searchParams.get('paymentAccountId')).toBe(acc(1));
    expect(trackPortal).toHaveBeenCalledWith('home_add_action', { action: 'statement', due: true });
  });

  it('sets the statement day from the row: one press saves, the row closes and the event names no day', async () => {
    const { user, api } = portal({ routes: { [`PATCH /v1/payment-accounts/${acc(1)}`]: () => ok(account(1, { statementDay: 12, version: 4 })) } });
    const row = await rowOf(/^Isracard •••• 4811/);
    await user.click(within(row).getByRole('button', { name: /^Isracard •••• 4811/ }));
    const group = await within(row).findByRole('group', { name: 'Statement day of the month' });
    expect(within(group).getByRole('button', { name: 'Automatic · 10' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(group).getByRole('button', { name: '12' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = api.calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body).toEqual({ statementDay: 12 });
    expect(patch.headers.get('If-Match')).toBe('3');
    await waitFor(() => expect(within(row).queryByRole('group', { name: 'Statement day of the month' })).toBeNull());
    expect(trackPortal).toHaveBeenCalledWith('statement_day_set', { source_before: 'default', to: 'day' });
    expect(within(row).getByRole('button', { name: /^Isracard •••• 4811/ })).toHaveFocus();
  });

  it('Escape closes the day and returns focus to the row', async () => {
    const { user } = portal();
    const row = await rowOf(/^Isracard •••• 4811/);
    const opener = within(row).getByRole('button', { name: /^Isracard •••• 4811/ });
    await user.click(opener);
    await within(row).findByRole('group', { name: 'Statement day of the month' });
    await user.keyboard('{Escape}');
    expect(within(row).queryByRole('group', { name: 'Statement day of the month' })).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('a row waiting to be confirmed opens that statement', async () => {
    const readId = 'b0000001-0000-4000-8000-000000000000';
    const { user, api } = portal({ accounts: [item(1, { state: 'TO_CONFIRM', readId })], routes: { [`GET /v1/bank-statements/reads/${readId}`]: () => ok({ id: readId, status: 'DONE', version: 1, rows: [] }) } });
    await user.click(await screen.findByRole('button', { name: 'Isracard •••• 4811, To review' }));
    await waitFor(() => expect(api.count(`GET /v1/bank-statements/reads/${readId}`)).toBeGreaterThan(0));
  });
});
