import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClient, AccountantClientWithStats, Customer, Entry } from '../../../api/client';
import { emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { customer, payment } from '../../__tests__/fixtures';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1777 (MUT-1728's Income and Customers half, wireframe A): with `canWrite` the office records income, opens a
 * received row in the normal drawer (the payment's date, Reverse), and works the client's Customers part, all on the
 * client's own profile routes. With it off the book stays read-only.
 */

vi.mock('../../../components/SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));
const trackPortal = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal, countPublicPage: vi.fn() }));

const STUDIO = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '99999999-1111-4999-8999-999999999999';
const NASSER = 'cccccccc-1111-4ccc-8ccc-cccccccccccc';
const ME_ID = '99999999-9999-4999-8999-999999999999';
const OFFICE = { kind: 'office', name: 'Haddad & Khoury' } as const;

const studio = (over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats =>
  ({
    profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, needsPlan: false,
    entriesThisMonth: 3, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, canWrite: true, ...over,
  }) as AccountantClientWithStats;
const meRow = (row: AccountantClientWithStats): AccountantClient => {
  const copy: Partial<AccountantClientWithStats> = { ...row };
  delete copy.entriesThisMonth;
  delete copy.lastActivityAt;
  return copy as AccountantClient;
};
const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });

const receivedEntry = (writer = true): Entry =>
  ({
    kind: 'received', profileId: STUDIO, createdAt: '2026-11-04T09:00:00.000Z', createdByUserId: ME_ID, origin: 'capture', settlesOwedId: null, settlesOwedIds: [], replacesPaymentId: null,
    ...(writer ? { createdBy: OFFICE } : {}),
    income: { id: PAYMENT_ID, occurredOn: '2026-11-03', amount: '300.00', currency: 'ILS', title: 'Consulting fee', customerId: NASSER },
  }) as unknown as Entry;

const nasser = (over: Partial<Customer> = {}): Customer => ({ ...customer(NASSER, 'Nasser Trading'), externalReference: null, version: 4, createdBy: OFFICE, ...over }) as Customer;
const PAYMENT = { ...payment(PAYMENT_ID, 'PAY-2026-0001'), customerId: NASSER, origin: 'capture', status: 'POSTED', capturedBy: { userId: ME_ID, displayName: 'Nour Haddad' }, receivedOn: '2026-11-03', amount: '300.00', allocated: '0.00', unallocated: '300.00', allocations: [], version: 2, createdBy: OFFICE, createdAt: '2026-11-04T09:00:00.000Z' };

function portal(path: string, client: AccountantClientWithStats, routes: Record<string, Handler> = {}) {
  const stub = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [meRow(client)] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [client] }),
    'GET /v1/profile-entries': () => ok({ items: [receivedEntry()], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-11-01', to: '2026-11-30', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/customers': () => ok({ items: [nasser()], nextCursor: null }),
    [`GET /v1/payments/${PAYMENT_ID}`]: () => ok(PAYMENT),
    ...routes,
  });
  return { ...renderPortal(path), stub };
}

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

describe('income in a client’s book (AC1)', () => {
  it('Record income opens the income drawer on the client’s profile and the saved row is read again', async () => {
    const created: { profile: string | null; body: unknown }[] = [];
    const { user, stub } = portal(`/client-books/${STUDIO}`, studio(), {
      'POST /v1/income': (request) => {
        created.push({ profile: request.headers.get('X-Mutaba3a-Profile'), body: request.body });
        return ok({ id: PAYMENT_ID, kind: 'received', customerId: null, amount: '120.00', currency: 'ILS', occurredOn: '2026-11-05', title: null, version: 1 }, 201);
      },
    });
    await user.click(await screen.findByTestId('client-book-record-income'));
    const drawer = await screen.findByRole('dialog');
    await user.type(await within(drawer).findByLabelText(/^Amount/), '120');
    await user.click(within(drawer).getByRole('button', { name: 'Save income' }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]?.profile).toBe(STUDIO);
    expect(created[0]?.body).toMatchObject({ kind: 'received', amount: '120.00', currency: 'ILS' });
    await waitFor(() => expect(stub.count('GET /v1/profile-entries')).toBeGreaterThan(1));
  });

  it('a received row opens the normal payment drawer with the office line, and Reverse is offered', async () => {
    const { user } = portal(`/client-books/${STUDIO}`, studio());
    const rowButton = await screen.findByRole('button', { name: /Consulting fee/ });
    expect(within(rowButton.closest('tr') as HTMLElement).getByRole('img', { name: 'Added by Haddad & Khoury' })).toBeInTheDocument();
    await user.click(rowButton);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByTestId('office-wrote-line')).toHaveTextContent(/Added by Haddad & Khoury · .* \d{2}:\d{2}/);
    expect(await within(drawer).findByRole('button', { name: /Reverse payment/ })).toBeInTheDocument();
  });

  it('changing the date sends the PATCH on the client’s profile', async () => {
    const patched: { profile: string | null }[] = [];
    const { user } = portal(`/client-books/${STUDIO}`, studio(), {
      [`PATCH /v1/payments/${PAYMENT_ID}`]: (request) => {
        patched.push({ profile: request.headers.get('X-Mutaba3a-Profile') });
        return ok({ ...PAYMENT, receivedOn: '2026-11-02', version: 3 });
      },
    });
    await user.click(await screen.findByRole('button', { name: /Consulting fee/ }));
    const drawer = await screen.findByRole('dialog');
    const date = await within(drawer).findByLabelText<HTMLInputElement>(/^(Date|Received on)$/);
    await user.clear(date);
    await user.type(date, '2026-11-02');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched).toEqual([{ profile: STUDIO }]));
  });

  it('adds no analytics event of its own', async () => {
    const { user } = portal(`/client-books/${STUDIO}`, studio());
    await user.click(await screen.findByTestId('client-book-record-income'));
    await screen.findByRole('dialog');
    expect(trackPortal.mock.calls.map((c) => (c as unknown[])[0])).not.toContain('client_book_income');
  });
});

describe('the Customers part (AC1)', () => {
  it('lists the client’s customers with the office mark, adds one and edits one on the client’s profile', async () => {
    const calls: { method: string; profile: string | null; body: unknown; ifMatch: string | null }[] = [];
    const { user } = portal(`/client-books/${STUDIO}`, studio(), {
      'POST /v1/customers': (request) => {
        calls.push({ method: 'POST', profile: request.headers.get('X-Mutaba3a-Profile'), body: request.body, ifMatch: null });
        return ok(nasser({ id: 'new-c', name: 'Salma Bakery' }), 201);
      },
      [`PATCH /v1/customers/${NASSER}`]: (request) => {
        calls.push({ method: 'PATCH', profile: request.headers.get('X-Mutaba3a-Profile'), body: request.body, ifMatch: request.headers.get('If-Match') });
        return ok(nasser({ name: 'Nasser & Sons', version: 5 }));
      },
    });
    await user.click(await screen.findByRole('radio', { name: 'Customers' }));
    const row = await screen.findByRole('button', { name: /Nasser Trading/ });
    expect(within(row.closest('tr') as HTMLElement).getByRole('img', { name: 'Added by Haddad & Khoury' })).toBeInTheDocument();

    await user.click(await screen.findByTestId('client-book-add-customer'));
    let drawer = await screen.findByRole('dialog');
    await user.type(within(drawer).getByLabelText(/^Name/), 'Salma Bakery');
    await user.click(within(drawer).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(calls[0]).toMatchObject({ profile: STUDIO, body: { name: 'Salma Bakery' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(await screen.findByRole('button', { name: /Nasser Trading/ }));
    drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByTestId('office-wrote-line')).toHaveTextContent('Added by Haddad & Khoury');
    const name = within(drawer).getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, 'Nasser & Sons');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ profile: STUDIO, ifMatch: '4', body: { name: 'Nasser & Sons' } });
  });
});

describe('read-only stays read-only (AC1)', () => {
  it('canWrite off: no Record income, no Customers part, and a received row opens nothing', async () => {
    const { user } = portal(`/client-books/${STUDIO}`, studio({ canWrite: false }));
    await screen.findByTestId('client-book-band');
    expect(screen.queryByTestId('client-book-record-income')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Customers' })).not.toBeInTheDocument();
    const row = await screen.findByText('Consulting fee');
    await user.click(row);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
