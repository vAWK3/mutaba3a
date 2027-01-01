import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { StatementRead } from '../../api/client';
import { CUSTOMERS, PROJECTS, receivable } from './fixtures';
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
    'GET /v1/bank-statements/reads': world.list ?? (() => ok({ items: [{ id: READ, status: current.status, failReason: null, pagesTotal: 2, pagesDone: 2, kind: 'card', accountTail: '4821', statementDate: '2026-12-02', rows: 4, expiresAt: '2026-12-10T00:00:00Z', createdAt: '2026-12-03T00:00:00Z', paymentAccountId: null, periodFrom: null, periodTo: null, total: null, currency: null, hasFile: true }] })),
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
    const field = dates.find((input) => input.value === '03/11/2026')!;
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
    await user.click(within(rows[0]!).getByRole('button', { name: 'Without receipt' }));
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
    expect(await screen.findByText('1 marked Without receipt')).toBeTruthy();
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

  it('the Needs receipt tab shows one plain count across currencies (MUT-2150)', async () => {
    portal(`${BASE}/needs-receipt`, { routes: needsRoute([item('a', 'ILS'), item('b', 'ILS'), item('c', 'ILS'), item('d', 'USD')]) });
    const tab = await screen.findByRole('link', { name: /Needs receipt/ });
    expect(tab.textContent).toBe('Needs receipt4');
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
    const tab = await screen.findByRole('link', { name: /Needs receipt/ });
    expect(tab.textContent).toBe('Needs receipt101');
    expect(await screen.findByText('T-last')).toBeTruthy();
    expect(screen.getAllByTestId('needs-receipt-row')).toHaveLength(101);
  });

  it('a profile in one currency shows one count', async () => {
    portal(`${BASE}/needs-receipt`, { routes: needsRoute([item('a', 'ILS'), item('b', 'ILS')]) });
    const tab = await screen.findByRole('link', { name: /Needs receipt/ });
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

/** MUT-1359 (epic MUT-1369, ADR-504): choose a profile per row in the review. */
describe('a profile per row (MUT-1359)', () => {
  const B = '22222222-2222-4222-8222-222222222222';
  const TARGETS = [
    { id: ORG_A, name: 'Studio A' },
    { id: B, name: 'Studio B' },
  ];
  /** The read with the profiles a row may go to; `suggestedFor` marks one row with the profile its vendor was filed in. */
  function split(over: { suggestedFor?: string; movedTo?: Record<string, string> } = {}): StatementRead {
    const base = read();
    const reading = base.reading!;
    const withProfile = <T extends { rowKey: string; choice: unknown; suggestedProfileId?: string | null }>(row: T): T => ({
      ...row,
      suggestedProfileId: over.suggestedFor === row.rowKey ? B : null,
      choice: over.movedTo?.[row.rowKey]
        ? { choice: null, categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null, targetProfileId: over.movedTo[row.rowKey], updatedAt: '2026-12-11T10:00:00Z' }
        : row.choice,
    });
    return { ...base, targets: TARGETS, reading: { ...reading, transactions: reading.transactions.map(withProfile), undecided: reading.undecided.map(withProfile) } } as unknown as StatementRead;
  }

  it('with one profile to write in, the review looks exactly as today: no profile picker, no bulk move', async () => {
    const { user } = portal(`${BASE}/statements/${READ}`, { read: { ...read(), targets: [TARGETS[0]!] } as StatementRead });
    await screen.findByRole('region', { name: 'To decide' });
    expect(screen.queryByRole('combobox', { name: 'Profile' })).toBeNull();
    const add = screen.getByRole('region', { name: 'To add' });
    await user.click(within(add).getAllByRole('checkbox')[0]!);
    expect(screen.queryByRole('combobox', { name: 'Move to profile' })).toBeNull();
  });

  it('shows a picker on each row with two or more profiles, and choosing one sends only the profile with the read’s version', async () => {
    let saved: unknown = null;
    const { user } = portal(`${BASE}/statements/${READ}`, {
      read: split(),
      routes: {
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body, headers }) => {
          saved = { body, ifMatch: headers.get('if-match') };
          return ok(split({ movedTo: { k1: B } }));
        },
      },
    });
    const add = await screen.findByRole('region', { name: 'To add' });
    const picker = within(add).getByRole('combobox', { name: 'Profile' });
    expect((picker as HTMLSelectElement).value).toBe(ORG_A);
    await user.selectOptions(picker, B);
    await waitFor(() => expect(saved).toBeTruthy());
    expect(saved).toEqual({ body: { choices: [{ rowKey: 'k1', targetProfileId: B }] }, ifMatch: '3' });
  });

  it('offers the suggested profile in one tap, and the footer then counts per profile', async () => {
    let saved: unknown = null;
    const { user } = portal(`${BASE}/statements/${READ}`, {
      read: split({ suggestedFor: 'k1' }),
      routes: {
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body }) => {
          saved = body;
          return ok(split({ movedTo: { k1: B } }));
        },
      },
    });
    await user.click(await screen.findByTestId('statement-suggested-profile'));
    await waitFor(() => expect(saved).toEqual({ choices: [{ rowKey: 'k1', targetProfileId: B }] }));
    const counts = await screen.findAllByTestId('statement-profile-counts');
    expect(counts.map((c) => c.textContent)).toEqual(['Studio A 0 expenses · 0 income · 1 linked · 2 skipped', ' · Studio B 1 expenses · 0 income · 0 linked · 0 skipped']);
  });

  it('MUT-2768: says why a profile was suggested, and names the one a found row is already in', async () => {
    const found = split({ suggestedFor: 'k1' });
    const [first, second] = found.reading!.transactions;
    first!.suggestedProfile = { id: B, reason: 'last', count: 3, number: null, sure: true };
    Object.assign(second!, { profileId: B, suggestedProfileId: B, suggestedProfile: { id: B, reason: 'alreadyIn', count: null, number: null, sure: true } });
    portal(`${BASE}/statements/${READ}`, { read: found });
    await screen.findByTestId('statement-suggested-profile');
    expect(screen.getAllByTestId('statement-profile-why').map((e) => e.textContent).sort()).toEqual(['Already in Studio B', 'Same as last 3 charges']);
  });

  it('moves every selected row with the bulk bar', async () => {
    let saved: { choices: unknown[] } | null = null;
    const { user } = portal(`${BASE}/statements/${READ}`, {
      read: split(),
      routes: {
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body }) => {
          saved = body as { choices: unknown[] };
          return ok(split({ movedTo: { k1: B, k2: B } }));
        },
      },
    });
    const add = await screen.findByRole('region', { name: 'To add' });
    await user.click(within(add).getAllByRole('checkbox')[0]!);
    const inBooks = screen.getByRole('region', { name: 'Already in your books' });
    await user.click(within(inBooks).getAllByRole('checkbox')[0]!);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Move to profile' }), B);
    await waitFor(() => expect(saved).toBeTruthy());
    expect(saved!.choices).toEqual([{ rowKey: 'k1', targetProfileId: B }, { rowKey: 'k2', targetProfileId: B }]);
  });

  it('keeps a row’s profile when its category changes (a choice replaces the stored one whole)', async () => {
    let saved: unknown = null;
    const { user } = portal(`${BASE}/statements/${READ}`, {
      read: (() => {
        const moved = split({ movedTo: { k1: B } });
        moved.reading!.transactions[0]!.choice = { ...moved.reading!.transactions[0]!.choice!, choice: 'EXPENSE' };
        return moved;
      })(),
      routes: {
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body }) => {
          saved = body;
          return ok(split());
        },
      },
    });
    const add = await screen.findByRole('region', { name: 'To add' });
    // The row goes to B, so its categories are B's own list, read after the review opens.
    await within(add).findByRole('option', { name: 'Groceries' });
    await user.selectOptions(within(add).getByRole('combobox', { name: 'Category' }), CAT);
    await waitFor(() => expect(saved).toEqual({ choices: [{ rowKey: 'k1', choice: 'EXPENSE', targetProfileId: B, categoryId: CAT }] }));
  });

  it('the summary names each profile with its counts, and links Needs receipt for each that got expenses', async () => {
    const { user } = portal(`${BASE}/statements/${READ}`, {
      read: split({ movedTo: { k1: B } }),
      routes: {
        [`POST /v1/bank-statements/reads/${READ}/confirm`]: () =>
          ok({
            readId: READ, confirmId: 'c1', status: 'CONFIRMED', statementMonth: '2026-11',
            counts: { addedExpense: 1, addedIncome: 0, linked: 1, skipped: 2, duplicates: 0, profiles: [{ profileId: ORG_A, addedExpense: 0, addedIncome: 0, linked: 1, skipped: 2 }, { profileId: B, addedExpense: 1, addedIncome: 0, linked: 0, skipped: 0 }] },
          }),
      },
    });
    await user.click(await screen.findByTestId('statement-confirm'));
    const lines = await screen.findAllByTestId('statement-summary-profile');
    expect(lines.map((l) => l.textContent)).toEqual(['Studio A · 0 expenses · 0 income · 1 linked · 2 skipped', 'Studio B · 1 expenses · 0 income · 0 linked · 0 skipped']);
  });
});

describe('AI marks on a statement review (MUT-1829, ADR-536)', () => {
  const CAT2 = 'c0000000-0000-4000-8000-00000000000b';
  const withAi = (over: Partial<StatementRead> = {}) => {
    const base = read();
    const tx = base.reading!.transactions;
    tx[0] = { ...tx[0], description: 'PAYPAL *ADOBE 4029357733', suggestion: suggestion({ vendor: 'Adobe', ai: ['vendor', 'category'] }) } as never;
    tx[1] = { ...tx[1], suggestion: { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: E1 }, ai: ['link'] } } as never;
    return { ...base, ...over } as StatementRead;
  };
  const categories = () => ({ items: [CAT, CAT2].map((id, i) => ({ id, name: i ? 'Software' : 'Groceries', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' })) });

  it('shows the clean vendor under the bank text, with a Check mark on the AI vendor, category and linked entry', async () => {
    portal(`${BASE}/statements/${READ}`, { read: withAi() });
    const vendor = await screen.findByTestId('statement-vendor');
    expect(vendor.textContent).toContain('Adobe');
    expect(within(vendor).getByText('Check')).toBeTruthy();
    const add = screen.getByRole('region', { name: 'To add' });
    expect(within(add).getAllByText('Check')).toHaveLength(2);
    const inBooks = screen.getByRole('region', { name: 'Already in your books' });
    expect(within(inBooks).getAllByText('Check')).toHaveLength(1);
  });

  it('changing the category takes its mark off and keeps the vendor’s', async () => {
    const { user, setRead } = portal(`${BASE}/statements/${READ}`, {
      read: withAi(),
      routes: {
        'GET /v1/expense-categories': () => ok(categories()),
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: () => {
          const next = withAi({ version: 4 });
          next.reading!.transactions[0].choice = { choice: 'EXPENSE', categoryId: CAT2, customerId: null, link: null, description: null, occurredOn: null, sign: null, targetProfileId: null, updatedAt: '2026-12-03T00:00:00Z' };
          setRead(next);
          return ok(next);
        },
      },
    });
    const add = await screen.findByRole('region', { name: 'To add' });
    expect(within(add).getAllByText('Check')).toHaveLength(2);
    await waitFor(() => expect(within(add).getByRole('option', { name: 'Software' })).toBeTruthy());
    await user.selectOptions(within(add).getByRole('combobox', { name: 'Category' }), CAT2);
    await waitFor(() => expect(within(add).getAllByText('Check')).toHaveLength(1));
    expect(within(screen.getByTestId('statement-vendor')).getByText('Check')).toBeTruthy();
  });

  it('a description the person wrote replaces the AI’s vendor line (Confirm writes theirs)', async () => {
    const read1 = withAi();
    read1.reading!.transactions[0].choice = { choice: 'EXPENSE', categoryId: CAT, customerId: null, link: null, description: 'Adobe CC yearly', occurredOn: null, sign: null, targetProfileId: null, updatedAt: '2026-12-03T00:00:00Z' };
    portal(`${BASE}/statements/${READ}`, { read: read1 });
    await screen.findByRole('region', { name: 'To add' });
    expect(screen.queryByTestId('statement-vendor')).toBeNull();
  });

  it('without ai and vendor the review has no marks and no vendor line', async () => {
    portal(`${BASE}/statements/${READ}`);
    await screen.findByRole('region', { name: 'To add' });
    expect(screen.queryByText('Check')).toBeNull();
    expect(screen.queryByTestId('statement-vendor')).toBeNull();
  });
});

describe('a row linked to a To-review receipt (MUT-1831)', () => {
  const R1 = 'f0000000-0000-4000-8000-000000000001';
  const withReceipt = (): StatementRead => {
    const base = read();
    const tx = base.reading!.transactions;
    tx[1] = {
      ...tx[1],
      suggestion: { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: E1 } },
      matches: [tx[1].matches[0], { kind: 'receipt', id: R1, score: 0.8, daysApart: 1, reasons: ['amount'], vendorMatch: 'unknown', occurredOn: '2026-11-03', vendor: 'Paper' }],
    } as never;
    return base;
  };

  it('shows the receipt as “Receipt · date”, and choosing it sends a receipt link', async () => {
    let sent: unknown = null;
    const { user } = portal(`${BASE}/statements/${READ}`, {
      read: withReceipt(),
      routes: {
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: (req) => {
          sent = req.body;
          return ok(withReceipt());
        },
      },
    });
    const inBooks = await screen.findByRole('region', { name: 'Already in your books' });
    const entry = within(inBooks).getByRole('combobox', { name: 'Entry' });
    expect(within(entry).getByRole('option', { name: /^Receipt · / })).toBeTruthy();
    await user.selectOptions(entry, R1);
    await waitFor(() => expect(sent).toMatchObject({ choices: [{ rowKey: 'k2', choice: 'LINK', linkTo: { kind: 'receipt', id: R1 } }] }));
  });
});

describe('money in that is a payment already recorded (MUT-2558)', () => {
  const P1 = 'a1000000-0000-4000-8000-000000000001';
  const P2 = 'a1000000-0000-4000-8000-000000000002';
  const pay = (id: string, vendor: string | null, occurredOn: string) => ({ kind: 'payment', id, score: 1, daysApart: 0, reasons: ['amount'], vendorMatch: 'unknown', occurredOn, vendor });
  const row = (over: object) => ({ page: 1, date: '2026-11-05', description: 'DEPOSIT', category: null, amountMinor: '120000', currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey: 'in1', suggestion: { choice: 'INCOME', reason: null }, matches: [], choice: null, ...over });
  const withRows = (rows: object[], over: Partial<StatementRead> = {}): StatementRead => ({ ...read(over), reading: { ...read().reading!, transactions: rows, unreadable: [], undecided: [] } }) as StatementRead;

  it('several fit: the row waits in To decide with the payments listed, and choosing one links it', async () => {
    let sent: unknown = null;
    const waiting = withRows([row({ suggestion: { choice: 'SKIP', reason: 'choose' }, matches: [pay(P1, 'Acme', '2026-11-04'), pay(P2, null, '2026-11-05')] })]);
    const { user } = portal(`${BASE}/statements/${READ}`, { read: waiting, routes: { [`PUT /v1/bank-statements/reads/${READ}/choices`]: (req) => ((sent = req.body), ok(waiting)) } });
    const decide = await screen.findByRole('region', { name: 'To decide' });
    expect(within(decide).getByText('Which payment?')).toBeTruthy();
    const entry = within(decide).getByRole<HTMLSelectElement>('combobox', { name: 'Entry' });
    expect(entry.value).toBe('');
    expect(within(entry).getAllByRole('option').map((o) => o.textContent)).toEqual(['Link to existing', expect.stringMatching(/^Acme · /), expect.stringMatching(/^No client · /)]);
    await user.selectOptions(entry, P2);
    await waitFor(() => expect(sent).toEqual({ choices: [{ rowKey: 'in1', choice: 'LINK', linkTo: { kind: 'payment', id: P2 } }] }));
  });

  it('MUT-2763: a row short of what is owed records the payment, and Confirm waits until the row is linked to it', async () => {
    const C1 = CUSTOMERS[0].id;
    const R = 'b1111111-1111-4111-8111-111111111111';
    const inRow = { amountMinor: '369930', suggestion: { choice: 'INCOME', reason: null, customerId: C1 } };
    const linked = withRows([row({ ...inRow, choice: { choice: 'LINK', categoryId: null, customerId: null, link: { kind: 'payment', id: P1 }, description: null, occurredOn: null, sign: null, targetProfileId: null, updatedAt: '' }, matches: [pay(P1, 'Acme', '2026-11-05')] })], { version: 4 });
    const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, income: { received: true, owed: true, customer: 'optional' }, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } })]);
    person.user.features = ['withholding_tax'];
    const puts: unknown[] = [];
    let settled = false;
    const { api, user } = portal(`${BASE}/statements/${READ}`, {
      read: withRows([row(inRow)]),
      routes: {
        'GET /v1/me': () => ok(person),
        'GET /v1/customers': () => ok({ items: CUSTOMERS, nextCursor: null }),
        'GET /v1/receivables': ({ url }) => ok({ items: !settled && url.searchParams.get('origin') === 'ADJUSTMENT' ? [{ ...receivable(R, C1, PROJECTS[0].id, '3894.00', 'DUE', '2026-12-30'), origin: 'ADJUSTMENT' }] : [], nextCursor: null }),
        [`POST /v1/receivables/${R}/settle`]: () => ((settled = true), ok({ receivable: {}, payment: { id: P1 } })),
        [`PUT /v1/bank-statements/reads/${READ}/choices`]: ({ body }) => (puts.push(body), puts.length === 1 ? fail(503, 'UNAVAILABLE') : ok(linked)),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Withheld at source' }));
    const again = await screen.findByRole('button', { name: 'Link to existing' });
    expect(screen.getByTestId('statement-confirm')).toBeDisabled();
    await user.click(again);
    await waitFor(() => expect(screen.getByTestId('statement-confirm')).toBeEnabled());
    expect(puts.at(-1)).toEqual({ choices: [{ rowKey: 'in1', choice: 'LINK', linkTo: { kind: 'payment', id: P1 } }] });
    expect(api.count(`POST /v1/receivables/${R}/settle`)).toBe(1);
  });

  it('MUT-2763: an answer that got no reply holds Confirm until it is sent again', async () => {
    const C1 = CUSTOMERS[0].id;
    const R = 'b1111111-1111-4111-8111-111111111111';
    const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, income: { received: true, owed: true, customer: 'optional' }, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } })]);
    person.user.features = ['withholding_tax'];
    const { api, user } = portal(`${BASE}/statements/${READ}`, {
      read: withRows([row({ amountMinor: '369930', suggestion: { choice: 'INCOME', reason: null, customerId: C1 } })]),
      routes: {
        'GET /v1/me': () => ok(person),
        'GET /v1/customers': () => ok({ items: CUSTOMERS, nextCursor: null }),
        'GET /v1/receivables': ({ url }) => ok({ items: url.searchParams.get('origin') === 'ADJUSTMENT' ? [{ ...receivable(R, C1, PROJECTS[0].id, '3894.00', 'DUE', '2026-12-30'), origin: 'ADJUSTMENT' }] : [], nextCursor: null }),
        [`POST /v1/receivables/${R}/settle`]: () => fail(503, 'UNAVAILABLE'),
      },
    });
    const withheld = await screen.findByRole('button', { name: 'Withheld at source' });
    expect(screen.getByRole('textbox', { name: 'Description' })).toBeTruthy();
    await user.click(withheld);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Still to collect' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Withheld at source' })).toBeEnabled();
    expect(screen.getByTestId('statement-confirm')).toBeDisabled();
    // Saved again as Income it would count as decided after that payment, and be written beside it.
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();
    screen.getAllByRole('checkbox', { name: 'Select row' })[0]!.focus();
    await user.keyboard('i');
    expect(api.count(`PUT /v1/bank-statements/reads/${READ}/choices`)).toBe(0);
  });

  it('a probable duplicate says so with its month, and a refund names its expense', async () => {
    portal(`${BASE}/statements/${READ}`, {
      read: withRows([
        row({ suggestion: { choice: 'SKIP', reason: 'dup', statementMonth: '2026-10', probable: true } }),
        row({ rowKey: 'in2', description: 'LMORE', suggestion: { choice: 'EXPENSE', reason: 'refund', refundOf: { kind: 'expense', id: E1 } }, matches: [{ ...pay(E1, 'Lamps & More', '2026-11-04'), kind: 'expense' }] }),
      ]),
    });
    expect(within(await screen.findByRole('region', { name: 'To decide' })).getByText('Probably added from October\'s statement')).toBeTruthy();
    expect(screen.getByTestId('statement-refunded-expense').textContent).toContain('Lamps & More');
  });

  it('a refused Confirm reads the rows again, and the next one is a new request', async () => {
    const keys: Array<string | null> = [];
    const { api, user } = portal(`${BASE}/statements/${READ}`, { routes: { [`POST /v1/bank-statements/reads/${READ}/confirm`]: ({ headers }) => (keys.push(headers.get('idempotency-key')), fail(422, 'VALIDATION_FAILED', { reason: 'LINK_TARGET_NOT_FOUND' })) } });
    await screen.findByTestId('statement-confirm');
    const before = api.count(`GET /v1/bank-statements/reads/${READ}`);
    await user.click(screen.getByTestId('statement-confirm'));
    await waitFor(() => expect(api.count(`GET /v1/bank-statements/reads/${READ}`)).toBeGreaterThan(before));
    await user.click(screen.getByTestId('statement-confirm'));
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('a confirmed statement shows the payment of each money-in row', async () => {
    const payment = (over: object) => ({ id: P1, linked: true, receivedOn: '2026-11-04', customerName: 'Acme', reversed: false, ...over });
    portal(`${BASE}/statements/${READ}`, {
      read: withRows([row({ payment: payment({}) }), row({ rowKey: 'in2', payment: payment({ id: P2, linked: false, customerName: null }) }), row({ rowKey: 'in3', payment: payment({ reversed: true }) }), row({ rowKey: 'in4', payment: null })], { status: 'CONFIRMED' }),
    });
    const cells = (await screen.findAllByTestId('statement-row-payment')).map((c) => c.textContent);
    expect(cells).toEqual([expect.stringMatching(/^Acme · .*Already in your books$/), expect.stringMatching(/^No client · .*Income$/), expect.stringMatching(/Reversed$/)]);
  });
});
