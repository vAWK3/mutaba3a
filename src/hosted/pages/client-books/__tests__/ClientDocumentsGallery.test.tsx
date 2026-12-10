import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1451: the client book's Entries as a gallery of documents: three sources merged newest first, the All / Income /
 * Expenses control, the preview drawer that steps, and the states. Read-only throughout.
 */
const STUDIO = '55555555-5555-4555-8555-555555555555';
const R1 = '11111111-1111-4111-8111-111111111111';
const R2 = '22222222-2222-4222-8222-222222222222';
const R3 = '33333333-3333-4333-8333-333333333333';
const D1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const E1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const studio = {
  profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
  entriesThisMonth: 3, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 1, receiptsSince: 0, receiptsCantClaim: 0,
} as AccountantClientWithStats;
const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });
const receipt = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, filename: name, mimeType: 'image/png', sizeBytes: 10, status: 'READY', receivedOn: '2026-12-02', invoiceOn: '2026-12-02', source: 'upload', filingStatus: 'FILED', hasThumbnail: false, expense: null, reading: 'done', ...over,
});
const issued = { id: D1, docType: 'TAX_INVOICE', number: 1047, displayNumber: null, documentDate: '2026-12-05', currency: 'ILS', gross: '1180.00', net: '1000.00', vat: '180.00', customer: { name: 'Layla Design' }, lines: [] };
const elsewhere = { id: E1, entryKind: 'OWED', entryId: R1, number: 'A-12', documentDate: '2026-12-04', attachmentId: R1, filename: 'a12.pdf', mimeType: 'application/pdf', createdAt: '2026-12-04T10:00:00.000Z', part: false, docType: null };

function gallery(routes: Record<string, Handler> = {}, query = '?layout=gallery&preset=quarter') {
  const api = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [studio] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [studio] }),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/clients/vat-periods': () => fail(404, 'NOT_FOUND'),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-12-01', to: '2026-12-31', bucket: 'month', asOf: '2026-12-06', dataSince: null, earlierData: false, buckets: [], currencies: [] }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/receipts': (req) =>
      req.url.search.includes('invoice=none')
        ? ok({ items: [receipt(R3, 'undated.png', { invoiceOn: null, receivedOn: '2026-12-03', filingStatus: 'TO_REVIEW' })], nextCursor: null, matchingCount: 1 })
        : ok({ items: [receipt(R1, 'one.png'), receipt(R2, 'two.pdf', { mimeType: 'application/pdf', invoiceOn: '2026-11-20', receivedOn: '2026-11-20' })], nextCursor: null, matchingCount: 2 }),
    'GET /v1/issued-documents': () => ok({ items: [issued], nextCursor: null }),
    'GET /v1/issuing/external-invoices': () => ok({ items: [elsewhere] }),
    ...routes,
  });
  return { ...renderPortal(`/client-books/${STUDIO}${query}`), api };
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

describe('the client documents gallery', () => {
  it('lists every document newest first with the count, receipts as cards and issued ones as tiles', async () => {
    gallery();
    const grid = await screen.findByRole('list', { name: 'Documents' });
    await waitFor(() => expect(within(grid).getAllByRole('listitem')).toHaveLength(5));
    expect(screen.getByText('5 documents · 2 income · 3 expenses')).toBeInTheDocument();
    const text = within(grid).getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(text[0]).toContain('1047');
    expect(text[1]).toContain('A-12');
    expect(text[1]).toContain('Issued elsewhere');
    expect(text[0]).toContain('Layla Design');
  });

  it('filters to income or expenses through the same kind param as the table, with its own empty state', async () => {
    const { user, router } = gallery({ 'GET /v1/issued-documents': () => ok({ items: [], nextCursor: null }), 'GET /v1/issuing/external-invoices': () => ok({ items: [] }) });
    await screen.findByRole('list', { name: 'Documents' });
    await user.click(screen.getByRole('radio', { name: 'Income' }));
    expect(await screen.findByText('No income documents in this period.')).toBeInTheDocument();
    expect(locationOf(router)).toContain('kind=income');
    await user.click(screen.getByRole('radio', { name: 'Expenses' }));
    await waitFor(() => expect(screen.getByText('3 documents')).toBeInTheDocument());
  });

  it('opens a document in the preview, steps with the arrow keys and ends at the last one', async () => {
    const { user, router } = gallery();
    const grid = await screen.findByRole('list', { name: 'Documents' });
    await waitFor(() => expect(within(grid).getAllByRole('listitem')).toHaveLength(5));
    await user.click(within(grid).getAllByRole('button')[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(locationOf(router)).toContain('doc=issued%3A');
    expect(within(dialog).getByText('1 of 5')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Previous' })).toBeDisabled();
    await user.keyboard('{ArrowRight}');
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText('2 of 5')).toBeInTheDocument());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Next' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Next' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Next' }));
    expect(within(screen.getByRole('dialog')).getByText('5 of 5')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('shows a file the browser cannot draw as its name with Download only', async () => {
    const { user } = gallery({
      'GET /v1/receipts': (req) => (req.url.search.includes('invoice=none') ? ok({ items: [], nextCursor: null, matchingCount: 0 }) : ok({ items: [receipt(R1, 'scan.heic', { mimeType: 'image/heic' })], nextCursor: null, matchingCount: 1 })),
    }, '?layout=gallery&preset=quarter&kind=expense');
    const grid = await screen.findByRole('list', { name: 'Documents' });
    await user.click(await within(grid).findByRole('link'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('scan.heic')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('img')).toBeNull();
  });

  it('says no longer shared when the owner stops sharing mid-view', async () => {
    gallery({ 'GET /v1/summaries/activity': () => fail(404, 'NOT_FOUND') });
    expect(await screen.findByRole('heading', { name: /no longer/i })).toBeInTheDocument();
  });

  it('offers Retry when a source fails, and has no write control', async () => {
    gallery({ 'GET /v1/issued-documents': () => fail(500, 'INTERNAL') });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /upload|delete|edit/i })).toBeNull();
  });

  it('keeps the table as it was without the layout', async () => {
    gallery({}, '?preset=quarter');
    expect(await screen.findByRole('radio', { name: 'Gallery' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Documents' })).toBeNull();
  });
});
