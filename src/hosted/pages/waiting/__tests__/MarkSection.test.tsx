import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import type { HostedProfile } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { WaitingItem, WaitingSection } from '../../../data/waitingQueries';
import { clearOpened } from '../nextOffer';
import { group, item, waiting } from './waitingFixture';

/** Drawing and reading a long list is slow in jsdom on a busy machine. */
const LONG_LIST_MS = 20_000;

/** MUT-2767: To issue, To attach and Needs receipt on Waiting for you, against a server that keeps what was marked. */
const PAGE = `/p/${ORG_A}/waiting`;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const studio = (over: Partial<HostedProfile> = {}) => profile({ name: 'Rimal Studio', type: 'BUSINESS', owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, ...over });
const paper = (n: number, party = `Shop ${n}`) => item('needs_receipt', ID(n), { action: 'ATTACH', opens: { kind: 'EXPENSE', id: ID(n) }, party, amountMinor: '1000', currency: 'ILS', at: '2026-12-01T00:00:00.000Z' });
const paid = (n: number, party = `Client ${n}`) => item('to_issue', ID(n), { action: 'INVOICE', opens: { kind: 'DUE_ENTRY', id: ID(n), params: { entry: 'received' } }, party, amountMinor: '50000', currency: 'ILS', at: '2026-12-01T00:00:00.000Z' });
type Source = WaitingSection['source'];

beforeEach(() => {
  clearOpened();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

/** The server: what is marked leaves the list and its number, and the undo brings it back. */
function portal(source: Source, recent: WaitingItem[], { older = [], p = studio(), allowed = true, routes = {}, writable = true }: { older?: WaitingItem[]; p?: HostedProfile; allowed?: boolean; routes?: Record<string, Handler>; writable?: boolean } = {}) {
  const gone = new Set<string>();
  const live = (rows: WaitingItem[]) => rows.filter((row) => !gone.has(row.opens.id));
  const account = me([writable ? p : { ...p, access: { payments: 'read', expenses: 'read', capture: 'read' } } as HostedProfile]);
  account.user.features = ['portal_nav', 'review_inbox'];
  const sent: Array<{ path: string; ids: string[]; value?: boolean }> = [];
  const ids = (request: { body?: unknown }) => request.body as { ids?: string[]; items?: Array<{ id: string }>; value?: boolean };
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(account),
    'GET /v1/waiting': () => {
      const rows = [...live(recent), ...live(older)];
      return ok(waiting(rows.length > 0 ? [group(source, 'DOCUMENTS', rows.slice(0, 50), rows.length)] : []));
    },
    [`GET /v1/waiting/${source}`]: () => ok({ source, count: live(recent).length + live(older).length, items: live(recent), older: { before: '2025-12-24', count: live(older).length, items: live(older) }, notForInvoiceAllowed: source === 'needs_receipt' ? null : allowed }),
    'POST /v1/expenses/needs-receipt/waive': (request) => {
      const body = ids(request);
      sent.push({ path: 'waive', ids: body.ids! });
      body.ids!.forEach((id) => gone.add(id));
      return ok({ ids: body.ids });
    },
    'POST /v1/expenses/needs-receipt/unwaive': (request) => {
      const body = ids(request);
      sent.push({ path: 'unwaive', ids: body.ids! });
      body.ids!.forEach((id) => gone.delete(id));
      return ok({ ids: body.ids });
    },
    'POST /v1/documents-due/not-for-invoice': (request) => {
      const body = ids(request);
      sent.push({ path: 'mark', ids: body.items!.map((i) => i.id), value: body.value });
      body.items!.forEach((i) => (body.value ? gone.add(i.id) : gone.delete(i.id)));
      return ok({ changed: body.items!.length });
    },
    ...Object.fromEntries(
      [...recent, ...older].map((row) => [
        `POST /v1/expenses/${row.opens.id}/receipt-waived`,
        () => {
          sent.push({ path: 'one', ids: [row.opens.id] });
          gone.add(row.opens.id);
          return ok({});
        },
      ]),
    ),
    ...routes,
  } as Record<string, Handler>);
  return { ...renderPortal(PAGE), api, sent };
}
const pane = (name: RegExp) => screen.findByRole('region', { name });
const box = (name: string) => screen.getByRole('checkbox', { name: `Select ${name}` });

describe('Needs receipt', () => {
  it('ticks some, marks them together, and Undo brings them back; the numbers follow', async () => {
    const { user, sent } = portal('needs_receipt', [paper(1), paper(2), paper(3)]);
    const section = await pane(/Needs receipt/);
    await user.click(await within(section).findByRole('checkbox', { name: 'Select Shop 1' }));
    await user.click(box('Shop 3'));
    expect(within(section).getByRole('status')).toHaveTextContent('2 selected');
    await user.click(within(section).getByRole('button', { name: 'Without receipt' }));
    await waitFor(() => expect(screen.queryByText('Shop 1')).toBeNull());
    expect(sent).toEqual([{ path: 'waive', ids: [ID(1), ID(3)] }]);
    await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Waiting for you' })).getByRole('button', { name: /Needs receipt/ })).toHaveTextContent('1'));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Shop 1')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ path: 'unwaive', ids: [ID(1), ID(3)] });
  });

  it('one row: acts at once and the focus goes to the next row', async () => {
    const { user, sent } = portal('needs_receipt', [paper(1), paper(2)]);
    await user.click(await screen.findByRole('button', { name: 'Without receipt: Shop 1' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Without receipt: Shop 2' })).toHaveFocus());
    expect(sent.map((s) => s.ids)).toEqual([[ID(1)]]);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('Select all takes every one past the first fifty, and more than twenty ask for the number first', async () => {
    const { user, sent } = portal('needs_receipt', Array.from({ length: 63 }, (_, i) => paper(i + 1)), { older: [paper(900, 'Old one')] });
    const section = await pane(/Needs receipt/);
    await user.click(await within(section).findByRole('checkbox', { name: 'Select all · 63' }));
    await user.click(within(section).getByRole('button', { name: 'Without receipt' }));
    expect(within(section).getByText('Mark 63 expenses Without receipt?')).toBeInTheDocument();
    expect(sent).toEqual([]);
    expect(within(section).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(section).getByRole('button', { name: 'Mark 63' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.ids).toHaveLength(63);
    expect(sent[0]!.ids).not.toContain(ID(900));
  }, LONG_LIST_MS);

  it('the older ones wait closed, with a Select all of their own', async () => {
    const { user, sent } = portal('needs_receipt', [paper(1)], { older: [paper(8, 'Old A'), paper(9, 'Old B')] });
    const toggle = await screen.findByRole('button', { name: 'Older than 12 months · 2' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Old A')).toBeNull();
    await user.click(toggle);
    expect(screen.getByText('Old A')).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.click(screen.getByRole('checkbox', { name: 'Select all · 2' }));
    await user.click(screen.getByRole('button', { name: 'Without receipt' }));
    await waitFor(() => expect(sent).toEqual([{ path: 'waive', ids: [ID(8), ID(9)] }]));
    await waitFor(() => expect(screen.queryByText('Old A')).toBeNull());
    expect(screen.getByText('Shop 1')).toBeInTheDocument();
  });

  it('from the keyboard: Tab reaches the box, the row and each action; Space ticks; Undo takes the focus after a bulk mark', async () => {
    const { user } = portal('needs_receipt', [paper(1), paper(2)]);
    await screen.findByText('Shop 1');
    act(() => box('Shop 1').focus());
    await user.keyboard(' ');
    expect(box('Shop 1')).toBeChecked();
    await user.tab();
    expect(document.activeElement).toHaveTextContent('Shop 1');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Without receipt: Shop 1' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Attach: Shop 1' })).toHaveFocus();
    const mark = screen.getByRole('button', { name: 'Without receipt' });
    act(() => mark.focus());
    fireEvent.click(mark, { detail: 0 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus());
  });

  it('when one was finished meanwhile nothing is marked and the list is read again', async () => {
    const { user, api } = portal('needs_receipt', [paper(1), paper(2)], { routes: { 'POST /v1/expenses/needs-receipt/waive': () => fail(409, 'CONFLICT', { reason: 'NOT_IN_NEEDS_RECEIPT', id: ID(1) }) } });
    await user.click(await screen.findByRole('checkbox', { name: 'Select all · 2' }));
    const before = api.count('GET /v1/waiting/needs_receipt');
    await user.click(screen.getByRole('button', { name: 'Without receipt' }));
    expect(await screen.findByText('Showing the latest')).toBeInTheDocument();
    expect(api.count('GET /v1/waiting/needs_receipt')).toBeGreaterThan(before);
    expect(screen.getByText('Shop 1')).toBeInTheDocument();
  });

  it('someone who only reads sees no boxes and no mark', async () => {
    portal('needs_receipt', [paper(1)], { writable: false });
    await screen.findByText('Shop 1');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Without receipt/ })).toBeNull();
  });

  it('opens a row past the first fifty in its drawer', async () => {
    const { user, router } = portal('needs_receipt', Array.from({ length: 60 }, (_, i) => paper(i + 1)));
    await user.click(await screen.findByRole('button', { name: 'Attach: Shop 60' }));
    await waitFor(() => expect(decodeURIComponent(locationOf(router))).toContain(`item=needs_receipt:${ID(60)}`));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});

describe('To issue', () => {
  it('Not for invoice on ticked rows always asks first, then Undo', async () => {
    const { user, sent } = portal('to_issue', [paid(1), paid(2)]);
    await user.click(await screen.findByRole('checkbox', { name: 'Select Client 1' }));
    await user.click(screen.getByRole('button', { name: 'Not for invoice' }));
    expect(screen.getByText('Mark 1 entry not for invoice?')).toBeInTheDocument();
    expect(screen.getByText('You can bring them back.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark 1' }));
    await waitFor(() => expect(sent).toEqual([{ path: 'mark', ids: [ID(1)], value: true }]));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ path: 'mark', ids: [ID(1)], value: false }));
  });

  it('names the payment that has a tax invoice, and marks none', async () => {
    const refuse = () => fail(409, 'CONFLICT', { reason: 'HAS_TAX_DOCUMENT', kind: 'received', id: ID(2) });
    const { user } = portal('to_issue', [paid(1), paid(2, 'Cedar')], { routes: { 'POST /v1/documents-due/not-for-invoice': refuse } });
    await user.click(await screen.findByRole('checkbox', { name: 'Select all · 2' }));
    await user.click(screen.getByRole('button', { name: 'Not for invoice' }));
    await user.click(screen.getByRole('button', { name: 'Mark 2' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Cedar.*Issue a credit note first/);
    expect(screen.getByText('Client 1')).toBeInTheDocument();
    expect(box('Cedar')).toBeChecked();
  });

  it('offers no mark where the country’s rules don’t have it', async () => {
    portal('to_issue', [paid(1)], { allowed: false });
    await screen.findByText('Client 1');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Not for invoice/ })).toBeNull();
  });
});

it('a Latin name in Arabic keeps the page’s direction', async () => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
  portal('needs_receipt', [paper(1, 'Office Depot')]);
  const name = await screen.findByText('Office Depot');
  expect(name.tagName).toBe('BDI');
  expect(name.closest('[dir="auto"]')).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'تحديد الكل · 1' })).toBeInTheDocument();
});

it('five hundred rows: a tick redraws the row, not the list', async () => {
  const { user } = portal('needs_receipt', Array.from({ length: 500 }, (_, i) => paper(i + 1)));
  await screen.findByText('Shop 500');
  const started = performance.now();
  await user.click(box('Shop 250'));
  expect(box('Shop 250')).toBeChecked();
  expect(within(screen.getByRole('region', { name: /Needs receipt/ })).getAllByRole('listitem')).toHaveLength(500);
  expect(performance.now() - started).toBeLessThan(8000);
}, 30_000);
