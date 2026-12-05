import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats, Schemas } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-762 (desk v2): the triage table. Urgency order, how-they-file chips, the counts since last filed with what can't
 * claim, the contact cell and its drawer (the accountant's phone note), and the one-line phone layout.
 */
const LATE = '11111111-1111-4111-8111-111111111111';
const SOON = '22222222-2222-4222-8222-222222222222';
const SENT = '33333333-3333-4333-8333-333333333333';
const FILED = '44444444-4444-4444-8444-444444444444';
const YEAR = '55555555-5555-4555-8555-555555555555';

const iso = (offsetDays: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const book = (profileId: string, name: string, over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats =>
  ({
    profileId, name, ownerName: `${name} Owner`, sharedSince: '2026-11-01T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
    entriesThisMonth: 3, lastActivityAt: null, ownerEmail: `${name.toLowerCase().replace(/\W/g, '')}@example.ps`, ownerPhone: null, contactPhone: null, lastFiled: null,
    invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, overdueBills: 0, ...over,
  }) as AccountantClientWithStats;
const view = (state: Schemas['VatPeriodState'], due: string | null, kind: Schemas['VatPeriodKind'] = 'BIMONTHLY'): Schemas['VatPeriodView'] => ({
  periodKey: '2026-B5', kind, year: 2026, firstMonth: 9, lastMonth: 10, startDate: '2026-09-01', endDate: '2026-10-31', due, state, note: null, announcedAt: '2026-11-01T06:00:00.000Z', doneAt: null,
}) as Schemas['VatPeriodView'];
type Item = Schemas['ClientVatPeriodsResponse']['items'][number];
const item = (profileId: string, period: Schemas['VatPeriodView'] | null): Item => ({ profileId, kind: period ? period.kind : 'NONE', chosenKind: null, period });

const CLIENTS = [
  book(FILED, 'Filed Co', { lastFiled: { periodKey: '2026-B4', kind: 'BIMONTHLY', year: 2026, firstMonth: 7, lastMonth: 8, endDate: '2026-08-31' }, invoicesSince: 2, receiptsSince: 5 }),
  book(SENT, 'Sent Co', { invoicesSince: 1, receiptsSince: 2, overdueBills: 1 }),
  book(SOON, 'Soon Co', { invoicesSince: 3, receiptsSince: 14, receiptsCantClaim: 2, overdueBills: 2, contactPhone: '+972 50 765 4321' }),
  book(LATE, 'Late Co', { invoicesSince: 9, receiptsSince: 23, ownerPhone: '+972 52 111 2222' }),
  book(YEAR, 'Annual Co', { invoicesSince: 0, receiptsSince: 6 }),
];
const ITEMS = [
  item(FILED, view('CONFIRMED', null)),
  item(SENT, view('CLIENT_DONE', iso(30))),
  item(SOON, view('OPEN', iso(3))),
  item(LATE, view('OPEN', iso(-5))),
  item(YEAR, view('OPEN', iso(60), 'YEARLY')),
];

function desk(path = '/client-books', routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: CLIENTS }),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/clients/vat-periods': () => ok({ items: ITEMS }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}
const firstColumn = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.querySelector('td bdi')!.textContent!);
const rowOf = (table: HTMLElement, text: string) => within(table).getAllByRole('row').find((r) => r.textContent?.includes(text))!;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the desk table (desk v2)', () => {
  it('orders by urgency: late VAT first, then due soon, then waiting, sent everything, and filed last', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Client books' });
    await within(table).findByText('Late Co');
    expect(firstColumn(table)).toEqual(['Late Co', 'Soon Co', 'Annual Co', 'Sent Co', 'Filed Co']);
  });

  it('has the columns: client, contact, last filed, status, invoices and receipts', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Client books' });
    for (const name of ['Client', 'Contact', 'Last filed', 'Status', 'Invoices', 'Receipts']) expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
  });

  it('shows the counts since last filed, with what cannot claim under the receipts', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Client books' });
    const soon = rowOf(table, 'Soon Co');
    expect(soon).toHaveTextContent('14');
    expect(soon).toHaveTextContent("2 can't claim");
    expect(rowOf(table, 'Late Co')).not.toHaveTextContent("can't claim");
    // MUT-1197: the overdue bills count shows above zero only
    expect(soon).toHaveTextContent('2 overdue bills');
    expect(rowOf(table, 'Sent Co')).toHaveTextContent('1 overdue bill');
    expect(rowOf(table, 'Late Co')).not.toHaveTextContent('overdue bill');
    expect(rowOf(table, 'Filed Co')).toHaveTextContent('Jul – Aug 2026');
    expect(rowOf(table, 'Late Co')).toHaveTextContent('None yet');
  });

  it('says how late or how soon the filing is, and marks the edge', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Client books' });
    expect(rowOf(table, 'Late Co')).toHaveTextContent('Late 5d');
    expect(rowOf(table, 'Late Co')).toHaveClass('hp-edge-danger');
    expect(rowOf(table, 'Soon Co')).toHaveTextContent('Due in 3d');
    expect(rowOf(table, 'Soon Co')).toHaveClass('hp-edge-warning');
    expect(rowOf(table, 'Sent Co')).toHaveClass('hp-edge-accent');
    expect(rowOf(table, 'Filed Co')).toHaveClass('hp-row-calm');
  });

  it('filters by how the client files, combines with the status chips, and counts each', async () => {
    const { user } = desk();
    const files = await screen.findByRole('group', { name: 'Files' });
    expect(within(files).getByRole('button', { name: /^Annual/ })).toHaveTextContent('1');
    expect(within(files).getByRole('button', { name: /^Bi-monthly/ })).toHaveTextContent('4');
    await user.click(within(files).getByRole('button', { name: /^Bi-monthly/ }));
    const table = screen.getByRole('table', { name: 'Client books' });
    expect(within(table).queryByText('Annual Co')).toBeNull();
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: /^Filed/ }));
    expect(within(screen.getByRole('table', { name: 'Client books' })).getAllByRole('row')).toHaveLength(2);
    expect(screen.getByRole('table', { name: 'Client books' })).toHaveTextContent('Filed Co');
  });

  it('shows a short line when no client matches', async () => {
    const { user } = desk();
    const files = await screen.findByRole('group', { name: 'Files' });
    await user.click(within(files).getByRole('button', { name: /^Monthly/ }));
    expect(await screen.findByText('No clients match.')).toBeInTheDocument();
  });
});

describe('contact', () => {
  it('shows the email, the client\'s own phone or the accountant\'s note, and Add phone where there is none', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Client books' });
    expect(rowOf(table, 'Late Co')).toHaveTextContent('lateco@example.ps');
    expect(rowOf(table, 'Late Co')).toHaveTextContent('+972 52 111 2222');
    expect(rowOf(table, 'Soon Co')).toHaveTextContent('+972 50 765 4321');
    expect(within(rowOf(table, 'Sent Co')).getByRole('button', { name: 'Contact Sent Co' })).toHaveTextContent('Add phone');
  });

  it('lets the accountant save a phone note for a client, then the desk shows it', async () => {
    const { user, api } = desk('/client-books', {
      [`PATCH /v1/clients/${SENT}`]: () => ok({ contactPhone: '+972 54 000 1111' }),
    });
    const table = await screen.findByRole('table', { name: 'Client books' });
    await user.click(within(rowOf(table, 'Sent Co')).getByRole('button', { name: 'Contact Sent Co' }));
    const drawer = await screen.findByRole('dialog', { name: 'Contact' });
    await user.type(within(drawer).getByLabelText('Phone number'), '+972 54 000 1111');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count(`PATCH /v1/clients/${SENT}`)).toBe(1));
    expect(api.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ contactPhone: '+972 54 000 1111' });
  });

  it('refuses a bad number before sending, and shows the client\'s own phone read-only', async () => {
    const { user, api } = desk(`/client-books?contact=${SENT}`);
    const drawer = await screen.findByRole('dialog', { name: 'Contact' });
    await user.type(within(drawer).getByLabelText('Phone number'), 'call me');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    expect(await within(drawer).findByText('Check the number')).toBeInTheDocument();
    expect(api.count(`PATCH /v1/clients/${SENT}`)).toBe(0);
  });

  it('shows the client\'s own number in the drawer without an input', async () => {
    desk(`/client-books?contact=${LATE}`);
    const drawer = await screen.findByRole('dialog', { name: 'Contact' });
    expect(within(drawer).getByText('+972 52 111 2222')).toBeInTheDocument();
    expect(within(drawer).queryByLabelText('Phone number')).toBeNull();
  });
});

describe('the phone width', () => {
  it('is one line per client: name, counts, the one urgent pill', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width: 600px'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    desk();
    const list = await screen.findByRole('list', { name: 'Client books' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Late Co');
    expect(items[0]).toHaveTextContent('9 invoices · 23 receipts');
    expect(items[0]).toHaveTextContent('Late 5d');
    expect(items[1]).toHaveTextContent("2 can't claim");
    expect(items[1]).toHaveTextContent('2 overdue bills');
    expect(items[0]).not.toHaveTextContent('overdue bill');
    expect(items[1]).toHaveTextContent('Due in 3d');
    expect(items[4]).toHaveTextContent('Filed');
    expect(screen.queryByRole('table', { name: 'Client books' })).toBeNull();
  });
});
