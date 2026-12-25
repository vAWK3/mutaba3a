import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats, Schemas } from '../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { group, item as waits, waiting } from '../../waiting/__tests__/waitingFixture';
import { forgetClientBookOrder } from '../clientBookWriteRules';
import { forgetDeskPlace } from '../deskPlace';

const trackPortal = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal, countPublicPage: vi.fn() }));

/**
 * MUT-2543 (ADR-761): an accountant's round. The desk keeps its place, the VAT period is confirmed in the client's book
 * and one press moves on to the next client waiting. With the sidebar off, the desk and the book are as they were.
 */
const CAFE = '11111111-1111-4111-8111-111111111111';
const BAKERY = '22222222-2222-4222-8222-222222222222';
const STUDIO = '33333333-3333-4333-8333-333333333333';
const U_CAFE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KEY = '2026-B5';
const REVIEW = (id: string) => `POST /v1/clients/${id}/vat-periods/${KEY}/review`;

type Row = AccountantClientWithStats;
const book = (profileId: string, name: string, over: Partial<Row> = {}): Row =>
  ({ profileId, name, ownerName: `${name} Owner`, sharedSince: '2026-08-01T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, entriesThisMonth: 3, lastActivityAt: null, needsPlan: false, ownerEmail: `${name.toLowerCase()}@x.example`, ownerPhone: null, contactPhone: null, ...over }) as Row;
const CLIENTS = [book(CAFE, 'Cafe'), book(BAKERY, 'Bakery'), book(STUDIO, 'Studio')];
type State = Schemas['VatPeriodState'];
const period = (state: State, over: Partial<Schemas['VatPeriodView']> = {}): Schemas['VatPeriodView'] => ({ periodKey: KEY, kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10, startDate: '2026-09-01', endDate: '2026-10-31', due: '2099-11-15', state, note: null, announcedAt: '2026-11-01T06:00:00.000Z', doneAt: null, ...over });
type Vat = Schemas['ClientVatPeriodsResponse']['items'][number];
const vat = (profileId: string, state: State | null, over: Partial<Schemas['VatPeriodView']> = {}): Vat => ({ profileId, kind: state ? 'BIMONTHLY' : 'NONE', chosenKind: null, period: state ? period(state, over) : null });

interface Options {
  nav?: boolean;
  clients?: Row[];
  states?: Vat[] | null;
  routes?: Record<string, Handler>;
  features?: string[];
  phone?: boolean;
}
function portal(path: string, { nav = true, clients = CLIENTS, states = [vat(CAFE, 'CLIENT_DONE'), vat(BAKERY, 'OPEN'), vat(STUDIO, 'CLIENT_DONE')], routes = {}, features = [], phone = false }: Options = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || (phone && query.includes('max-width')), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  let items = states;
  const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  const review = (id: string): Handler => ({ body }) => {
    const state: State = (body as { decision: State }).decision;
    items = items!.map((one) => (one.profileId === id ? { ...one, period: { ...one.period!, state } } : one));
    return ok(period(state));
  };
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, roles: { business: false, accountant: true }, features: [...(nav ? ['portal_nav'] : []), ...features] }, clients }),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: clients }),
    'GET /v1/clients/waiting': () => ok(waiting([])),
    'GET /v1/clients/vat-periods': () => (items === null ? fail(404, 'NOT_FOUND') : ok({ items })),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-09-01', to: '2026-10-31', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    ...Object.fromEntries(CLIENTS.flatMap(({ profileId: id }) => [[REVIEW(id), review(id)], [`GET /v1/clients/${id}/vat-periods/${KEY}/missing-receipts`, () => ok({ count: id === BAKERY ? 4 : 0 })]])),
    ...routes,
  });
  return { ...renderPortal(path), api };
}
/** No conversation yet: the read answers 404 until the POST opens one. */
const talk = (id: string, name: string): Record<string, Handler> => {
  let opened = false;
  const thread = { id: 'thread-1', profileId: id, profileName: name, accountant: { userId: 'x', name: 'Accountant', officeName: null }, startedAt: '2026-11-01T09:00:00.000Z', messages: [], canWrite: true, blocked: false, ended: false };
  return {
    'GET /v1/clients/threads': () => ok({ threads: [], nextCursor: null }),
    [`GET /v1/clients/${id}/threads`]: () => (opened ? ok(thread) : fail(404, 'NOT_FOUND')),
    [`POST /v1/clients/${id}/threads`]: () => {
      opened = true;
      return ok(thread, 201);
    },
    [`POST /v1/clients/${id}/threads/thread-1/seen`]: () => ok({}),
  };
};
const table = () => screen.findByRole('table', { name: 'Client books' });
const names = async () => within(await table()).getAllByRole('link', { name: /^Open / }).map((link) => link.textContent);
const heading = (name: string) => screen.findByRole('heading', { level: 1, name: new RegExp(name) });
const strip = () => screen.findByTestId('client-period-strip');
/** Confirm, once the client's missing receipts are known. */
const confirmButton = async (name: string) => {
  const button = await within(await strip()).findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
};

beforeEach(() => {
  forgetDeskPlace();
  forgetClientBookOrder();
  localStorage.clear();
  sessionStorage.clear();
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the VAT period in the client’s book', () => {
  it('shows the period beside the entries and opens the book on it, not on this month', async () => {
    const { api } = portal(`/client-books/${BAKERY}`);
    expect(await strip()).toHaveTextContent('VAT · Sep – Oct 2026');
    expect(await strip()).toHaveTextContent('Waiting for documents');
    await waitFor(async () => expect(await strip()).toHaveTextContent('Missing: 4'));
    const reads = api.calls.filter((c) => c.url.pathname === '/v1/profile-entries');
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) expect(read.url.search).toMatch(/2026-09-01.*2026-11-01/);
  });

  it('MUT-2527: an older period handed over late is taken first, then the latest shows', async () => {
    const OLD = '2026-B2';
    const late = period('CLIENT_DONE', { periodKey: OLD, firstMonth: 3, lastMonth: 4, startDate: '2026-03-01', endDate: '2026-04-30' });
    let taken = false;
    const { user, api } = portal(`/client-books/${BAKERY}`, {
      routes: {
        'GET /v1/clients/vat-periods': () => ok({ items: [{ ...vat(BAKERY, 'OPEN'), handedOver: taken ? [] : [late] }] }),
        [`GET /v1/clients/${BAKERY}/vat-periods/${OLD}/missing-receipts`]: () => ok({ count: 0 }),
        [`POST /v1/clients/${BAKERY}/vat-periods/${OLD}/review`]: () => {
          taken = true;
          return ok({ ...late, state: 'CONFIRMED' });
        },
      },
    });
    expect(await strip()).toHaveTextContent('VAT · Mar – Apr 2026');
    await user.click(await confirmButton('Confirm'));
    await waitFor(async () => expect(await strip()).toHaveTextContent('VAT · Sep – Oct 2026'));
    expect(api.calls.filter((c) => c.url.pathname.endsWith('/review'))).toHaveLength(1);
  });

  it('keeps a period named in the address', async () => {
    const { api } = portal(`/client-books/${BAKERY}?preset=custom&from=2026-07&to=2026-07`);
    await strip();
    await waitFor(() => expect(api.count('GET /v1/profile-entries')).toBeGreaterThan(0));
    expect(api.calls.find((c) => c.url.pathname === '/v1/profile-entries')!.url.search).toContain('2026-07-01');
  });

  it('one press confirms and opens the next ready client, in the desk’s order and filter', async () => {
    const { user, router, api } = portal('/client-books?vatStatus=sent');
    expect(await names()).toEqual(['Cafe', 'Studio']);
    await user.click(within(await table()).getByRole('link', { name: 'Open Cafe' }));
    await user.click(await confirmButton('Confirm and next client'));
    await heading('Studio');
    expect(locationOf(router)).toBe(`/client-books/${STUDIO}`);
    expect(api.calls.find((c) => c.url.pathname.endsWith('/review'))!.body).toEqual({ decision: 'CONFIRMED' });
    expect(trackPortal).toHaveBeenCalledWith('client_period_reviewed', { place: 'book', decision: 'confirmed', next: true });
    // The last one ready says Confirm alone, and the book stays
    await user.click(await confirmButton('Confirm'));
    expect(await screen.findByText('Nothing here. All done.')).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/client-books/${STUDIO}`);
    expect(await strip()).toHaveTextContent('Filed');
    expect(within(await strip()).queryByRole('button', { name: /Confirm/ })).toBeNull();
  });

  it('the next client can’t be confirmed before what they miss is known; a count that can’t be read doesn’t hold it', async () => {
    let answer: (response: Response) => void = () => undefined;
    const { user } = portal(`/client-books/${CAFE}`, { routes: { [`GET /v1/clients/${STUDIO}/vat-periods/${KEY}/missing-receipts`]: () => new Promise<Response>((resolve) => (answer = resolve)) } });
    await user.click(await confirmButton('Confirm and next client'));
    await heading('Studio');
    expect(await within(await strip()).findByRole('button', { name: 'Confirm' })).toBeDisabled();
    answer(fail(500, 'INTERNAL'));
    await confirmButton('Confirm');
  });

  it('a refused Confirm says so and stays on the client', async () => {
    const { user, router } = portal(`/client-books/${CAFE}`, { routes: { [REVIEW(CAFE)]: () => fail(403, 'FORBIDDEN') } });
    await user.click(await confirmButton('Confirm and next client'));
    expect(await within(await strip()).findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
    expect(locationOf(router)).toBe(`/client-books/${CAFE}`);
    expect(trackPortal).not.toHaveBeenCalledWith('client_period_reviewed', expect.anything());
  });

  it('asks for what is missing over the book, and closes once asked', async () => {
    const { user, api, router } = portal(`/client-books/${BAKERY}`);
    await user.click(await within(await strip()).findByRole('button', { name: 'Ask for what is missing' }));
    const drawer = await screen.findByRole('dialog', { name: 'Bakery' });
    await waitFor(() => expect(within(drawer).getByRole('spinbutton')).toHaveValue(4));
    await user.click(within(drawer).getByRole('button', { name: 'Ask for missing receipts' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Bakery' })).toBeNull());
    expect(api.calls.find((c) => c.url.pathname.endsWith('/review'))!.body).toEqual({ decision: 'MORE_NEEDED' });
    expect(locationOf(router)).toBe(`/client-books/${BAKERY}`);
    expect(within(await strip()).getByRole('button', { name: 'Next client' })).toBeInTheDocument();
  });

  it('cannot ask a third time', async () => {
    portal(`/client-books/${BAKERY}`, { states: [vat(BAKERY, 'MORE_NEEDED', { askedCount: 2 } as never)] });
    expect(await within(await strip()).findByRole('button', { name: 'Ask for what is missing' })).toBeDisabled();
  });

  it('has no strip where the server has VAT periods off, and offers the setting where the client has none', async () => {
    portal(`/client-books/${CAFE}`, { states: null });
    await heading('Cafe');
    expect(screen.queryByTestId('client-period-strip')).toBeNull();
    cleanup();
    const { user } = portal(`/client-books/${CAFE}`, { states: [vat(CAFE, null)] });
    await user.click(await screen.findByRole('button', { name: 'VAT period' }));
    expect(await screen.findByRole('dialog', { name: 'Cafe' })).toBeInTheDocument();
  });
});

describe('moving between clients', () => {
  it('‹ and › work on a reading share, and in a book opened from a link', async () => {
    const { user, router } = portal(`/client-books/${CAFE}`);
    await heading('Cafe');
    expect(screen.getByTestId('client-book-position')).toHaveTextContent('of 3');
    expect(screen.getByTestId('client-book-read-only')).toBeInTheDocument();
    const next = screen.queryByRole('button', { name: /^Next client: ./ });
    await user.click(next ?? screen.getByRole('button', { name: /^Previous client: ./ }));
    await waitFor(() => expect(locationOf(router)).not.toContain(CAFE));
  });

  it('opens contact, details and the conversation without leaving the book', async () => {
    const { user, router } = portal(`/client-books/${CAFE}`, { features: ['client_identity', 'accountant_threads'], routes: talk(CAFE, 'Cafe') });
    await user.click(await screen.findByRole('button', { name: 'Contact' }));
    expect(await screen.findByRole('dialog', { name: 'Contact' })).toHaveTextContent('cafe@x.example');
    await user.click(within(screen.getByRole('dialog', { name: 'Contact' })).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/client-books/${CAFE}`));
    await user.click(screen.getByRole('button', { name: 'Message' }));
    await waitFor(() => expect(locationOf(router)).toContain(`talk=${CAFE}`));
    expect(locationOf(router)).toContain(`/client-books/${CAFE}?`);
  });
});

describe('the desk keeps its place', () => {
  it('through a book and its back link, a drawer, and a reload', async () => {
    const { user, router } = portal('/client-books');
    await user.click(within(await screen.findByRole('group', { name: 'Status' })).getByRole('button', { name: /Ready/ }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books?vatStatus=sent'));
    await user.click(within(await table()).getByRole('button', { name: /Contact Cafe/ }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Contact' })).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books?vatStatus=sent'));
    await user.click(within(await table()).getByRole('link', { name: 'Open Studio' }));
    await user.click(await screen.findByRole('link', { name: 'Clients, as you left them' }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books?vatStatus=sent'));
    expect(await names()).toEqual(['Cafe', 'Studio']);
    cleanup();
    // The sidebar's own bare address, and a reload of it
    const again = portal('/client-books', { states: [vat(CAFE, 'CLIENT_DONE'), vat(BAKERY, 'OPEN')] });
    await waitFor(() => expect(locationOf(again.router)).toBe('/client-books?vatStatus=sent'));
    await waitFor(async () => expect(await names()).toEqual(['Cafe']));
    await again.user.click(within(await screen.findByRole('group', { name: 'Status' })).getByRole('button', { name: /^All/ }));
    await waitFor(() => expect(locationOf(again.router)).toBe('/client-books'));
    expect(await names()).toHaveLength(3);
  });

  it('puts the list back where it was scrolled', async () => {
    portal('/client-books');
    await table();
    await new Promise((done) => setTimeout(done, 50));
    Object.defineProperty(window, 'scrollY', { value: 640, configurable: true });
    window.dispatchEvent(new Event('scroll'));
    cleanup();
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    portal('/client-books');
    await table();
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 640));
  });

  it('is another person’s never, and gone at sign-out', async () => {
    sessionStorage.setItem('mutaba3a-desk-place', JSON.stringify({ owner: 'someone-else', place: { vatStatus: 'sent' }, text: 'Cafe', scroll: {} }));
    const { router } = portal('/client-books');
    expect(await names()).toHaveLength(3);
    expect(locationOf(router)).toBe('/client-books');
    forgetDeskPlace();
    expect(sessionStorage.getItem('mutaba3a-desk-place')).toBeNull();
  });

  it('a header action on Invites stays on Invites', async () => {
    const { user, router } = portal('/client-books?view=invites', { features: ['accountant_requests', 'accountant_messages'], routes: { 'GET /v1/clients/message-settings': () => ok({ officeName: null }), 'GET /v1/accountant/invites': () => ok({ items: [], nextBefore: null }), 'GET /v1/accountant/customers': () => ok({ items: [], nextBefore: null }) } });
    const add = await screen.findByRole('button', { name: 'Add client' });
    if (!screen.queryByTestId('invites-tab-button')) throw new Error('the Invites tab is not on in this test');
    await user.click(add);
    expect(await screen.findByRole('dialog', { name: 'Add client' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('view=invites');
    await user.click(within(screen.getByRole('dialog', { name: 'Add client' })).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books?view=invites'));
  });
});

describe('a client’s row', () => {
  const customer = { userId: U_CAFE, email: 'cafe@x.example', displayName: 'Samer', profile: { id: CAFE, name: 'Cafe' }, provisionedAt: '2026-11-01T09:00:00.000Z', state: 'awaiting_claim', link: { expiresAt: '2099-11-15T09:00:00.000Z', mailStatus: 'SENT' }, paid: false, trial: { phase: 'pilot', tier: 'BUSINESS', startDay: '2026-11-01', lastDay: '2099-01-01', endsAt: '2099-01-01T21:59:59.000Z', days: 60, maxDays: 60, changeable: true } };
  const onTrial: Record<string, Handler> = {
    'GET /v1/accountant/customers': () => ok({ items: [customer], nextBefore: null }),
    'GET /v1/clients/waiting': () => ok(waiting([group('allocation_hold', 'DOCUMENTS', [1, 2].map((n) => waits('allocation_hold', `h${n}`, { client: { profileId: BAKERY, name: 'Bakery' } })))])),
  };

  it.each([false, true])('on a trial has its setup, and held invoices show (narrow: %s)', async (phone) => {
    const { user } = portal('/client-books', { routes: onTrial, phone });
    expect(await screen.findByTestId('desk-held-invoices')).toHaveTextContent('Held invoices: 2');
    await user.click(await screen.findByRole('button', { name: 'Resend link: Cafe' }));
    const drawer = await screen.findByRole('dialog', { name: 'Client' });
    for (const name of ['Resend link', 'New code', 'Change email', 'Change length']) expect(within(drawer).getByRole('button', { name })).toBeInTheDocument();
    if (phone) expect(screen.getAllByRole('button', { name: /^Download the Excel report/ })).toHaveLength(3);
  });

  it('opens the period in the book, and a client with none in the drawer', async () => {
    portal('/client-books', { states: [vat(CAFE, 'CLIENT_DONE'), vat(BAKERY, null)] });
    const rows = await table();
    expect(await within(rows).findByRole('link', { name: 'VAT period: Cafe' })).toHaveAttribute('href', `/client-books/${CAFE}`);
    expect(within(rows).getByRole('button', { name: 'VAT period: Bakery' })).toBeInTheDocument();
  });
});

describe('Conversations', () => {
  const on: Options = { features: ['accountant_messages', 'accountant_threads'], routes: { 'GET /v1/clients/message-settings': () => ok({ officeName: null }), 'GET /v1/clients/message-templates': () => ok({ items: [] }), 'GET /v1/clients/messages': () => ok({ items: [] }), ...talk(BAKERY, 'Bakery') } };
  it('starts a new one with a client picked by name', async () => {
    const { user, router, api } = portal('/client-books?view=messages&tab=conversations', on);
    await user.click(await screen.findByTestId('new-conversation-button'));
    const drawer = await screen.findByRole('dialog', { name: 'New message' });
    await user.type(await within(drawer).findByRole('textbox', { name: 'Search clients' }), 'bak');
    await waitFor(() => expect(within(drawer).queryByRole('button', { name: /Studio/ })).toBeNull());
    await user.click(within(drawer).getByRole('button', { name: /Bakery/ }));
    await waitFor(() => expect(locationOf(router)).toContain(`talk=${BAKERY}`));
    await waitFor(() => expect(api.count(`POST /v1/clients/${BAKERY}/threads`)).toBe(1));
  });
  it('is not there with the sidebar off', async () => {
    portal('/client-books?view=messages&tab=conversations', { ...on, nav: false });
    await screen.findByTestId('conversations-tab');
    expect(screen.queryByTestId('new-conversation-button')).toBeNull();
  });
});

describe('with the sidebar off', () => {
  it('the book is the one from before: this month, no strip, no arrows, no panels', async () => {
    const { api } = portal(`/client-books/${CAFE}?panel=contact`, { nav: false });
    await heading('Cafe');
    expect(document.querySelector('.hp-back')).toHaveTextContent('Client books');
    expect(screen.queryByTestId('client-period-strip')).toBeNull();
    expect(screen.queryByTestId('client-book-band')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    for (const name of ['Contact', 'Details', 'Message']) expect(screen.queryByRole('button', { name })).toBeNull();
    await waitFor(() => expect(api.count('GET /v1/profile-entries')).toBeGreaterThan(0));
    expect(api.calls.find((c) => c.url.pathname === '/v1/profile-entries')!.url.search).not.toContain('2026-09-01');
  });
  it('the desk has one action a row, its VAT drawer, and forgets the filter with the page', async () => {
    const { user, api } = portal('/client-books', { nav: false });
    const rows = await table();
    expect(await within(rows).findByRole('button', { name: 'VAT period: Cafe' })).toBeInTheDocument();
    expect(api.count('GET /v1/clients/waiting')).toBe(0);
    await user.click(within(await screen.findByRole('group', { name: 'Status' })).getByRole('button', { name: /Ready/ }));
    await waitFor(async () => expect(await names()).toHaveLength(2));
    cleanup();
    portal('/client-books', { nav: false });
    expect(await names()).toHaveLength(3);
  });
});
