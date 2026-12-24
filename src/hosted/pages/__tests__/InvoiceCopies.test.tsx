import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { HostedProfile, InvoiceCopies, InvoiceCopyEmail } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { parseInvoicesPage } from '../../data/filters';
import { copyEmailToneOf } from '../../data/invoiceCopiesQueries';
import { invoiceItem } from '../../data/__tests__/invoiceInbox.fixtures';

/** MUT-1297 (ADR-458): the copies address's row on Income › Invoices, its drawer, and the no-attachment label. */

const INVOICES = `/p/${ORG_A}/owed/invoices`;
const ADDRESS = 'inv-7k2m9q4xwd3p@mtb3a.cloud';
const NEW_ADDRESS = 'inv-a2b3c4d5e6f7@mtb3a.cloud';
const ON: InvoiceCopies = { address: ADDRESS, enabled: true, lastReceivedAt: null };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const email = (over: Partial<InvoiceCopyEmail> = {}): InvoiceCopyEmail => ({
  id: crypto.randomUUID(),
  receivedAt: '2026-12-06T10:00:00Z',
  subject: 'Your invoice',
  outcome: 'to_review',
  items: [],
  notAdded: 0,
  heldUntil: null,
  ...over,
});

interface World {
  profile?: Partial<HostedProfile>;
  features?: string[];
  copies?: Handler;
  emails?: InvoiceCopyEmail[];
  routes?: Record<string, Handler>;
  billing?: unknown;
}

function portal(path: string, world: World = {}) {
  const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, ...world.profile })]);
  person.user.features = world.features ?? ['invoice_inbox', 'invoice_copies'];
  if (world.billing !== undefined) (person as { billingStanding: unknown }).billingStanding = world.billing;
  let state = ON;
  const api = stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/income-invoices/counts': () => ok({ toReview: 0, reading: 0 }),
    'GET /v1/income-invoices': () => ok({ items: [], nextCursor: null, dailyGroups: [] }),
    'GET /v1/invoice-copies': world.copies ?? (() => ok(state)),
    'GET /v1/invoice-copies/emails': () => ok({ emails: world.emails ?? [] }),
    'PUT /v1/invoice-copies/enabled': ({ body }) => {
      state = { ...state, enabled: (body as { enabled: boolean }).enabled };
      return ok(state);
    },
    'POST /v1/invoice-copies/replace': () => {
      state = { ...state, address: NEW_ADDRESS, enabled: true };
      return ok(state);
    },
    ...world.routes,
  });
  return { api, ...renderPortal(path) };
}

const row = () => screen.findByRole('region', { name: 'Copies address' });

describe('the row (design B)', () => {
  it('shows the address left to right with Copy; Copy says Copied', async () => {
    const { user } = portal(INVOICES);
    const region = await row();
    const address = within(region).getByText(ADDRESS);
    expect(address).toHaveAttribute('dir', 'ltr');
    await user.click(within(region).getByRole('button', { name: 'Copy' }));
    expect(await within(region).findByRole('status')).toHaveTextContent('Copied');
  });

  it('off: reads «Copies address · Off» with no Copy', async () => {
    portal(INVOICES, { copies: () => ok({ ...ON, enabled: false }) });
    const region = await row();
    expect(within(region).getByRole('button', { name: 'Copies address · Off' })).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Copy' })).toBeNull();
    expect(within(region).queryByText(ADDRESS)).toBeNull();
  });

  it.each<[string, World]>([
    ['without invoice_copies in /v1/me', { features: ['invoice_inbox'] }],
    ['for a member who is not an owner', { profile: { owned: false } }],
  ])('is not there, and nothing is asked, %s', async (_name, world) => {
    const { api } = portal(INVOICES, world);
    await screen.findByRole('heading', { name: 'Income' });
    expect(screen.queryByRole('region', { name: 'Copies address' })).toBeNull();
    expect(api.count('GET /v1/invoice-copies')).toBe(0);
  });

  it('is not there when the server says the feature is off (404)', async () => {
    const { api } = portal(INVOICES, { copies: () => fail(404, 'NOT_FOUND') });
    await waitFor(() => expect(api.count('GET /v1/invoice-copies')).toBe(1));
    await screen.findByRole('tablist', { name: 'Show' });
    expect(screen.queryByRole('region', { name: 'Copies address' })).toBeNull();
  });

  it('a null address (a reader before any writer) shows no row', async () => {
    const { api } = portal(INVOICES, { copies: () => ok({ address: null, enabled: false, lastReceivedAt: null }) });
    await waitFor(() => expect(api.count('GET /v1/invoice-copies')).toBe(1));
    expect(screen.queryByRole('region', { name: 'Copies address' })).toBeNull();
  });
});

describe('the drawer', () => {
  it('opens from the row as ?copies=1, with the address, On and Replace address', async () => {
    const { user, router } = portal(INVOICES);
    await user.click(within(await row()).getByRole('button', { name: `Copies address ${ADDRESS}` }));
    await waitFor(() => expect(locationOf(router)).toContain('copies=1'));
    const drawer = await screen.findByRole('dialog', { name: 'Copies address' });
    expect(within(drawer).getByRole('textbox', { name: 'Copies address' })).toHaveValue(ADDRESS);
    expect(within(drawer).getByRole('switch', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    expect(within(drawer).getByRole('button', { name: 'Replace address' })).toBeInTheDocument();
    expect(await within(drawer).findByText('No emails yet')).toBeInTheDocument();
  });

  it('turns it off: PUT enabled false, and the row says Off', async () => {
    const { user, api } = portal(`${INVOICES}?copies=1`);
    const drawer = await screen.findByRole('dialog', { name: 'Copies address' });
    await user.click(await within(drawer).findByRole('switch', { name: 'On' }));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'PUT')?.body).toEqual({ enabled: false }));
    await waitFor(() => expect(within(drawer).getByRole('switch', { name: 'On' })).toHaveAttribute('aria-checked', 'false'));
    expect(await screen.findByRole('button', { name: 'Copies address · Off' })).toBeInTheDocument();
  });

  it('replace asks first; Cancel sends nothing; Replace sends one POST with an Idempotency-Key and shows the new address', async () => {
    const { user, api } = portal(`${INVOICES}?copies=1`);
    const drawer = await screen.findByRole('dialog', { name: 'Copies address' });
    await user.click(await within(drawer).findByRole('button', { name: 'Replace address' }));
    expect(within(drawer).getByText('The current address stops accepting mail.')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Cancel' }));
    expect(api.count('POST /v1/invoice-copies/replace')).toBe(0);
    await user.click(within(drawer).getByRole('button', { name: 'Replace address' }));
    await user.click(within(drawer).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(within(drawer).getByRole('textbox', { name: 'Copies address' })).toHaveValue(NEW_ADDRESS));
    const posts = api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/invoice-copies/replace');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('a 429 on replace says so in place', async () => {
    const { user } = portal(`${INVOICES}?copies=1`, { routes: { 'POST /v1/invoice-copies/replace': () => fail(429, 'RATE_LIMITED', undefined, { 'Retry-After': '3600' }) } });
    const drawer = await screen.findByRole('dialog', { name: 'Copies address' });
    await user.click(await within(drawer).findByRole('button', { name: 'Replace address' }));
    await user.click(within(drawer).getByRole('button', { name: 'Replace' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Replaced too many times today. Try later.');
  });

  it('Recent emails: titles, chips and +N; a row with items opens its first item in the review drawer', async () => {
    const item = invoiceItem({ id: '00000000-0000-4000-8000-000000000301' });
    const { user, router } = portal(`${INVOICES}?copies=1`, {
      emails: [
        email({ outcome: 'to_review', items: [{ id: item.id, status: 'TO_REVIEW', number: '3383', client: 'Nujoum Trading', duplicateOf: null }, { id: crypto.randomUUID(), status: 'TO_REVIEW', number: '3384', client: null, duplicateOf: null }] }),
        email({ outcome: 'held', subject: 'March invoices', heldUntil: '2027-01-01T00:00:00Z', notAdded: 1 }),
        email({ outcome: 'not_accepted', subject: null }),
      ],
      routes: { [`GET /v1/income-invoices/${item.id}`]: () => ok(item) },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Copies address' });
    const list = await within(drawer).findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Invoice 3383 · Nujoum Trading');
    expect(rows[0]).toHaveTextContent('+1');
    expect(within(rows[0]!).getByText('To review')).toHaveClass('hp-invoice-copies-chip-ok');
    expect(rows[1]).toHaveTextContent('March invoices');
    expect(rows[1]).toHaveTextContent('1 not added');
    expect(within(rows[1]!).getByText(/^Waiting until/)).toHaveClass('hp-invoice-copies-chip-warn');
    expect(within(rows[2]!).getByText('Not accepted')).toHaveClass('hp-invoice-copies-chip-error');
    expect(within(rows[2]!).queryByRole('button')).toBeNull();
    await user.click(within(rows[0]!).getByRole('button'));
    await waitFor(() => expect(locationOf(router)).toContain(`invoice=${item.id}`));
    expect(locationOf(router)).not.toContain('copies=1');
  });

  it('read-only (the lapse gate): the address still copies; the switch and Replace are inert', async () => {
    const { user, api } = portal(`${INVOICES}?copies=1`, { billing: 'read-only', profile: { billing: { state: 'READ_ONLY', source: 'TRIAL', until: '2099-01-01T00:00:00Z' } as never } });
    const drawer = await screen.findByRole('dialog', { name: 'Copies address' });
    const toggle = await within(drawer).findByRole('switch', { name: 'On' });
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await user.click(toggle);
    const replace = within(drawer).getByRole('button', { name: 'Replace address' });
    expect(replace).toHaveAttribute('aria-disabled', 'true');
    await user.click(replace);
    expect(within(drawer).queryByText('The current address stops accepting mail.')).toBeNull();
    expect(api.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });
});

describe('an emailed copy with no attachment', () => {
  it('carries the email mark, and says «The email had no attachment» in the sheet and in the review drawer, not «Couldn’t read»', async () => {
    const body = invoiceItem({ id: '00000000-0000-4000-8000-000000000302', source: 'email', reading: 'failed', readFailReason: 'no_attachment' });
    portal(`${INVOICES}?invoice=${body.id}`, {
      routes: {
        'GET /v1/income-invoices': () => ok({ items: [body], nextCursor: null, dailyGroups: [] }),
        [`GET /v1/income-invoices/${body.id}`]: () => ok(body),
        [`GET /v1/income-invoices/${body.id}/file`]: () => ok({ url: 'https://storage.googleapis.com/qa-bucket/body', expiresAt: '2099-01-01T00:00:00Z' }),
      },
    });
    // The review drawer opens on a skeleton and fills once the item is read; the sheet's state cell says it too.
    await waitFor(() => expect(screen.getAllByText('The email had no attachment').length).toBeGreaterThanOrEqual(2));
    expect(screen.getAllByRole('img', { name: 'From email' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Couldn’t read')).toBeNull();
    expect(screen.queryByText("Couldn't read")).toBeNull();
  });
});

describe('the parts', () => {
  it('parses ?copies=1 and ignores anything else', () => {
    expect(parseInvoicesPage({ copies: 1 })).toEqual({ copies: 1 });
    expect(parseInvoicesPage({ copies: '1' })).toEqual({ copies: 1 });
    expect(parseInvoicesPage({ copies: true })).toEqual({ copies: 1 });
    expect(parseInvoicesPage({ copies: 'yes' })).toEqual({});
  });

  it('gives each outcome its DESIGN.md tone', () => {
    expect(copyEmailToneOf('to_review')).toBe('ok');
    expect(copyEmailToneOf('duplicate')).toBe('error');
    expect(copyEmailToneOf('not_accepted')).toBe('error');
    expect(copyEmailToneOf('held')).toBe('warn');
    expect(copyEmailToneOf('reading')).toBe('neutral');
    expect(copyEmailToneOf('no_attachment')).toBe('neutral');
    expect(copyEmailToneOf('not_added')).toBe('neutral');
  });
});

/** MUT-2539: with the sidebar the copies address has its card on Business; every old way in opens it there. */
describe('Copies from another program, on Business', () => {
  const NAV = ['invoice_inbox', 'invoice_copies', 'portal_nav'];
  const BUSINESS = `/p/${ORG_A}/business`;

  it('is a card with the address, which opens the drawer', async () => {
    const { user, router } = portal(BUSINESS, { features: NAV });
    const card = await screen.findByRole('link', { name: /Copies from another program/ });
    expect(card).toHaveTextContent(ADDRESS);
    await user.click(card);
    expect(await screen.findByRole('dialog', { name: 'Copies address' })).toBeInTheDocument();
    expect(locationOf(router)).toBe(`${BUSINESS}?copies=1`);
  });

  it('is where the old address lands', async () => {
    const { router } = portal(`${INVOICES}?copies=1`, { features: NAV });
    await waitFor(() => expect(locationOf(router)).toBe(`${BUSINESS}?copies=1`));
    expect(await screen.findByRole('dialog', { name: 'Copies address' })).toBeInTheDocument();
  });

  it('is not there without an address or without invoice_copies', async () => {
    const none = portal(BUSINESS, { features: NAV, copies: () => ok({ address: null, enabled: false, lastReceivedAt: null }) });
    await screen.findByTestId('business-page');
    await waitFor(() => expect(none.api.count('GET /v1/invoice-copies')).toBe(1));
    expect(screen.queryByRole('link', { name: /Copies from another program/ })).toBeNull();
    none.unmount();
    const off = portal(`${BUSINESS}?copies=1`, { features: ['invoice_inbox', 'portal_nav'] });
    await screen.findByTestId('business-page');
    expect(off.api.count('GET /v1/invoice-copies')).toBe(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
