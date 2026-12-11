import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { StatementRead } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-793/794: Spent › Statements (review table, one Confirm, Undo) and Needs receipt. */

const READ = 'a0000000-0000-4000-8000-000000000001';
const E1 = 'e0000000-0000-4000-8000-000000000001';
const CAT = 'c0000000-0000-4000-8000-00000000000a';
const BASE = `/p/${ORG_A}/expenses`;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const suggestion = (over: object = {}) => ({ choice: 'EXPENSE', reason: null, categoryId: CAT, ...over });

function read(over: Partial<StatementRead> = {}): StatementRead {
  return {
    id: READ,
    status: 'DONE',
    version: 3,
    failReason: null,
    pagesTotal: 2,
    pagesDone: 2,
    expiresAt: '2026-12-10T00:00:00Z',
    createdAt: '2026-12-03T00:00:00Z',
    reading: {
      kind: 'card',
      accountTail: '4821',
      statementDate: '2026-12-02',
      currency: 'ILS',
      transactions: [
        { page: 1, date: '2026-11-03', description: 'SUPER-PHARM', category: null, amountMinor: '-4500', currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey: 'k1', suggestion: suggestion(), matches: [], choice: null },
        { page: 1, date: '2026-11-04', description: 'PAPER SHOP', category: null, amountMinor: '-900', currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey: 'k2', suggestion: { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: E1 } }, matches: [{ kind: 'expense', id: E1, score: 0.9, daysApart: 0, reasons: ['amount'], vendorMatch: 'similar', occurredOn: '2026-11-04', vendor: 'Paper' }], choice: null },
        { page: 1, date: '2026-11-05', description: 'ISRACARD', category: null, amountMinor: '-10000', currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey: 'k3', suggestion: { choice: 'SKIP', reason: 'cardTotal' }, matches: [], choice: null },
      ],
      unreadable: [{ page: 2, text: '12/11 ?? ??', reason: 'amount_unreadable' }],
      undecided: [{ page: 2, date: '2026-11-06', description: 'TRANSFER X', amountMinor: '7000', currency: 'ILS', rowKey: 'u1', suggestion: { choice: 'SKIP', reason: 'sign' }, matches: [], choice: null }],
      checks: [],
    },
    ...over,
  } as StatementRead;
}

/** MUT-1402: a Needs receipt page as the server answers it: the rows, and the real totals beside them. */
function needsPage(items: Array<{ currency: string }>, over: Record<string, unknown> = {}) {
  const tally = new Map<string, number>();
  items.forEach((i) => tally.set(i.currency, (tally.get(i.currency) ?? 0) + 1));
  const byCurrency = [...tally].map(([currency, count]) => ({ currency, count })).sort((a, b) => b.count - a.count);
  return { groups: items.length ? [{ statementMonth: '2026-11', items }] : [], needsInvoice: null, nextCursor: null, counts: { receipts: items.length, invoices: 0, byCurrency }, ...over };
}

function portal(path: string, world: { read?: StatementRead; list?: Handler; routes?: Record<string, Handler>; expenses?: 'read-write' | 'read'; closedThrough?: string } = {}) {
  let current = world.read ?? read();
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(me([profile({ writerOfRecord: null, owned: true, ...(world.closedThrough ? { closedThroughMonth: world.closedThrough } : {}), access: { payments: 'read-write', expenses: world.expenses ?? 'read-write', capture: 'read-write' } })])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [{ id: CAT, name: 'Groceries', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/expenses/needs-receipt': () => ok(needsPage([])),
    'GET /v1/bank-statements/reads': world.list ?? (() => ok({ items: [{ id: READ, status: current.status, failReason: null, pagesTotal: 2, pagesDone: 2, kind: 'card', accountTail: '4821', statementDate: '2026-12-02', rows: 4, expiresAt: '2026-12-10T00:00:00Z', createdAt: '2026-12-03T00:00:00Z' }] })),
    [`GET /v1/bank-statements/reads/${READ}`]: () => ok(current),
    ...world.routes,
  };
  const api = stubApi(routes);
  return { ...renderPortal(path), api, setRead: (r: StatementRead) => (current = r) };
}

describe('Spent › Statements (MUT-793)', () => {
  it('shows the Statements tab and the list only where the server has statements on', async () => {
    const on = portal(`${BASE}/statements`);
    expect(await screen.findByText(/4 rows to review/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Statements' })).toBeTruthy();
    expect(screen.getByText(/Card ••4821/)).toBeTruthy();
    on.unmount();
    portal(`${BASE}/groups`, { list: () => fail(404, 'NOT_FOUND') });
    await screen.findAllByRole('link', { name: 'Expenses' });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Statements' })).toBeNull());
  });

  it('refuses a file that is not a PDF by name, and sends nothing', async () => {
    const { api } = portal(`${BASE}/statements`);
    const input = await screen.findByTestId('statement-input');
    fireEvent.change(input, { target: { files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText("photo.jpg isn't a PDF")).toBeTruthy();
    expect(api.count('POST /v1/bank-statements/reads')).toBe(0);
  });

  it('sections the rows by suggestion, leads with To decide, and counts what Confirm will write', async () => {
    portal(`${BASE}/statements/${READ}`);
    const sections = await screen.findAllByRole('region');
    expect(sections.map((s) => s.getAttribute('data-section'))).toEqual(['decide', 'add', 'inBooks', 'skipped', 'unreadable']);
    expect(screen.getByTestId('statement-counts').textContent).toBe('1 expenses · 0 income · 1 linked · 2 skipped');
  });

  it('saves a changed choice per row with the read’s version, and Confirm writes once with an Idempotency-Key, then Undo', async () => {
    let saved: unknown = null;
    const { api, user } = portal(`${BASE}/statements/${READ}`, {
      routes: {
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body, headers }) => {
          saved = { body, ifMatch: headers.get('if-match') };
          return ok(read({ version: 4 }));
        },
        [`POST /v1/bank-statements/reads/${READ}/confirm`]: ({ headers }) => {
          expect(headers.get('idempotency-key')).toBeTruthy();
          return ok({ readId: READ, confirmId: 'c1', status: 'CONFIRMED', statementMonth: '2026-11', counts: { addedExpense: 1, addedIncome: 0, linked: 1, skipped: 2, duplicates: 0 } });
        },
        [`POST /v1/bank-statements/reads/${READ}/confirm/undo`]: () => ok(read({ status: 'REVIEW', version: 6 })),
      },
    });
    const decide = await screen.findByRole('region', { name: 'To decide' });
    const choice = within(decide).getByRole('combobox', { name: 'Choice' });
    await user.selectOptions(choice, 'INCOME');
    await waitFor(() => expect(saved).toBeTruthy());
    expect(saved).toEqual({ body: { choices: [{ rowKey: 'u1', choice: 'INCOME', sign: 'IN' }] }, ifMatch: '3' });
    expect(api.count('POST /v1/bank-statements/reads/' + READ + '/confirm')).toBe(0);

    await user.click(screen.getByTestId('statement-confirm'));
    const summary = await screen.findByTestId('statement-summary');
    expect(summary.textContent).toContain('1 expenses · 0 income · 1 linked · 2 skipped');
    await user.click(screen.getByTestId('statement-undo'));
    await waitFor(() => expect(screen.queryByTestId('statement-summary')).toBeNull());
    expect(api.count(`POST /v1/bank-statements/reads/${READ}/confirm/undo`)).toBe(1);
  });

  it('MUT-588: a row date saves as YYYY-MM-DD when focus leaves it, never as the text on screen', async () => {
    const bodies: unknown[] = [];
    const { user } = portal(`${BASE}/statements/${READ}`, {
      routes: {
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body }) => {
          bodies.push(body);
          return ok(read({ version: 4 }));
        },
      },
    });
    await screen.findByRole('region', { name: 'To decide' });
    const dates = screen.getAllByLabelText('Date') as HTMLInputElement[];
    const field = dates.find((input) => input.value === '2026-11-03')!;
    await user.click(field);
    await user.clear(field);
    await user.type(field, '10/11/2026');
    expect(bodies).toEqual([]); // typing alone saves nothing
    await user.tab();
    await user.click(document.body);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(JSON.stringify(bodies[0])).toContain('"occurredOn":"2026-11-10"');
    expect(JSON.stringify(bodies[0])).not.toContain('10/11/2026');
  });

  it('marks expense rows dated in a closed month, and a 409 PERIOD_CLOSED on Confirm shows the closed-month notice (MUT-1200)', async () => {
    const { user } = portal(`${BASE}/statements/${READ}`, {
      closedThrough: '2026-11',
      routes: { [`POST /v1/bank-statements/reads/${READ}/confirm`]: () => fail(409, 'PERIOD_CLOSED', { month: '2026-11', closedThrough: '2026-11' }) },
    });
    await screen.findByRole('region', { name: 'To decide' });
    // k1 (EXPENSE, 2026-11-03) is marked; the link and skip rows are not.
    expect(await screen.findAllByTestId('statement-row-closed')).toHaveLength(1);
    await user.click(screen.getByTestId('statement-confirm'));
    expect(await screen.findByTestId('closed-month-notice')).toBeTruthy();
  });

  it('an accountant reads the review and has no Confirm and no way to change a row', async () => {
    portal(`${BASE}/statements/${READ}`, { expenses: 'read' });
    const decide = await screen.findByRole('region', { name: 'To decide' });
    expect((within(decide).getByRole('combobox', { name: 'Choice' }) as HTMLSelectElement).disabled).toBe(true);
    expect(screen.queryByTestId('statement-confirm')).toBeNull();
  });
});

describe('Spent › Needs receipt (MUT-794)', () => {
  const expense = { id: E1, occurredOn: '2026-11-03', title: 'SUPER-PHARM', vendor: null, amount: '45.00', currency: 'ILS', categoryId: CAT };

  it('lists entries from a statement, marks one No receipt with Undo, and attaches to the existing entry', async () => {
    const waived: unknown[] = [];
    const { user } = portal(`${BASE}/needs-receipt`, {
      routes: {
        'GET /v1/expenses/needs-receipt': () => ok(needsPage([expense])),
        [`POST /v1/expenses/${E1}/receipt-waived`]: ({ body }) => {
          waived.push(body);
          return ok({ id: E1, receiptWaived: true, version: 2 });
        },
      },
    });
    const rows = await screen.findAllByTestId('needs-receipt-row');
    expect(rows).toHaveLength(1);
    await user.click(within(rows[0]!).getByRole('button', { name: 'No receipt' }));
    await waitFor(() => expect(waived).toEqual([{ waived: true }]));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(waived).toEqual([{ waived: true }, { waived: false }]));
  });

  it('MUT-1652 (D6): No receipt for this month marks the month in one call, and Undo takes the mark off those ids', async () => {
    const calls: Array<{ path: string; body: unknown }> = [];
    const { user } = portal(`${BASE}/needs-receipt`, {
      routes: {
        'GET /v1/expenses/needs-receipt': () => ok(needsPage([expense])),
        'POST /v1/expenses/needs-receipt/waive-month': ({ body }) => {
          calls.push({ path: 'waive-month', body });
          return ok({ ids: [E1] });
        },
        'POST /v1/expenses/needs-receipt/unwaive': ({ body }) => {
          calls.push({ path: 'unwaive', body });
          return ok({ ids: [E1] });
        },
      },
    });
    await user.click(await screen.findByTestId('needs-month-waive-2026-11'));
    await waitFor(() => expect(calls).toEqual([{ path: 'waive-month', body: { month: '2026-11' } }]));
    expect(await screen.findByText('1 marked No receipt')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls[1]).toEqual({ path: 'unwaive', body: { ids: [E1] } }));
  });

  it('MUT-1652: an accountant (read only) gets no month action', async () => {
    portal(`${BASE}/needs-receipt`, { expenses: 'read', routes: { 'GET /v1/expenses/needs-receipt': () => ok(needsPage([expense])) } });
    await screen.findAllByTestId('needs-receipt-row');
    expect(screen.queryByTestId('needs-month-waive-2026-11')).toBeNull();
  });

  it('shows the Home groups: Needs receipt with a count and no amounts, and Statement to review', async () => {
    portal(`/p/${ORG_A}`, {
      routes: { 'GET /v1/expenses/needs-receipt': () => ok(needsPage([expense])) },
    });
    const group = await screen.findByRole('region', { name: 'Needs receipt' });
    expect(within(group).getByText('SUPER-PHARM')).toBeTruthy();
    expect(group.textContent).not.toContain('45');
    expect(screen.getByRole('region', { name: /4 rows to review/ })).toBeTruthy();
  });
});

describe('Needs receipt counts per currency (MUT-1487, ADR-004)', () => {
  const item = (id: string, currency: string) => ({ id, occurredOn: '2026-11-03', title: `T-${id}`, vendor: null, amount: '45.00', currency, categoryId: CAT });
  const needsRoute = (items: ReturnType<typeof item>[]) => ({ 'GET /v1/expenses/needs-receipt': () => ok(needsPage(items)) });

  it('Home and the view show both counts for a profile with ILS and USD', async () => {
    portal(`/p/${ORG_A}`, { routes: needsRoute([item('a', 'ILS'), item('b', 'ILS'), item('c', 'ILS'), item('d', 'USD')]) });
    const group = await screen.findByRole('region', { name: 'Needs receipt' });
    expect(group.querySelector('.hp-home-count')!.textContent).toBe('3 ₪ · 1 $');
    expect(within(group).getByText('Need a receipt: 3 ₪ · 1 $')).toBeTruthy();
  });

  it('the Needs receipt tab badge shows both counts', async () => {
    portal(`${BASE}/needs-receipt`, { routes: needsRoute([item('a', 'ILS'), item('b', 'ILS'), item('c', 'ILS'), item('d', 'USD')]) });
    const tab = await screen.findByRole('tab', { name: /Needs receipt/ });
    expect(tab.textContent).toBe('Needs receipt3 ₪ · 1 $');
  });

  it('counts the server total, and lists the rows of a second page', async () => {
    const row = (id: string) => item(id, 'ILS');
    const counts = { receipts: 101, invoices: 0, byCurrency: [{ currency: 'ILS', count: 101 }] };
    portal(`${BASE}/needs-receipt`, {
      routes: {
        'GET /v1/expenses/needs-receipt': ({ url }) =>
          url.searchParams.get('cursor') === 'c1'
            ? ok(needsPage([row('last')], { counts }))
            : ok(needsPage(Array.from({ length: 100 }, (_, i) => row(`r${i}`)), { counts, nextCursor: 'c1' })),
      },
    });
    const tab = await screen.findByRole('tab', { name: /Needs receipt/ });
    expect(tab.textContent).toBe('Needs receipt101');
    expect(await screen.findByText('T-last')).toBeTruthy();
    expect(screen.getAllByTestId('needs-receipt-row')).toHaveLength(101);
  });

  it('a profile in one currency shows one count', async () => {
    portal(`${BASE}/needs-receipt`, { routes: needsRoute([item('a', 'ILS'), item('b', 'ILS')]) });
    const tab = await screen.findByRole('tab', { name: /Needs receipt/ });
    expect(tab.textContent).toBe('Needs receipt2');
  });
});

describe('Statements link their card or account (MUT-1473, rule 5)', () => {
  const unlinked = (accountSuggestion: StatementRead['accountSuggestion']) => read({ paymentAccountId: null, paymentAccount: null, accountSuggestion } as Partial<StatementRead>);

  it('names the card the statement prints, and Add creates it and links it in one call', async () => {
    const linked = read({ paymentAccountId: 'acc-1', paymentAccount: { id: 'acc-1', kind: 'CARD', tail: '4821', label: null }, accountSuggestion: null } as Partial<StatementRead>);
    const { api, user } = portal(`${BASE}/statements/${READ}`, {
      read: unlinked({ kind: 'CARD', tail: '4821' }),
      routes: {
        'GET /v1/payment-accounts': () => ok({ items: [] }),
        [`PATCH /v1/bank-statements/reads/${READ}`]: () => ok(linked),
      },
    });
    expect(await screen.findByText('•••• 4821')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.count(`PATCH /v1/bank-statements/reads/${READ}`)).toBe(1));
    expect(api.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ createAccount: { kind: 'CARD', tail: '4821' } });
  });

  it('asks Which card? when no digits were printed, and linking one sends its id', async () => {
    const card = { id: 'acc-1', kind: 'CARD', label: 'Isracard', tail: '4417', bankCode: null, currency: 'ILS', isDefault: true, archived: false, version: 1, createdAt: '', updatedAt: '' };
    const { api, user } = portal(`${BASE}/statements/${READ}`, {
      read: unlinked({ kind: 'CARD', tail: null }),
      routes: {
        'GET /v1/payment-accounts': () => ok({ items: [card] }),
        [`PATCH /v1/bank-statements/reads/${READ}`]: () => ok(read()),
      },
    });
    expect(await screen.findByText('Which card?')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: /Isracard/ }));
    await waitFor(() => expect(api.count(`PATCH /v1/bank-statements/reads/${READ}`)).toBe(1));
    expect(api.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ paymentAccountId: 'acc-1' });
  });
});
