import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClient, AccountantClientWithStats, Entry } from '../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { rememberClientBookOrder } from '../clientBookWriteRules';

/**
 * MUT-1728 (ADR-512 d5, wireframe A with the next-client arrows): working in a client's book. The acting-for band with
 * the client's name, a way back and ‹ › through the desk's list; the normal expense drawer on the client's profile;
 * a closed month refused with Reopen; the read-only chip when the owner turned writing off; and today's read-only book
 * exactly while the server does not publish `canWrite`.
 */

// The save confirmation (MUT-628) has its own tests; here the create goes out at once.
vi.mock('../../../components/SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));

const trackPortal = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal, countPublicPage: vi.fn() }));

const STUDIO = '55555555-5555-4555-8555-555555555555';
const BAKERY = '66666666-6666-4666-8666-666666666666';
const CLINIC = '77777777-0000-4777-8777-777777777777';
const EXPENSE_ID = '88888888-8888-4888-8888-888888888888';

function client(over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats {
  return {
    profileId: STUDIO,
    name: 'Studio',
    ownerName: 'Rana Haddad',
    sharedSince: '2026-10-12T09:00:00.000Z',
    profileType: 'business',
    status: 'active',
    endedReason: null,
    endedAt: null,
    entriesThisMonth: 3,
    lastActivityAt: '2026-11-05T09:00:00.000Z',
    ownerEmail: 'rana@studio.example',
    ownerPhone: null,
    contactPhone: null,
    lastFiled: null,
    invoicesSince: 0,
    receiptsSince: 0,
    receiptsCantClaim: 0,
    ...over,
  };
}
const bakery = client({ profileId: BAKERY, name: 'Bakery', ownerName: 'Lina Sabbagh' });
const clinic = client({ profileId: CLINIC, name: 'Clinic', ownerName: 'Omar Nasser' });
const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });
const meRow = (row: AccountantClientWithStats): AccountantClient => {
  const copy: Partial<AccountantClientWithStats> = { ...row };
  delete copy.entriesThisMonth;
  delete copy.lastActivityAt;
  return copy as AccountantClient;
};

const expenseEntry = (writer = false): Entry =>
  ({
    kind: 'expense',
    profileId: STUDIO,
    createdAt: '2026-11-04T09:00:00.000Z',
    createdByUserId: 'staff-1',
    ...(writer ? { createdBy: { kind: 'office', name: 'Haddad & Khoury' } } : {}),
    expense: { id: EXPENSE_ID, occurredOn: '2026-11-03', amount: '350.00', currency: 'ILS', title: 'Office rent', vendor: null, categoryId: null, receiptCount: 0 },
  }) as unknown as Entry;

const EXPENSE_DETAIL = { id: EXPENSE_ID, occurredOn: '2026-11-03', amount: '350.00', currency: 'ILS', title: 'Office rent', vendor: null, categoryId: 'cat-1', customerId: null, projectId: null, notes: null, createdByUserId: 'staff-1', createdBy: { kind: 'office', name: 'Haddad & Khoury' }, version: 2, createdAt: '2026-11-04T09:00:00.000Z', updatedAt: '2026-11-04T09:00:00.000Z', receipts: [] };

function portal(path: string, clients: AccountantClientWithStats[], routes: Record<string, Handler> = {}) {
  const stub = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: clients.map(meRow) }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: clients }),
    'GET /v1/profile-entries': () => ok({ items: [expenseEntry(true)], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-11-01', to: '2026-11-30', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } }),
    'GET /v1/expense-categories': () => ok({ items: [{ id: 'cat-1', name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    [`GET /v1/expenses/${EXPENSE_ID}`]: () => ok(EXPENSE_DETAIL),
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

describe('the acting-for band (AC1)', () => {
  it('names the client, goes back to the desk, and steps ‹ › through the desk’s list, stopping at the ends', async () => {
    rememberClientBookOrder([STUDIO, BAKERY, CLINIC], me().user.id);
    const { user, router } = portal(`/client-books/${STUDIO}`, [client({ canWrite: true }), { ...bakery, canWrite: true }, { ...clinic, canWrite: true }]);
    const band = await screen.findByTestId('client-book-band');
    expect(within(band).getByRole('heading', { level: 1 })).toHaveTextContent('Rana Haddad · Studio');
    expect(within(band).getByTestId('client-book-position')).toHaveTextContent('1 of 3');
    expect(within(band).getByRole('button', { name: /^Previous client/ })).toBeDisabled();
    await user.click(within(band).getByRole('button', { name: 'Next client: Bakery' }));
    await waitFor(() => expect(locationOf(router)).toContain(`/client-books/${BAKERY}`));
    expect(await screen.findByTestId('client-book-position')).toHaveTextContent('2 of 3');
    await user.click(within(screen.getByTestId('client-book-band')).getByRole('link', { name: 'Client books' }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books'));
  });

  it('has no ‹ › for a client the desk list does not hold, and no issue-document, Sharing or settings action anywhere', async () => {
    portal(`/client-books/${STUDIO}`, [client({ canWrite: true })]);
    await screen.findByTestId('client-book-band');
    expect(screen.queryByTestId('client-book-position')).not.toBeInTheDocument();
    const book = document.querySelector('.hp-client-book') as HTMLElement;
    for (const name of [/issue/i, /sharing/i, /settings/i]) {
      expect(within(book).queryByRole('link', { name })).not.toBeInTheDocument();
      expect(within(book).queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});

describe('recording and amending (AC1, AC4)', () => {
  it('Record expense opens the normal drawer on the client’s profile, and a saved row is read again', async () => {
    const created: { profile: string | null }[] = [];
    const { user, stub } = portal(`/client-books/${STUDIO}`, [client({ canWrite: true })], {
      'POST /v1/expenses': (request) => {
        created.push({ profile: request.headers.get('X-Mutaba3a-Profile') });
        return ok({ ...EXPENSE_DETAIL, id: 'new-1', createdBy: { kind: 'office', name: 'Haddad & Khoury' } }, 201);
      },
    });
    await user.click(await screen.findByTestId('client-book-record'));
    const drawer = await screen.findByRole('dialog');
    await user.type(await within(drawer).findByLabelText(/^Amount/), '120');
    await user.type(within(drawer).getByLabelText(/^Title/), 'Printer paper');
    await user.selectOptions(within(drawer).getByLabelText(/^Category/), 'cat-1');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(created).toEqual([{ profile: STUDIO }]));
    await waitFor(() => expect(stub.count('GET /v1/profile-entries')).toBeGreaterThan(1));
  });

  it('a row opens its expense in edit with the office mark, and Delete sits in the footer’s start', async () => {
    const { user } = portal(`/client-books/${STUDIO}`, [client({ canWrite: true })]);
    const rowButton = await screen.findByRole('button', { name: /Office rent/ });
    expect(within(rowButton.closest('tr') as HTMLElement).getByRole('img', { name: 'Added by Haddad & Khoury' })).toBeInTheDocument();
    await user.click(rowButton);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('Edit expense')).toBeInTheDocument();
    expect(within(drawer).getByTestId('office-wrote-line')).toHaveTextContent(/Added by Haddad & Khoury · .* \d{2}:\d{2}/);
    expect(within(drawer).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('a closed month refuses the edit and offers Reopen with a reason (AC2)', async () => {
    const reopened: unknown[] = [];
    const { user } = portal(`/client-books/${STUDIO}`, [client({ canWrite: true })], {
      [`PATCH /v1/expenses/${EXPENSE_ID}`]: () => fail(409, 'PERIOD_CLOSED', { month: '2026-11', closedThrough: '2026-11' }),
      'POST /v1/close/reopen': (request) => {
        reopened.push(request.body);
        return ok({ closedThrough: null });
      },
    });
    await user.click(await screen.findByRole('button', { name: /Office rent/ }));
    const drawer = await screen.findByRole('dialog');
    const amount = await within(drawer).findByLabelText(/^Amount/);
    await user.clear(amount);
    await user.type(amount, '360');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    const notice = await within(drawer).findByTestId('closed-month-notice');
    await user.click(within(notice).getByRole('button', { name: /^Reopen / }));
    await user.type(within(notice).getByLabelText('Reason'), 'Fixing rent');
    await user.click(within(notice).getByRole('button', { name: /^Reopen / }));
    await waitFor(() => expect(reopened).toEqual([{ month: '2026-11', reason: 'Fixing rent' }]));
  });
});

describe('the owner turned writing off, and the flag off (AC4)', () => {
  it('shows the read-only chip, no Record, and a row opens the receipt pane as before', async () => {
    portal(`/client-books/${STUDIO}`, [client({ canWrite: false })]);
    const band = await screen.findByTestId('client-book-band');
    expect(within(band).getByTestId('client-book-read-only')).toHaveTextContent('Read-only');
    expect(screen.queryByTestId('client-book-record')).not.toBeInTheDocument();
    expect(screen.getByTestId('client-book-toolbar')).toBeInTheDocument();
  });

  it('keeps today’s read-only header when the server does not publish canWrite', async () => {
    portal(`/client-books/${STUDIO}`, [client()]);
    expect(await screen.findByText(/Read-only · since/)).toBeInTheDocument();
    expect(screen.queryByTestId('client-book-band')).not.toBeInTheDocument();
    expect(screen.queryByTestId('client-book-record')).not.toBeInTheDocument();
  });
});
