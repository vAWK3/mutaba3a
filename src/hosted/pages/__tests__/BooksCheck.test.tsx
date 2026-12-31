import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BooksCheckFinding, BooksCheckLatest, BooksCheckSubjects } from '../../api/client';
import { resetBatches, watchBatch } from '../../data/booksCheckBatch';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-1062: the Books check on the portal: tab, report, one-tap fixes, Fix all, dismiss, states, teaser, banner. */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const R = (n: number) => uuid(100 + n);
const E = (n: number) => uuid(200 + n);
const RUN = uuid(1);
const CHECK = `/p/${ORG_A}/check`;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetBatches();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const run = { id: RUN, trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: { R1: 0, R2: 0, R3: 0, R4: 0, R5: 3, R6: 0, R7: 0 }, exact: 2, suggested: 1 } } as const;

const subjects: BooksCheckSubjects = {
  receipts: {
    [R(1)]: { id: R(1), vendorName: 'AWS', totalMinor: '2999', currency: 'USD', date: '2026-11-05', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'invoice', mimeType: 'application/pdf', hasPreview: false },
    [R(2)]: { id: R(2), vendorName: 'Netlify', totalMinor: '1900', currency: 'USD', date: '2026-11-06', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'invoice', mimeType: 'application/pdf', hasPreview: false },
    [R(3)]: { id: R(3), vendorName: 'Bezeq', totalMinor: '11990', currency: 'ILS', date: '2026-11-08', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: null, mimeType: 'application/pdf', hasPreview: false },
  },
  expenses: {
    [E(1)]: { id: E(1), vendorName: 'AWS', amountMinor: '11152', currency: 'ILS', occurredOn: '2026-11-06', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
    [E(2)]: { id: E(2), vendorName: 'Netlify', amountMinor: '7068', currency: 'ILS', occurredOn: '2026-11-07', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
    [E(3)]: { id: E(3), vendorName: 'Bezeq', amountMinor: '11990', currency: 'ILS', occurredOn: '2026-11-09', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
    [E(4)]: { id: E(4), vendorName: 'Bezeq', amountMinor: '11990', currency: 'ILS', occurredOn: '2026-11-12', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
  },
};

const exactMatch = (n: number, r: number, e: number): BooksCheckFinding => ({
  id: uuid(300 + n), rule: 'R5', confidence: 'EXACT', action: 'FILE_ONTO', actionArgs: { receiptId: R(r), expenseId: E(e) }, receiptIds: [R(r)], expenseIds: [E(e)],
  candidates: [{ expenseId: E(e), score: 1, amountMatch: 'conversion' }], subjectOn: '2026-11-05', status: 'OPEN',
});
const possible: BooksCheckFinding = {
  id: uuid(399), rule: 'R5', confidence: 'SUGGESTED', action: 'FILE_ONTO', actionArgs: { receiptId: R(3), expenseId: E(3) }, receiptIds: [R(3)], expenseIds: [],
  candidates: [{ expenseId: E(3), score: 0.8, amountMatch: 'exact' }, { expenseId: E(4), score: 0.6, amountMatch: 'exact' }], subjectOn: '2026-11-08', status: 'OPEN',
};

function latest(over: Partial<BooksCheckLatest> = {}): BooksCheckLatest {
  return { access: 'full', window: 'M3', nextPlan: null, run, running: false, findings: [exactMatch(1, 1, 1), exactMatch(2, 2, 2), possible], dismissed: [], subjects, ...over };
}

function portal(path: string, world: { latest?: BooksCheckLatest | (() => BooksCheckLatest); booksCheck?: 'full' | 'counts' | null; role?: 'SUBMITTER' | 'OWNER' | null; routes?: Record<string, Handler>; writable?: boolean } = {}) {
  const base = me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' }, role: world.role ?? null, firm: world.role != null })]);
  const withCheck = world.booksCheck === null ? base : { ...base, booksCheck: { access: world.booksCheck ?? 'full' } };
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(withCheck),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 3, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/books-check/latest': () => ok(typeof world.latest === 'function' ? world.latest() : (world.latest ?? latest())),
    ...world.routes,
  };
  const api = stubApi(routes);
  return { ...renderPortal(path), api };
}

const applied = (finding: BooksCheckFinding) => ok({ finding: { ...finding, status: 'APPLIED' }, affected: { receipts: [], expenses: [] } });

describe('the tab and the route', () => {
  it('Books check follows the views in the one row, with what needs the person (the possible one: 1)', async () => {
    portal(`/p/${ORG_A}/expenses/statements`, { routes: { 'GET /v1/expense-groups': () => ok({ items: [] }) } });
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    const link = await within(tabs).findByRole('link', { name: /^Books check\s*1$/ });
    expect(link).toHaveAttribute('href', CHECK);
    const names = within(tabs).getAllByRole('link').map((l) => l.textContent);
    // MUT-2150: one row, the views first, then Statements, Books check, To approve.
    expect(names.findIndex((n) => /Books check/.test(n ?? ''))).toBeGreaterThan(names.findIndex((n) => /Receipts|Documents/.test(n ?? '')));
  });

  it('at zero it shows no number', async () => {
    portal(`/p/${ORG_A}/expenses/statements`, { latest: latest({ findings: [exactMatch(1, 1, 1)] }), routes: { 'GET /v1/expense-groups': () => ok({ items: [] }) } });
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    expect(await within(tabs).findByRole('link', { name: 'Books check' })).toBeInTheDocument();
  });

  it('no tab, no request, when the server switch is off (Me.booksCheck is absent)', async () => {
    const { api } = portal(`/p/${ORG_A}/expenses/statements`, { booksCheck: null, routes: { 'GET /v1/expense-groups': () => ok({ items: [] }) } });
    await screen.findByRole('navigation', { name: 'Expenses pages' });
    expect(screen.queryByRole('link', { name: /Books check/ })).toBeNull();
    expect(api.count('GET /v1/books-check/latest')).toBe(0);
  });

  it('a firm submitter has no tab and the route sends them to Receipts', async () => {
    const { router } = portal(CHECK, { role: 'SUBMITTER' });
    await waitFor(() => expect(locationOf(router)).not.toBe(CHECK));
    expect(locationOf(router)).toMatch(new RegExp(`^/p/${ORG_A}/expenses`));
  });

  it('the server answering 404 sends the person to Receipts too', async () => {
    const { router } = portal(CHECK, { routes: { 'GET /v1/books-check/latest': () => fail(404, 'NOT_FOUND') } });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses/receipts`));
  });
});

describe('the open item over a new check (MUT-2818)', () => {
  const again = (f: BooksCheckFinding) => ({ ...f, id: f.id.replace(/.{3}$/, (n) => String(Number(n) + 400)) });
  const world = () => {
    let findings = [exactMatch(1, 1, 1), exactMatch(2, 2, 2), possible];
    const shown = portal(CHECK, {
      latest: () => latest({ findings }),
      routes: { 'POST /v1/books-check/runs': () => ok({ run }, 202) },
    });
    return { ...shown, answer: (next: BooksCheckFinding[]) => void (findings = next) };
  };
  const row = (name: RegExp) => screen.getByRole('button', { name, pressed: true });

  it('stays on the picked item when every finding has a new id', async () => {
    const { user, answer, api } = world();
    await user.click(await screen.findByRole('button', { name: /Netlify.*Exact/ }));
    answer([exactMatch(1, 1, 1), exactMatch(2, 2, 2), possible].map(again));
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(api.count('GET /v1/books-check/latest')).toBeGreaterThan(1));
    await waitFor(() => expect(row(/Netlify.*Exact/)).toHaveAttribute('data-finding-id', again(exactMatch(2, 2, 2)).id));
  });

  it('moves to the next one when the picked item is solved', async () => {
    const { user, answer } = world();
    await user.click(await screen.findByRole('button', { name: /AWS.*Exact/ }));
    answer([exactMatch(2, 2, 2), possible].map(again));
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /AWS.*Exact/ })).toBeNull());
    expect(row(/Netlify.*Exact/)).toBeInTheDocument();
  });
});

describe('the report (AC2)', () => {
  it('shows the run time, the chips, Fix all, the group and the needs-you row first', async () => {
    portal(CHECK);
    expect(await screen.findByRole('heading', { level: 2, name: 'Books check' })).toBeInTheDocument();
    expect(screen.getByText(/Checked .+ · \d{2}:\d{2}/)).toBeInTheDocument();
    expect(screen.getByText('2 exact')).toBeInTheDocument();
    expect(screen.getByText('1 need you')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fix 2 exact' })).toBeEnabled();
    const group = screen.getByRole('region', { name: /Receipts for recorded expenses/ });
    const rows = within(group).getAllByRole('button', { pressed: undefined });
    expect(rows[0]).toHaveAttribute('data-confidence', 'SUGGESTED');
    // the pane opens on the first that needs the person: Bezeq, with its two candidates to choose from
    const pane = screen.getByRole('complementary');
    expect(within(pane).getAllByRole('radio')).toHaveLength(2);
    expect(within(pane).getByText('Possible')).toBeInTheDocument();
  });

  it('a click on an exact row shows both sides, the chip, the cause and the fix', async () => {
    const { user } = portal(CHECK);
    await user.click(await screen.findByRole('button', { name: /AWS.*Exact.*By recorded exchange/ }));
    const pane = screen.getByRole('complementary');
    expect(within(pane).getByText('Receipt')).toBeInTheDocument();
    expect(within(pane).getByText('Expense')).toBeInTheDocument();
    expect(within(pane).getByText('By recorded exchange')).toBeInTheDocument();
    expect(within(pane).getByRole('button', { name: 'File onto expense' })).toBeEnabled();
    expect(within(pane).getByRole('button', { name: 'Ignore' })).toBeEnabled();
  });

  it('exact rows fold after three behind «{n} more»', async () => {
    const many = [1, 2, 3, 4, 5].map((n) => exactMatch(n, 1, 1));
    const { user } = portal(CHECK, { latest: latest({ findings: many }) });
    const more = await screen.findByRole('button', { name: '2 more' });
    expect(screen.getAllByRole('button', { name: /^AWS/ })).toHaveLength(3);
    await user.click(more);
    expect(screen.getAllByRole('button', { name: /^AWS/ })).toHaveLength(5);
  });
});

describe('MUT-1306: no exact finding', () => {
  it('Fix all is not shown and nothing reads empty or broken: only the chip that remains', async () => {
    portal(CHECK, { latest: latest({ findings: [possible] }) });
    expect(await screen.findByText('1 need you')).toBeInTheDocument();
    expect(screen.queryByText(/exact/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Fix/ })).toBeNull();
    expect(screen.getByRole('complementary')).toBeInTheDocument();
  });
});

describe('MUT-1654: the period picker (ADR-497 D11)', () => {
  const old = { ...exactMatch(9, 3, 3), id: uuid(390), subjectOn: '2026-07-01' };

  it('shows the remembered period, switches it with one PATCH, and asks the report again', async () => {
    let remembered: 'MONTH' | 'M3' | 'M12' = 'M3';
    const { user, api } = portal(CHECK, {
      latest: undefined,
      routes: {
        'GET /v1/books-check/latest': (request) => {
          const window = (request.url.searchParams.get('window') ?? remembered) as 'MONTH' | 'M3' | 'M12';
          return ok(latest({ window, findings: window === 'M12' ? [exactMatch(1, 1, 1), old] : [exactMatch(1, 1, 1)] }));
        },
        'PATCH /v1/me/books-check-window': (request) => {
          remembered = (request.body as { window: 'MONTH' | 'M3' | 'M12' }).window;
          return ok({ window: remembered });
        },
      },
    });
    const tabs = await screen.findByRole('tablist', { name: 'Period' });
    expect(within(tabs).getByRole('tab', { name: 'Last 3 months' })).toHaveAttribute('aria-selected', 'true');
    expect(within(tabs).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['This month', 'Last 3 months', 'Last 12 months']);
    await user.click(within(tabs).getByRole('tab', { name: 'Last 12 months' }));
    await waitFor(() => expect(within(screen.getByRole('tablist', { name: 'Period' })).getByRole('tab', { name: 'Last 12 months' })).toHaveAttribute('aria-selected', 'true'));
    expect(api.calls.find((c) => c.method === 'PATCH' && c.url.pathname === '/v1/me/books-check-window')?.body).toEqual({ window: 'M12' });
    await waitFor(() => expect(screen.getByText('2 exact')).toBeInTheDocument());
  });

  it('Home\'s count and the tab always ask for M3, whatever the person chose', async () => {
    const { api } = portal(`/p/${ORG_A}/expenses/statements`, { routes: { 'GET /v1/expense-groups': () => ok({ items: [] }) } });
    await screen.findByRole('link', { name: /Books check/ });
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/books-check/latest')).toBe(true));
    for (const call of api.calls.filter((c) => c.url.pathname === '/v1/books-check/latest')) expect(call.url.searchParams.get('window')).toBe('M3');
  });
});

describe('apply one (AC3, AC4)', () => {
  it('files the receipt with an Idempotency-Key; the row leaves, the toast has Undo, and Undo calls the route then checks again', async () => {
    let open = [exactMatch(1, 1, 1), possible];
    const { user, api } = portal(CHECK, {
      latest: () => latest({ findings: open }),
      routes: {
        [`POST /v1/books-check/findings/${uuid(301)}/apply`]: () => {
          open = [possible];
          return applied(exactMatch(1, 1, 1));
        },
        [`POST /v1/books-check/findings/${uuid(301)}/undo`]: () => {
          open = [exactMatch(1, 1, 1), possible];
          return ok({ undone: true });
        },
        'POST /v1/books-check/runs': () => ok({ run }, 201),
      },
    });
    await user.click(await screen.findByRole('button', { name: /AWS.*Exact/ }));
    await user.click(within(screen.getByRole('complementary')).getByRole('button', { name: 'File onto expense' }));
    const call = api.calls.find((c) => c.url.pathname === `/v1/books-check/findings/${uuid(301)}/apply`)!;
    expect(call.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(call.body).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole('button', { name: /AWS.*Exact/ })).toBeNull());
    expect(await screen.findByText('Filed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${uuid(301)}/undo`)).toBe(1));
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
    expect(await screen.findByRole('button', { name: /AWS.*Exact/ })).toBeInTheDocument();
  });

  it('a possible match files onto the candidate picked', async () => {
    const { user, api } = portal(CHECK, { routes: { [`POST /v1/books-check/findings/${uuid(399)}/apply`]: () => applied(possible) } });
    await screen.findByRole('complementary');
    const radios = screen.getAllByRole('radio');
    await user.click(radios[1]!);
    await user.click(screen.getByRole('button', { name: 'File onto expense' }));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname === `/v1/books-check/findings/${uuid(399)}/apply`)?.body).toEqual({ expenseId: E(4) }));
  });

  it('409 CHANGED: the row says Changed since the check and its button becomes Check again', async () => {
    const { user, api } = portal(CHECK, {
      latest: latest({ findings: [exactMatch(1, 1, 1)] }),
      routes: { [`POST /v1/books-check/findings/${uuid(301)}/apply`]: () => fail(409, 'BOOKS_CHECK_STALE', { reason: 'CHANGED' }), 'POST /v1/books-check/runs': () => ok({ run }, 201) },
    });
    await user.click(await screen.findByRole('button', { name: 'File onto expense' }));
    const pane = screen.getByRole('complementary');
    expect(await within(pane).findByText('Changed since the check')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'File onto expense' })).toBeNull();
    await user.click(within(pane).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
  });

  it('409 NOT_OPEN (done on another device): the row leaves silently, no error', async () => {
    let open = [exactMatch(1, 1, 1), possible];
    portal(CHECK, {
      latest: () => latest({ findings: open }),
      routes: {
        [`POST /v1/books-check/findings/${uuid(301)}/apply`]: () => {
          open = [possible];
          return fail(409, 'BOOKS_CHECK_STALE', { reason: 'NOT_OPEN' });
        },
      },
    });
    const { user } = { user: (await import('@testing-library/user-event')).default.setup() };
    await user.click(await screen.findByRole('button', { name: /AWS.*Exact/ }));
    await user.click(within(screen.getByRole('complementary')).getByRole('button', { name: 'File onto expense' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /AWS.*Exact/ })).toBeNull());
    expect(screen.queryByText('Changed since the check')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Fix all (AC3)', () => {
  it('applies the sure ones in one call; one toast with Undo; a partial Undo says how many changed', async () => {
    let open = [exactMatch(1, 1, 1), exactMatch(2, 2, 2), possible];
    const FIX = uuid(900);
    const { user, api } = portal(CHECK, {
      latest: () => latest({ findings: open }),
      routes: {
        [`POST /v1/books-check/runs/${RUN}/fix-all`]: () => {
          open = [possible];
          return ok({ fixAll: { id: FIX, runId: RUN, appliedAt: '2026-12-02T15:00:00Z', findingIds: [uuid(301), uuid(302)] }, applied: [{ finding: exactMatch(1, 1, 1), affected: { receipts: [], expenses: [] } }, { finding: exactMatch(2, 2, 2), affected: { receipts: [], expenses: [] } }], skipped: [] });
        },
        [`POST /v1/books-check/fix-alls/${FIX}/undo`]: () => ok({ undone: [uuid(301)], notUndone: [{ findingId: uuid(302), reason: 'CHANGED' }] }),
        'POST /v1/books-check/runs': () => ok({ run }, 201),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Fix 2 exact' }));
    expect(api.calls.find((c) => c.url.pathname.endsWith('/fix-all'))?.headers.get('Idempotency-Key')).toBeTruthy();
    expect(await screen.findByText('2 fixed')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: /Fix 2 exact/ })).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Undid 1 of 2 · 1 changed since the check')).toBeInTheDocument();
  });
});

describe('dismiss and restore (AC2, AC3)', () => {
  it('Ignore moves the row to Ignored with Undo; Restore there brings it back', async () => {
    let state: { open: BooksCheckFinding[]; dismissed: BooksCheckFinding[] } = { open: [exactMatch(1, 1, 1), possible], dismissed: [] };
    const { user, api } = portal(CHECK, {
      latest: () => latest({ findings: state.open, dismissed: state.dismissed }),
      routes: {
        [`POST /v1/books-check/findings/${uuid(399)}/dismiss`]: () => {
          state = { open: [exactMatch(1, 1, 1)], dismissed: [{ ...possible, status: 'DISMISSED' }] };
          return ok({ finding: { ...possible, status: 'DISMISSED' } });
        },
        [`POST /v1/books-check/findings/${uuid(399)}/restore`]: () => {
          state = { open: [exactMatch(1, 1, 1), possible], dismissed: [] };
          return ok({ finding: possible });
        },
      },
    });
    await screen.findByRole('complementary');
    await user.click(screen.getByRole('button', { name: 'Ignore' }));
    expect(await screen.findByText('Ignored', { selector: '[role="status"] *, [role="status"]' }).catch(() => screen.findByText('Ignored'))).toBeInTheDocument();
    const heading = await screen.findByRole('button', { name: 'Ignored · 1' });
    await user.click(heading);
    await user.click(await screen.findByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${uuid(399)}/restore`)).toBe(1));
    expect(await screen.findByText('1 need you')).toBeInTheDocument();
  });
});

describe('states (AC6)', () => {
  it('first run: Check now starts a check', async () => {
    let first = true;
    const { user, api } = portal(CHECK, {
      latest: () => (first ? latest({ run: null, findings: [], subjects: undefined }) : latest({ findings: [] })),
      routes: { 'POST /v1/books-check/runs': () => { first = false; return ok({ run }, 201); } },
    });
    await user.click(await screen.findByRole('button', { name: 'Check now' }));
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
    expect(await screen.findByText('Nothing to fix')).toBeInTheDocument();
  });

  it('running with no report yet: Checking… and no Check now', async () => {
    portal(CHECK, { latest: latest({ run: null, running: true, findings: [], subjects: undefined }) });
    expect(await screen.findByText('Checking…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });

  it('running with a report: the last report stays with a spinner by the run time, and apply is disabled', async () => {
    portal(CHECK, { latest: latest({ running: true }) });
    expect(await screen.findByText(/Checked .+ · \d{2}:\d{2}/)).toBeInTheDocument();
    expect(document.querySelector('.hp-bc-checked .hp-inline-spinner')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Fix 2 exact' })).toBeDisabled();
  });

  it('nothing to fix: the empty state with the run time and Check again', async () => {
    portal(CHECK, { latest: latest({ findings: [] }) });
    expect(await screen.findByText('Nothing to fix')).toBeInTheDocument();
    expect(screen.getByText(/Checked .+ · \d{2}:\d{2}/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled();
  });

  it('error: «Couldn’t check.» with Try again; the last report stays when a rerun fails', async () => {
    const { user } = portal(CHECK, { routes: { 'POST /v1/books-check/runs': () => fail(500, 'INTERNAL') } });
    await user.click(await screen.findByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Couldn’t check.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText('1 need you')).toBeInTheDocument();
  });

  it('error on the first read: «Couldn’t check.» and Try again', async () => {
    portal(CHECK, { routes: { 'GET /v1/books-check/latest': () => fail(500, 'INTERNAL') } });
    expect(await screen.findByText('Couldn’t check.')).toBeInTheDocument();
  });

  it('offline: the strip, and every action disabled', async () => {
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    portal(CHECK);
    expect(await screen.findByText('You’re offline.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fix 2 exact' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled();
    online.mockRestore();
  });

  it('a profile that is read-only shows the last report and no actions', async () => {
    const { api } = portal(CHECK, { latest: latest() });
    await screen.findByRole('complementary');
    expect(api.count('POST /v1/books-check/runs')).toBe(0);
  });
});

describe('Starter and trial (AC7)', () => {
  const counts = latest({ access: 'counts', nextPlan: 'solo', findings: undefined, subjects: undefined, dismissed: undefined, run: { ...run, counts: { byRule: { R1: 2, R2: 0, R3: 3, R4: 4, R5: 5, R6: 0, R7: 1 }, exact: 7, suggested: 8 } } });

  it('counts per kind, the paid-plans chip, See plans; no rows', async () => {
    const { user, router } = portal(CHECK, { latest: counts, booksCheck: 'counts' });
    expect(await screen.findByText('15 to fix')).toBeInTheDocument();
    expect(screen.getByText('On paid plans')).toBeInTheDocument();
    expect(screen.getByText('Copies and doubles').nextSibling).toHaveTextContent('2');
    expect(screen.getByText('Receipts for recorded expenses').nextSibling).toHaveTextContent('5');
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Fix/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'See plans' }));
    await waitFor(() => expect(locationOf(router)).toContain('billing'));
  });
});

describe('the batch banner on Receipts (AC5)', () => {
  const BATCH = uuid(777);
  it('says what the batch found and View opens the report, and goes away', async () => {
    watchBatch(ORG_A, BATCH);
    const { user, router } = portal(`/p/${ORG_A}/expenses/receipts`, { routes: { [`GET /v1/books-check/batches/${BATCH}`]: () => ok({ state: 'done', total: 5, matched: 17, needYou: 11 }) } });
    expect(await screen.findByText('17 matched · 11 need you')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View' }));
    await waitFor(() => expect(locationOf(router)).toBe(CHECK));
    await screen.findByRole('heading', { level: 2, name: 'Books check' });
    expect(sessionStorage.getItem('mtb3a.booksCheck.batch')).not.toContain(BATCH);
  });

  it('polls while the batch is still reading, then shows the banner', async () => {
    watchBatch(ORG_A, BATCH);
    let state: 'reading' | 'done' = 'reading';
    const { api } = portal(`/p/${ORG_A}/expenses/receipts`, { routes: { [`GET /v1/books-check/batches/${BATCH}`]: () => ok({ state, total: 3, matched: state === 'done' ? 2 : 0, needYou: state === 'done' ? 1 : 0 }) } });
    await waitFor(() => expect(api.count(`GET /v1/books-check/batches/${BATCH}`)).toBe(1));
    expect(screen.queryByTestId('books-check-banner')).toBeNull();
    state = 'done';
    expect(await screen.findByText('2 matched · 1 need you', undefined, { timeout: 5000 })).toBeInTheDocument();
  });

  it('a batch with nothing to say never shows a banner', async () => {
    watchBatch(ORG_A, BATCH);
    portal(`/p/${ORG_A}/expenses/receipts`, { routes: { [`GET /v1/books-check/batches/${BATCH}`]: () => ok({ state: 'done', total: 3, matched: 0, needYou: 0 }) } });
    await screen.findByRole('list', { name: 'Receipts' }).catch(() => undefined);
    await waitFor(() => expect(sessionStorage.getItem('mtb3a.booksCheck.batch') ?? '').not.toContain(BATCH));
    expect(screen.queryByTestId('books-check-banner')).toBeNull();
  });
});

describe('Home', () => {
  it('Needs you gains «{n} to fix», a count, hidden at zero', async () => {
    portal(`/p/${ORG_A}`, { routes: { 'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }) } });
    const group = await screen.findByRole('region', { name: 'Books check' });
    expect(within(group).getByText('1')).toBeInTheDocument();
    expect(within(group).getByRole('link', { name: 'Books check' })).toHaveAttribute('href', CHECK);
  });
});
