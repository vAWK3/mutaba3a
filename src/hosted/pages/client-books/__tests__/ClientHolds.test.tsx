import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClient, AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1952 part 2 (ADR-560): the accountant's desk shows the client's held issues with three choices, each asked once, and
 * decides nothing without a writing grant.
 */
const STUDIO = '55555555-5555-4555-8555-555555555555';
const KEY = 'held-key-1111-2222';

const studio = (over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats =>
  ({
    profileId: STUDIO,
    name: 'Studio',
    ownerName: 'Rana Haddad',
    sharedSince: '2026-10-12T09:00:00.000Z',
    profileType: 'business',
    status: 'active',
    endedReason: null,
    endedAt: null,
    entriesThisMonth: 0,
    lastActivityAt: null,
    ownerEmail: 'rana@studio.example',
    ownerPhone: null,
    contactPhone: null,
    lastFiled: null,
    invoicesSince: 0,
    receiptsSince: 0,
    receiptsCantClaim: 0,
    canWrite: true,
    ...over,
  }) as AccountantClientWithStats;

const hold = (over: Record<string, unknown> = {}) => ({
  heldKey: KEY,
  docType: 'TAX_INVOICE',
  documentDate: '2026-12-14',
  currency: 'ILS',
  grossMinor: '472000',
  customerName: 'Al-Nada Ltd',
  authorityMessage: 'החשבונית הוחזקה',
  status: 'HELD',
  decidedVia: null,
  decidedAt: null,
  createdAt: '2026-12-14T09:00:00.000Z',
  ...over,
});

function portal(holds: { holds: unknown[]; canWrite: boolean }, routes: Record<string, Handler> = {}, client = studio()) {
  const asAccountant = { ...me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]) };
  const row = { ...client } as Partial<AccountantClientWithStats>;
  delete row.entriesThisMonth;
  delete row.lastActivityAt;
  const stub = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant, user: { ...asAccountant.user, roles: { business: false, accountant: true } }, clients: [row as AccountantClient] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [client] }),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-12-01', to: '2026-12-31', bucket: 'month', asOf: '2026-12-14', dataSince: null, earlierData: false, buckets: [], currencies: [], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    [`GET /v1/clients/${STUDIO}/allocation-holds`]: () => ok(holds),
    ...routes,
  });
  return { ...renderPortal(`/client-books/${STUDIO}`), stub };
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

describe('the held issues on the accountant’s desk (ADR-560)', () => {
  it('lists each held invoice with its summary and the three choices, the original error collapsed', async () => {
    portal({ holds: [hold()], canWrite: true });
    const panel = await screen.findByTestId('client-holds');
    expect(within(panel).getByRole('heading', { name: 'Held invoices' })).toBeInTheDocument();
    const row = within(panel).getByTestId('client-hold');
    expect(row).toHaveTextContent('Tax invoice');
    expect(row).toHaveTextContent('Al-Nada Ltd');
    expect(row).toHaveTextContent('4,720.00');
    for (const name of ['Issue without a number', 'Ask for a review', 'Cancel the invoice']) expect(within(row).getByRole('button', { name })).toBeEnabled();
    expect(within(row).getByText('Show original error').closest('details')).not.toHaveAttribute('open');
  });

  it('each choice asks once, then sends the choice for the held key', async () => {
    const decisions: unknown[] = [];
    const { user, stub } = portal({ holds: [hold()], canWrite: true }, {
      [`POST /v1/clients/${STUDIO}/allocation-holds/${KEY}/decision`]: (request) => {
        decisions.push(request.body);
        return ok(hold({ status: 'CONTINUE_APPROVED', decidedVia: 'ACCOUNTANT' }));
      },
    });
    const panel = await screen.findByTestId('client-holds');
    await user.click(within(panel).getByRole('button', { name: 'Issue without a number' }));
    expect(decisions).toEqual([]);
    expect(within(panel).getByTestId('client-hold-confirm')).toHaveTextContent('Issue without a number?');
    await user.click(within(panel).getByTestId('client-hold-CONTINUE-confirm'));
    await waitFor(() => expect(decisions).toEqual([{ choice: 'CONTINUE' }]));
    await waitFor(() => expect(stub.count(`GET /v1/clients/${STUDIO}/allocation-holds`)).toBeGreaterThan(1));
  });

  it('Back out of a confirm sends nothing', async () => {
    const { user, stub } = portal({ holds: [hold()], canWrite: true });
    const panel = await screen.findByTestId('client-holds');
    await user.click(within(panel).getByRole('button', { name: 'Cancel the invoice' }));
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(stub.count(`POST /v1/clients/${STUDIO}/allocation-holds/${KEY}/decision`)).toBe(0);
    expect(within(panel).getByRole('button', { name: 'Cancel the invoice' })).toBeInTheDocument();
  });

  it('a hold already approved offers only Cancel; a review requested offers Issue without a number and Cancel', async () => {
    portal({ holds: [hold({ heldKey: 'approved-key-1', status: 'CONTINUE_APPROVED', decidedVia: 'ACCOUNTANT' }), hold({ heldKey: 'review-key-12', status: 'REVIEW_REQUESTED', decidedVia: 'ACCOUNTANT' })], canWrite: true });
    const rows = await screen.findAllByTestId('client-hold');
    expect(rows[0]).toHaveTextContent('Approved');
    expect(within(rows[0]!).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel the invoice']);
    expect(rows[1]).toHaveTextContent('Review requested');
    expect(within(rows[1]!).getAllByRole('button').map((b) => b.textContent)).toEqual(['Issue without a number', 'Cancel the invoice']);
  });

  it('is disabled while the grant does not write', async () => {
    portal({ holds: [hold()], canWrite: false });
    const panel = await screen.findByTestId('client-holds');
    for (const button of within(panel).getAllByRole('button')) expect(button).toBeDisabled();
  });

  it('shows nothing when the client has no open hold, or the server has no Tax Authority', async () => {
    const { stub } = portal({ holds: [], canWrite: true });
    await screen.findByTestId('client-book-band');
    await waitFor(() => expect(stub.count(`GET /v1/clients/${STUDIO}/allocation-holds`)).toBe(1));
    expect(screen.queryByTestId('client-holds')).toBeNull();
  });

  it('says Not saved when the decision fails, and keeps the hold', async () => {
    const { user } = portal({ holds: [hold()], canWrite: true }, { [`POST /v1/clients/${STUDIO}/allocation-holds/${KEY}/decision`]: () => fail(502, 'TAX_AUTHORITY_UNAVAILABLE') });
    const panel = await screen.findByTestId('client-holds');
    await user.click(within(panel).getByRole('button', { name: 'Ask for a review' }));
    await user.click(within(panel).getByTestId('client-hold-FURTHER_OBJECTION-confirm'));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Not saved.');
    expect(within(panel).getByTestId('client-hold')).toBeInTheDocument();
  });
});
