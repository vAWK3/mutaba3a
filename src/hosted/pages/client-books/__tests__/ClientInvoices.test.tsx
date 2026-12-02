import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-762 (desk v2, Part B): a client's issued invoices beside Entries. Read-only: the list, a pane with totals and a PDF
 * copy, and nothing that issues, cancels or corrects. Where the server refuses the read (the owner has no invoicing),
 * there is no Invoices part and no error.
 */
const STUDIO = '55555555-5555-4555-8555-555555555555';
const DOC = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const studio = {
  profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
  entriesThisMonth: 3, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 1, receiptsSince: 0, receiptsCantClaim: 0,
} as AccountantClientWithStats;
const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });
const doc = { id: DOC, docType: 'TAX_INVOICE', number: 7, displayNumber: null, documentDate: '2026-11-03', currency: 'ILS', gross: '1180.00', net: '1000.00', vat: '180.00', customer: { name: 'Layla Design' }, lines: [{ index: 0, description: 'Logo design' }] };

function book(routes: Record<string, Handler> = {}, path = `/client-books/${STUDIO}`) {
  const api = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [studio] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [studio] }),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/clients/vat-periods': () => fail(404, 'NOT_FOUND'),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-11-01', to: '2026-11-30', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [] }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a client\'s invoices (desk v2, Part B)', () => {
  it('shows an Invoices part beside Entries, lists the documents, and opens one read-only', async () => {
    const { user, router } = book({
      'GET /v1/issued-documents': () => ok({ items: [doc], nextCursor: null }),
      [`GET /v1/issued-documents/${DOC}`]: () => ok(doc),
    });
    await user.click(await screen.findByRole('radio', { name: 'Invoices' }));
    const table = await screen.findByRole('table', { name: 'Invoices' });
    expect(table).toHaveTextContent('Tax invoice 7');
    expect(table).toHaveTextContent('Layla Design');
    await user.click(within(table).getByRole('button', { name: 'Tax invoice 7' }));
    const pane = await screen.findByRole('dialog', { name: 'Tax invoice 7' });
    expect(pane).toHaveTextContent('Logo design');
    expect(within(pane).getByRole('button', { name: 'View PDF' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('view=invoices');
    for (const word of [/issue/i, /cancel/i, /credit/i, /edit/i]) expect(within(pane).queryByRole('button', { name: word })).toBeNull();
  });

  it('has no Invoices part, and no error, where the server refuses the read', async () => {
    book({ 'GET /v1/issued-documents': () => fail(404, 'NOT_FOUND') });
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Invoices' })).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says there are none in the period when the list is empty', async () => {
    const { user } = book({ 'GET /v1/issued-documents': () => ok({ items: [], nextCursor: null }) });
    await user.click(await screen.findByRole('radio', { name: 'Invoices' }));
    expect(await screen.findByText('No invoices in this period.')).toBeInTheDocument();
  });
});
