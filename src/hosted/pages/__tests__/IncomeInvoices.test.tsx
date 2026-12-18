import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { HostedProfile, IncomeInvoice, IncomeInvoiceDailyGroup } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { invoiceItem, uxSample } from '../../data/__tests__/invoiceInbox.fixtures';
import { stubXhrViaFetch } from '../../__tests__/xhr';
import { C1, CUSTOMERS, page, receivable } from './fixtures';

/** MUT-509: Income › Invoices: the tab, the page, the sheet, the drawer and Approve checked. */

const OWED = `/p/${ORG_A}/owed`;
const INVOICES = `${OWED}/invoices`;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

export interface InboxWorld {
  profile?: Partial<HostedProfile>;
  features?: string[];
  counts?: Handler;
  items?: IncomeInvoice[];
  dailyGroups?: IncomeInvoiceDailyGroup[];
  list?: Handler;
  routes?: Record<string, Handler>;
  billing?: unknown;
}

export function inboxPortal(path: string, world: InboxWorld = {}) {
  const sample = uxSample();
  const items = world.items ?? sample.items;
  const groups = world.dailyGroups ?? (world.items ? [] : sample.dailyGroups);
  const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, ...world.profile })]);
  person.user.features = world.features ?? ['invoice_inbox'];
  if (world.billing !== undefined) (person as { billingStanding: unknown }).billingStanding = world.billing;
  const api = stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/income-invoices/counts': world.counts ?? (() => ok({ toReview: items.filter((i) => i.status === 'TO_REVIEW').length, reading: 0 })),
    'GET /v1/income-invoices':
      world.list ??
      (({ url }) => {
        const status = url.searchParams.get('status');
        const shown = items.filter((i) => (status === 'ALL' ? i.status !== 'DISCARDED' : i.status === status));
        return ok({ items: shown, nextCursor: null, dailyGroups: status === 'TO_REVIEW' ? groups : [] });
      }),
    ...world.routes,
  });
  return { api, ...renderPortal(path) };
}

const tabs = () => screen.findByRole('tablist', { name: 'Income sections' });

describe('the Invoices tab (AC1, 1a)', () => {
  it("shows Owed and Invoices · N on an owner's Business profile, on both pages", async () => {
    const { user, router } = inboxPortal(OWED);
    const nav = await tabs();
    expect(within(nav).getByRole('tab', { name: 'Owed' })).toHaveAttribute('aria-selected', 'true');
    const invoices = await within(nav).findByRole('tab', { name: 'Invoices · 9' });
    await user.click(invoices);
    await waitFor(() => expect(locationOf(router)).toBe(INVOICES));
    expect(within(await tabs()).getByRole('tab', { name: 'Invoices · 9' })).toHaveAttribute('aria-selected', 'true');
  });

  it('says only Invoices when nothing waits', async () => {
    inboxPortal(OWED, { counts: () => ok({ toReview: 0, reading: 0 }) });
    expect(await within(await tabs()).findByRole('tab', { name: 'Invoices' })).toBeInTheDocument();
  });

  it.each<[string, InboxWorld]>([
    ['a Personal profile', { profile: { type: 'PERSONAL' } }],
    ['a member who is not an owner', { profile: { owned: false } }],
    ['a person without the feature', { features: [] }],
    ['the switch off (404)', { counts: () => fail(404, 'NOT_FOUND') }],
    ['a refused profile (403)', { counts: () => fail(403, 'FORBIDDEN', { reason: 'PROFILE_KIND_NOT_ALLOWED' }) }],
  ])('has no Invoices tab for %s, and the link goes back to Owed', async (_name, world) => {
    const { router } = inboxPortal(INVOICES, world);
    await waitFor(() => expect(locationOf(router)).toBe(OWED));
    await screen.findByRole('heading', { name: 'Income' });
    expect(within(await tabs()).queryByRole('tab', { name: /^Invoices/ })).toBeNull();
  });

  it('asks nothing on a Personal profile', async () => {
    const { api } = inboxPortal(OWED, { profile: { type: 'PERSONAL' } });
    await screen.findByRole('heading', { name: 'Income' });
    expect(api.count('GET /v1/income-invoices/counts')).toBe(0);
  });

  it('keeps the tab, without a number, when the counts fail for another reason', async () => {
    inboxPortal(OWED, { counts: () => fail(500, 'UNKNOWN') });
    expect(await within(await tabs()).findByRole('tab', { name: 'Invoices' })).toBeInTheDocument();
  });
});

describe('MUT-1296: Invoices first while the profile issues its invoices elsewhere (P11, S5)', () => {
  const names = (nav: HTMLElement) => within(nav).getAllByRole('tab').map((a) => a.textContent);

  it('switch on + inbox: Invoices · N then Owed, and the pill’s Income opens on Owed, not the inbox (MUT-2073, ADR-603)', async () => {
    inboxPortal(OWED, { profile: { issuesInvoicesElsewhere: true } });
    const nav = await tabs();
    await waitFor(() => expect(names(nav)).toEqual(['Invoices · 9', 'Owed', 'Received', 'Documents']));
    const sections = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(sections).getByRole('link', { name: 'Income' })).toHaveAttribute('href', OWED);
  });

  it('switch off: Owed then Invoices, and Income opens on Owed', async () => {
    inboxPortal(OWED);
    const nav = await tabs();
    await waitFor(() => expect(names(nav)).toEqual(['Owed', 'Invoices · 9', 'Received', 'Documents']));
    expect(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('link', { name: 'Income' })).toHaveAttribute('href', OWED);
  });

  it('switch on without the inbox: no Invoices tab, Income opens on Owed', async () => {
    inboxPortal(OWED, { profile: { issuesInvoicesElsewhere: true }, features: [] });
    await screen.findByRole('heading', { name: 'Income' });
    expect(names(await tabs())).toEqual(['Owed', 'Received', 'Documents']);
    expect(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('link', { name: 'Income' })).toHaveAttribute('href', OWED);
  });
});

describe('the Invoices page', () => {
  it('switches between To review, Registered and All, asking the server for each', async () => {
    const { user, api, router } = inboxPortal(INVOICES);
    const views = await screen.findByRole('tablist', { name: 'Show' });
    expect(within(views).getByRole('tab', { name: 'To review' })).toHaveAttribute('aria-selected', 'true');
    await user.click(within(views).getByRole('tab', { name: 'Registered' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${INVOICES}?view=registered`));
    await screen.findByText('No registered invoices');
    await user.click(within(views).getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.searchParams.get('status') === 'ALL')).toBe(true));
  });

  it('shows the empty scene under the drop strip when nothing waits', async () => {
    inboxPortal(INVOICES, { items: [] });
    await screen.findByText('Nothing to review');
    expect(screen.getByRole('button', { name: 'Choose files' })).toBeInTheDocument();
  });

  it('goes back to Owed when the list says the inbox is gone', async () => {
    const { router } = inboxPortal(INVOICES, { list: () => fail(404, 'NOT_FOUND') });
    await waitFor(() => expect(locationOf(router)).toBe(OWED));
  });

  it('offers no upload on a read-only profile', async () => {
    inboxPortal(INVOICES, { billing: 'read-only', profile: { billing: { state: 'READ_ONLY', source: 'TRIAL', until: '2099-01-01T00:00:00Z' } as never } });
    await screen.findByRole('tablist', { name: 'Show' });
    expect(screen.queryByRole('button', { name: 'Choose files' })).toBeNull();
  });
});

describe('uploading on the Invoices page (AC2)', () => {
  const uploaded = (reading: 'pending' | 'done') => invoiceItem({ id: 'up-1', reading, fields: { ...invoiceItem().fields, number: null } });

  function uploadWorld(): InboxWorld {
    let completed = false;
    return {
      items: [],
      list: () => ok({ items: completed ? [uploaded('done')] : [], nextCursor: null, dailyGroups: [] }),
      routes: {
        'POST /v1/income-invoices/uploads': () =>
          ok({ items: [{ invoice: invoiceItem({ id: 'up-1', status: 'PENDING_UPLOAD', reading: null }), upload: { url: 'https://storage.googleapis.com/qa-bucket/u/up-1', method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2099-01-01T00:00:00Z' } }] }, 201),
        'PUT /qa-bucket/u/up-1': () => new Response(null, { status: 200 }),
        'POST /v1/income-invoices/uploads/complete': () => {
          completed = true;
          return ok({ results: [{ id: 'up-1', status: 'ready', reason: null, duplicateOf: null, invoice: uploaded('pending') }] });
        },
      },
    };
  }

  it('uploads a chosen file, and the list folds to «1 invoice added» once it is read', async () => {
    stubXhrViaFetch();
    const { user, api } = inboxPortal(INVOICES, uploadWorld());
    await screen.findByText('Nothing to review');
    await user.upload(screen.getByTestId('invoice-input'), new File(['%PDF'], '3381.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(api.count('POST /v1/income-invoices/uploads/complete')).toBe(1));
    const uploads = await screen.findByRole('status', { name: 'Uploads' });
    await within(uploads).findByText('1 invoice added');
    expect(within(uploads).queryByText('3381.pdf')).toBeNull();
  });

  it('keeps a failed file in the list with its reason and Try again', async () => {
    stubXhrViaFetch();
    const world = uploadWorld();
    world.routes!['PUT /qa-bucket/u/up-1'] = () => new Response(null, { status: 500 });
    const { user } = inboxPortal(INVOICES, world);
    await screen.findByText('Nothing to review');
    await user.upload(screen.getByTestId('invoice-input'), new File(['%PDF'], '3381.pdf', { type: 'application/pdf' }));
    const uploads = await screen.findByRole('status', { name: 'Uploads' });
    expect(await within(uploads).findByText("Couldn't upload")).toBeInTheDocument();
    expect(within(uploads).getByText('3381.pdf')).toBeInTheDocument();
    expect(within(uploads).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the plan notice when the start answers PLAN_LIMIT', async () => {
    const { user } = inboxPortal(INVOICES, { items: [], routes: { 'POST /v1/income-invoices/uploads': () => fail(409, 'PLAN_LIMIT', { limit: 'scans', used: 12, cap: 12, nextPlan: 'solo', canUpgrade: true }) } });
    await screen.findByText('Nothing to review');
    await user.upload(screen.getByTestId('invoice-input'), new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }));
    expect(await screen.findByTestId('plan-limit-notice')).toBeInTheDocument();
  });
});

const sheet = () => screen.findByRole('table', { name: 'To review' });
const rowOf = (table: HTMLElement, text: string | RegExp) => within(table).getByText(text).closest('tr')!;

describe('the sheet (AC3, AC4)', () => {
  it('lists the inbox with its type, number, client, total, As and action, and a day of walk-ins as one total', async () => {
    inboxPortal(INVOICES);
    const table = await sheet();
    const first = rowOf(table, '3381');
    expect(within(first).getByText('Tax invoice')).toBeInTheDocument();
    expect(within(first).getByText('Nujoum Trading')).toBeInTheDocument();
    expect(within(first).getByText('₪1,180.00')).toBeInTheDocument();
    expect(within(first).getByText('Owed')).toBeInTheDocument();
    expect(within(first).getByText('Attach to entry')).toBeInTheDocument();
    expect(within(rowOf(table, '3382')).getByText('Received')).toBeInTheDocument();
    expect(within(rowOf(table, '3383')).getByText('Add as Owed')).toBeInTheDocument();
    expect(within(rowOf(table, 'B-77')).getByText('Move to Receipts')).toBeInTheDocument();

    const day = within(table).getAllByRole('button', { name: /^Receipts of / })[0]!;
    const group = day.closest('tr')!;
    expect(within(group).getByText('3 receipts')).toBeInTheDocument();
    expect(within(group).getByText('₪445.50')).toBeInTheDocument();
    expect(within(group).getByText('Daily total')).toBeInTheDocument();
    expect(within(table).getByText('Z report')).toBeInTheDocument();
    expect(within(table).queryByText('w-1')).toBeNull();
  });

  it('opens a day to show its receipts, and closes it again', async () => {
    const { user } = inboxPortal(INVOICES);
    const table = await sheet();
    const day = within(table).getAllByRole('button', { name: /^Receipts of / })[0]!;
    expect(day).toHaveAttribute('aria-expanded', 'false');
    await user.click(day);
    expect(day).toHaveAttribute('aria-expanded', 'true');
    for (const id of ['w-1', 'w-2', 'w-3']) expect(within(table).getByText(id)).toBeInTheDocument();
    expect(within(rowOf(table, 'w-1')).getByText('In the total')).toBeInTheDocument();
    await user.click(day);
    expect(within(table).queryByText('w-1')).toBeNull();
  });

  it('filters by chip with counts, keeping the filter in the URL', async () => {
    const { user, router } = inboxPortal(INVOICES);
    const chips = await screen.findByRole('group', { name: 'Filter' });
    expect(within(chips).getByRole('button', { name: 'All 7' })).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['Needs attention 1', 'Matched 2', 'New 3', 'Duplicates 1']) expect(within(chips).getByRole('button', { name })).toBeInTheDocument();
    await user.click(within(chips).getByRole('button', { name: 'Duplicates 1' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${INVOICES}?filter=duplicates`));
    const table = await sheet();
    expect(within(table).getByText('3375')).toBeInTheDocument();
    expect(within(table).queryByText('3381')).toBeNull();
  });

  it('says Reading… or Couldn’t read where the reading has not finished', async () => {
    inboxPortal(INVOICES, {
      items: [invoiceItem({ id: 'r-1', reading: 'pending', suggestion: null, fields: { number: null } }), invoiceItem({ id: 'r-2', filename: 'blurry.jpg', reading: 'failed', suggestion: null, fields: { number: null } })],
    });
    const table = await sheet();
    expect(within(table).getAllByText('Reading…').length).toBeGreaterThan(0);
    expect(within(rowOf(table, 'blurry.jpg')).getByText("Couldn't read")).toBeInTheDocument();
  });

  it('shows what became of each invoice in Registered', async () => {
    inboxPortal(`${INVOICES}?view=registered`, {
      items: [invoiceItem({ id: 'ok-1', status: 'APPROVED', suggestion: null, outcome: { action: 'add', receivableId: 'rcv-9' } as never, approvedAt: '2026-12-04T10:00:00Z' })],
    });
    const table = await screen.findByRole('table', { name: 'Registered' });
    expect(within(rowOf(table, '3381')).getByText('Added as Owed')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Filter' })).toBeNull();
  });

  it('previews the original on focus, and says when the file is gone', async () => {
    const { user } = inboxPortal(INVOICES, {
      items: [invoiceItem({ id: 'p-1' }), invoiceItem({ id: 'p-2', filename: 'gone.pdf', fields: { number: '4000' } })],
      routes: {
        'GET /v1/income-invoices/p-1/file': () => ok({ url: 'https://storage.googleapis.com/qa-bucket/p-1', expiresAt: '2099-01-01T00:00:00Z' }),
        'GET /v1/income-invoices/p-2/file': () => fail(404, 'NOT_FOUND'),
      },
    });
    const table = await sheet();
    within(rowOf(table, '3381')).getByRole('button', { name: /^Tax invoice 3381/ }).focus();
    const preview = await screen.findByRole('tooltip');
    expect(await within(preview).findByTitle('Preview of 3381.pdf')).toHaveAttribute('src', 'https://storage.googleapis.com/qa-bucket/p-1');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    within(rowOf(table, '4000')).getByRole('button', { name: /^Tax invoice 4000/ }).focus();
    expect(await screen.findByText('The file is no longer available')).toBeInTheDocument();
  });
});

const approved = (id: string, extra: object = {}) => ({ id, status: 'approved', reason: null, outcome: { action: 'add', receivableId: 'rcv-new' }, entry: { kind: 'OWED', id: 'rcv-new' }, differenceMinor: null, outstandingMinor: null, ...extra });
const refused = (id: string, reason: string, details: object = {}) => ({ id, status: 'refused', reason, outcome: null, entry: null, differenceMinor: null, outstandingMinor: null, details });

function reviewWorld(approve: Handler = ({ body }) => ok({ results: (body as { items: { id: string }[] }).items.map((i) => approved(i.id)), approved: 1 }), routes: Record<string, Handler> = {}): InboxWorld {
  const { items } = uxSample();
  return {
    routes: {
      'GET /v1/customers': () => ok(page(CUSTOMERS)),
      ...Object.fromEntries(items.map((item) => [`GET /v1/income-invoices/${item.id}`, () => ok(item)])),
      ...Object.fromEntries(items.map((item) => [`GET /v1/income-invoices/${item.id}/file`, () => ok({ url: `https://storage.googleapis.com/qa-bucket/${item.id}`, expiresAt: '2099-01-01T00:00:00Z' })])),
      'GET /v1/receivables/rcv-1': () => ok(receivable('rcv-1', C1, 'p', '1180.00', 'OPEN')),
      'POST /v1/income-invoices/approve': approve,
      ...routes,
    },
  };
}

async function dialog(name = 'Invoice issued elsewhere') {
  // The drawer opens at once and fills when the invoice is read: wait for the original, then take that drawer.
  return waitFor(() => {
    const drawer = screen.getByRole('dialog', { name });
    within(drawer).getByRole('figure');
    return drawer;
  });
}
const approveBody = (api: ReturnType<typeof inboxPortal>['api']) => api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/approve').map((c) => c.body);

describe('the review drawer (AC5, AC6)', () => {
  it('opens beside the original with the fields as read, and Approve and next adds it and moves on', async () => {
    const { user, api, router } = inboxPortal(`${INVOICES}?invoice=c-3383`, reviewWorld());
    const drawer = await dialog();
    expect(drawer).toHaveClass('hp-drawer-wide');
    expect(within(drawer).getByText('3 of 5')).toBeInTheDocument();
    expect(await within(drawer).findByTitle('Preview of 3383.pdf')).toBeInTheDocument();
    expect(within(drawer).getByRole('tab', { name: 'Owed' })).toHaveAttribute('aria-selected', 'true');
    expect(within(drawer).getByLabelText('Invoice number')).toHaveValue('3383');
    expect(within(drawer).getByLabelText('Total')).toHaveValue('1180.00');
    expect(within(drawer).getAllByText('From the invoice').length).toBeGreaterThan(0);
    expect(within(drawer).getByLabelText('Client')).toHaveValue('Sahar Bakery');
    expect(within(drawer).getByText('New')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Approve and next' }));
    await waitFor(() => expect(approveBody(api)).toEqual([{ items: [{ id: 'c-3383', action: 'add' }] }]));
    expect(await screen.findByText('Added as Owed')).toBeInTheDocument();
    await waitFor(() => expect(locationOf(router)).toBe(`${INVOICES}?invoice=d-3375`));
  });

  it('attaches to the matched Owed, sending what was corrected', async () => {
    const { user, api } = inboxPortal(`${INVOICES}?invoice=a-3381`, reviewWorld());
    const drawer = await dialog();
    const matches = within(drawer).getByRole('radiogroup', { name: 'Matches' });
    expect(await within(matches).findByRole('radio', { name: /Owed · Al-Quds Bakery · ₪1,170\.00/ })).toBeChecked();
    const number = within(drawer).getByLabelText('Invoice number');
    await user.clear(number);
    await user.type(number, '3390');
    await user.click(within(drawer).getByRole('button', { name: 'Attach and next' }));
    await waitFor(() => expect(approveBody(api)).toEqual([{ items: [{ id: 'a-3381', action: 'attach', entryKind: 'OWED', entryId: 'rcv-1', fields: { number: '3390' } }] }]));
  });

  it('keeps the drawer open on a refusal and says why under the field', async () => {
    const { user } = inboxPortal(`${INVOICES}?invoice=c-3383`, reviewWorld(() => ok({ results: [refused('c-3383', 'FIELD_MISSING', { field: 'documentDate' })], approved: 0 })));
    const drawer = await dialog();
    await user.click(within(drawer).getByRole('button', { name: 'Approve and next' }));
    expect(await within(drawer).findByText('Fill this in.')).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Date')).toHaveAttribute('aria-invalid', 'true');
  });

  it('offers Move to Receipts for a bill to you, and moves it', async () => {
    const { user, api } = inboxPortal(`${INVOICES}?invoice=e-bill`, reviewWorld(undefined, { 'POST /v1/income-invoices/e-bill/move-to-receipts': () => ok({ invoice: invoiceItem({ id: 'e-bill', status: 'MOVED' }), receiptId: 'r-9' }) }));
    const drawer = await dialog('Supplier bill');
    expect(within(drawer).getByText('A bill to you from Bezeq')).toBeInTheDocument();
    expect(within(drawer).queryByLabelText('Invoice number')).toBeNull();
    await user.click(within(drawer).getByRole('button', { name: 'Move to Receipts' }));
    await waitFor(() => expect(api.count('POST /v1/income-invoices/e-bill/move-to-receipts')).toBe(1));
    expect(await screen.findByText('Moved to Receipts')).toBeInTheDocument();
  });

  it('discards after an in-place confirm', async () => {
    const { user, api } = inboxPortal(`${INVOICES}?invoice=d-3375`, reviewWorld(undefined, { 'POST /v1/income-invoices/d-3375/discard': () => ok(invoiceItem({ id: 'd-3375', status: 'DISCARDED' })) }));
    const drawer = await dialog();
    expect(within(drawer).getByText('Invoice 3375 is already here')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Discard' }));
    expect(within(drawer).getByText('This invoice leaves the list.')).toBeInTheDocument();
    const confirm = within(drawer).getAllByRole('button', { name: 'Discard' });
    await user.click(confirm[confirm.length - 1]!);
    await waitFor(() => expect(api.count('POST /v1/income-invoices/d-3375/discard')).toBe(1));
  });

  it('opens a registered invoice read-only with what became of it', async () => {
    const done = invoiceItem({ id: 'ok-1', status: 'APPROVED', suggestion: null, outcome: { action: 'add', receivableId: 'rcv-9' } as never });
    inboxPortal(`${INVOICES}?view=registered&invoice=ok-1`, { items: [done], routes: { 'GET /v1/income-invoices/ok-1': () => ok(done), 'GET /v1/income-invoices/ok-1/file': () => ok({ url: 'https://storage.googleapis.com/qa-bucket/ok', expiresAt: '2099-01-01T00:00:00Z' }) } });
    const drawer = await dialog();
    expect(within(drawer).getByText('Added as Owed')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Open entry' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Approve and next' })).toBeNull();
  });
});

const byAction = (id: string, kind: 'item' | 'daily', action = 'add') => approved(id, { outcome: kind === 'daily' ? { action: 'daily', receivableId: 'day-1' } : { action, receivableId: 'rcv-new' } });

function bulkApprove(answer: (id: string, kind: 'item' | 'daily', action?: string) => object = byAction): Handler {
  return ({ body }) => {
    const request = body as { items?: { id: string; action: string }[]; dailyTotals?: { ids: string[] }[] };
    const results = [
      ...(request.items ?? []).map((i) => (i.action === 'skip' ? { ...approved(i.id), status: 'skipped' } : answer(i.id, 'item', i.action))),
      ...(request.dailyTotals ?? []).flatMap((d) => d.ids.map((id) => answer(id, 'daily'))),
    ];
    return ok({ results, approved: results.length });
  };
}
type ApproveBody = { items?: { id: string; action: string; fields?: object }[]; dailyTotals?: { ids: string[]; day: string }[] };

describe('approve checked (AC7, AC8)', () => {
  it('checks the confident rows, approves them together and says what happened', async () => {
    const { user, api } = inboxPortal(INVOICES, reviewWorld(bulkApprove()));
    const approve = await screen.findByRole('button', { name: 'Approve selected · 5' });
    expect(screen.getByRole('checkbox', { name: 'Select 3381' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select 3375' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select B-77' })).not.toBeChecked();
    await user.click(approve);
    await waitFor(() => expect(approveBody(api)).toHaveLength(1));
    const body = approveBody(api)[0] as ApproveBody;
    expect(body.items!.map((i) => [i.id, i.action])).toEqual([
      ['a-3381', 'attach'],
      ['b-3382', 'attach'],
      ['c-3383', 'add'],
    ]);
    expect(body.dailyTotals!.map((d) => d.ids)).toEqual([['w-1', 'w-2', 'w-3'], ['z-1']]);
    expect(await screen.findByText('Attached 2 · Added 1 · Daily totals 1')).toBeInTheDocument();
  });

  it('sends a day without the receipt left out, and the action the person chose', async () => {
    const { user, api } = inboxPortal(INVOICES, reviewWorld(bulkApprove()));
    await screen.findByRole('button', { name: 'Approve selected · 5' });
    await user.click(screen.getAllByRole('button', { name: /^Receipts of / })[0]!);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Action for w-2' }), 'Leave out');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Action for 3383' }), 'Add as Received');
    await user.click(screen.getByRole('button', { name: 'Approve selected · 5' }));
    await waitFor(() => expect(approveBody(api)).toHaveLength(1));
    const body = approveBody(api)[0] as ApproveBody;
    expect(body.dailyTotals![0]!.ids).toEqual(['w-1', 'w-3']);
    expect(body.items!.find((i) => i.id === 'c-3383')).toEqual({ id: 'c-3383', action: 'add', fields: { docType: 'INVOICE_RECEIPT' } });
  });

  it('keeps a refused row checked, with its reason, under Needs attention', async () => {
    const { user } = inboxPortal(INVOICES, reviewWorld(bulkApprove((id, kind, action) => (id === 'c-3383' ? refused(id, 'FIELD_MISSING', { field: 'documentDate' }) : byAction(id, kind, action)))));
    await user.click(await screen.findByRole('button', { name: 'Approve selected · 5' }));
    expect(await screen.findByText('Fill this in.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select 3383' })).toBeChecked();
    expect(within(screen.getByRole('group', { name: 'Filter' })).getByRole('button', { name: 'Needs attention 2' })).toBeInTheDocument();
  });

  it('edits a cell in place, saving with If-Match', async () => {
    const item = uxSample().items[2]!;
    const { user, api } = inboxPortal(INVOICES, reviewWorld(undefined, { 'PATCH /v1/income-invoices/c-3383': () => ok({ ...item, version: 2, fields: { ...item.fields, number: '3390' } }) }));
    await user.click(await screen.findByRole('button', { name: 'Edit Invoice number: 3383' }));
    const input = screen.getByRole('textbox', { name: 'Edit Invoice number: 3383' });
    await user.clear(input);
    await user.type(input, '3390{Enter}');
    await waitFor(() => expect(api.count('PATCH /v1/income-invoices/c-3383')).toBe(1));
    const patch = api.calls.find((c) => c.method === 'PATCH')!;
    expect(patch.headers.get('If-Match')).toBe('1');
    expect(patch.body).toEqual({ number: '3390' });
  });

  it('moves with J and K and opens with Enter', async () => {
    const { user, router } = inboxPortal(INVOICES, reviewWorld());
    const first = await screen.findByRole('checkbox', { name: 'Select 3381' });
    first.focus();
    await user.keyboard('j');
    expect(screen.getByRole('checkbox', { name: 'Select 3382' })).toHaveFocus();
    await user.keyboard('k');
    expect(first).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(locationOf(router)).toBe(`${INVOICES}?invoice=a-3381`));
  });
});

describe("Owed's Document column with the inbox on (MUT-647)", () => {
  const RCV = 'b1111111-1111-4111-8111-111111111111';
  const linked = (id: string, number: string, part: boolean) => ({ id, entryKind: 'OWED', entryId: RCV, number, documentDate: '2026-12-03', attachmentId: `a-${id}`, filename: `${number}.pdf`, mimeType: 'application/pdf', createdAt: '2026-12-04T10:00:00Z', part, docType: 'RECEIPT' });

  it('shows a daily total\'s originals as one chip, and offers no Attach without invoicing', async () => {
    inboxPortal(`/p/${ORG_A}/receivables`, {
      routes: {
        'GET /v1/customers': () => ok(page(CUSTOMERS)),
        'GET /v1/receivables': () => ok(page([receivable(RCV, C1, 'p', '1170.00', 'OPEN'), receivable('b2222222-2222-4222-8222-222222222222', C1, 'p', '50.00', 'OPEN')])),
        'GET /v1/issuing/external-invoices': () => ok({ items: [linked('x-1', 'R-1', true), linked('x-2', 'R-2', true)] }),
      },
    });
    expect(await screen.findByRole('button', { name: 'Daily total · 2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Attach an invoice for/ })).toBeNull();
  });
});
