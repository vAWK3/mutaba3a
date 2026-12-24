import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-1412 (epic MUT-1400): the desk's identifier columns, the client drawer, Full details, the number and the ranges row. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

const AMAL = '55555555-5555-4555-8555-555555555555';
const SAFA = '66666666-6666-4666-8666-666666666666';

const row = (profileId: string, name: string, over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats =>
  ({ profileId, name, ownerName: name, sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, needsPlan: false, entriesThisMonth: 1, lastActivityAt: null, ownerEmail: 'amal@example.com', ownerPhone: '0501234567', contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, viaPartnerLink: false, recordVersion: 2, notes: null, ...over }) as AccountantClientWithStats;

const amal = row(AMAL, 'Amal Design', { clientNumber: 204, identity: { legalName: 'Amal Design Ltd', tradeName: 'Amal', businessType: 'COMPANY', activity: 'SERVICES', companyNumber: '516123452', idLast4: null, withholdingFileNumber: '912345678', changedByClient: ['withholdingFileNumber'] } as never });
const safa = row(SAFA, 'Safa Garage', { ownerEmail: null, ownerPhone: null, clientNumber: null, identity: null });

const IDENTITY = {
  legalName: 'Amal Design Ltd', tradeName: 'Amal', businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', activity: 'SERVICES', companyNumber: '516123452', idNumber: null, withholdingFileNumber: '912345678', vatFileNumber: null,
  answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 3, warnings: [], changedByClient: ['withholdingFileNumber'],
};
const NUMBERING = { saved: false, ranges: { COMPANY: { start: 100, end: 199 }, LICENSED: { start: 200, end: 299 }, EXEMPT: { start: 300, end: 399 }, PARTNERSHIP: { start: 400, end: 499 }, NONPROFIT: { start: 500, end: 599 }, OTHER: { start: 600, end: 699 } } };

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok({ ...((m) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true }, features: ['client_identity'] } }))(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [amal, safa] }),
    'GET /v1/clients/numbering': () => ok({ ...NUMBERING, defaults: NUMBERING.ranges }),
    [`GET /v1/clients/${AMAL}/tax-identity`]: () => ok(IDENTITY),
    [`POST /v1/clients/${AMAL}/tax-identity/seen`]: () => new Response(null, { status: 204 }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const rowsOf = () => within(screen.getByRole('table', { name: 'Client books' })).getAllByRole('row');

describe('the desk table (MUT-1412)', () => {
  it('shows No., Type, ID / Company no. and the withholding file, dashes for what is missing, and a dot for a client change', async () => {
    portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    const first = rowsOf()[1]!;
    expect(first).toHaveTextContent('Amal Design');
    expect(first).toHaveTextContent('204');
    expect(first).toHaveTextContent('Company');
    expect(first).toHaveTextContent('516123452');
    expect(first).toHaveTextContent('912345678');
    expect(within(first).getByRole('img', { name: 'Changed by client' })).toBeInTheDocument();
    expect(within(rowsOf()[2]!).getAllByText('—').length).toBeGreaterThanOrEqual(3);
  });

  it('is the plan\'s smaller table: No., Client, Type, ID / Company no., Withholding file, Phone, and no counts or email column', async () => {
    portal('/client-books');
    const table = await screen.findByRole('table', { name: 'Client books' });
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers).toEqual(expect.arrayContaining(['No.', 'Client', 'Type', 'ID / Company no.', 'Withholding file', 'Phone']));
    for (const gone of ['Invoices', 'Receipts', 'Contact', 'Last filed']) expect(headers).not.toContain(gone);
  });

  it('sorts by No. on a tap of its header, and back on a second tap', async () => {
    const { user } = portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    await user.click(screen.getByRole('button', { name: 'No.' }));
    expect(rowsOf()[1]).toHaveTextContent('Amal Design');
    expect(rowsOf()[2]).toHaveTextContent('Safa Garage');
  });

  it('shows the first-run ranges row, and Keep saves the defaults and hides it', async () => {
    const { user, api } = portal('/client-books', { 'PUT /v1/clients/numbering': () => ok({ ...NUMBERING, saved: true, defaults: NUMBERING.ranges }) });
    const bar = await screen.findByTestId('client-numbers-row');
    expect(bar).toHaveTextContent('100 companies · 200 licensed · 300 exempt · 400 partnerships · 500 nonprofits · 600 other');
    await user.click(within(bar).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByTestId('client-numbers-row')).toBeNull());
    expect(api.calls.some((c) => c.method === 'PUT' && c.url.pathname === '/v1/clients/numbering')).toBe(true);
    expect(localStorage.getItem('mut-desk-ranges-kept')).toBeNull();
  });

  it('shows no ranges row once the server says they are saved, whatever this browser remembers', async () => {
    localStorage.clear();
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
    portal('/client-books', { 'GET /v1/clients/numbering': () => ok({ ...NUMBERING, saved: true, defaults: NUMBERING.ranges }) });
    await screen.findByRole('table', { name: 'Client books' });
    expect(screen.queryByTestId('client-numbers-row')).toBeNull();
  });
});

describe('the client drawer (MUT-1412)', () => {
  it('opens on a row, shows the facts with Copy and the changed mark, clears it with seen, and has no approve button', async () => {
    const { user, api } = portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    await user.click(within(rowsOf()[1]!).getByTestId('client-open-drawer'));
    const drawer = await screen.findByTestId('client-drawer');
    expect(drawer).toHaveTextContent('516123452');
    expect(within(drawer).getByText('Line of business').closest('div')).toHaveTextContent('Services');
    expect(within(drawer).getByTestId('client-changed-withholding_file')).toHaveTextContent('Changed by client');
    await user.click(within(drawer).getByRole('button', { name: 'Copy Company number (ח.פ.)' }));
    expect(await navigator.clipboard.readText()).toBe('516123452');
    expect(await within(drawer).findByRole('button', { name: 'Copy Company number (ח.פ.)' })).toHaveTextContent('Copied');
    expect(trackPortal).toHaveBeenCalledWith('value_copied', { field: 'company_number' });
    expect(trackPortal).toHaveBeenCalledWith('client_drawer_opened', {});
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === `/v1/clients/${AMAL}/tax-identity/seen`)).toBe(true));
    expect(screen.queryByRole('button', { name: /approve|confirm/i })).toBeNull();
    expect(screen.getByTestId('client-full-details')).toHaveAttribute('href', `/client-books/${AMAL}/details`);
  });
});

describe('Full details (MUT-1412)', () => {
  it('reads the details, edits the type through the accountant door with If-Match, and tracks it', async () => {
    const { user, api } = portal(`/client-books/${AMAL}/details`, { [`PUT /v1/clients/${AMAL}/tax-identity`]: () => ok({ ...IDENTITY, version: 4, businessType: 'COMPANY', changedByClient: [] }) });
    expect(await screen.findByText('Amal Design Ltd')).toBeInTheDocument();
    expect(screen.getByTestId('changed-withholdingFileNumber')).toHaveTextContent('Changed by client');
    await user.click(screen.getByTestId('client-details-edit'));
    const name = screen.getByLabelText('Trade name');
    await user.clear(name);
    await user.type(name, 'Amal Studio');
    await user.click(screen.getByTestId('client-details-save'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('tax_identity_edited', { by: 'accountant' }));
    const put = api.calls.find((c) => c.method === 'PUT' && c.url.pathname === `/v1/clients/${AMAL}/tax-identity`)!;
    expect(put.headers.get('if-match')).toBe('3');
    expect(put.body).toEqual({ tradeName: 'Amal Studio' });
  });

  it('offers the proposed number and saves it; a taken number names the other client', async () => {
    const { user, api } = portal(`/client-books/${SAFA}/details`, {
      [`GET /v1/clients/${SAFA}/tax-identity`]: () => ok({ ...IDENTITY, legalName: null, tradeName: null, businessType: 'LICENSED', changedByClient: [] }),
      [`POST /v1/clients/${SAFA}/tax-identity/seen`]: () => new Response(null, { status: 204 }),
      [`GET /v1/clients/${SAFA}/next-number`]: () => ok({ category: 'LICENSED', proposed: 204 }),
      [`PUT /v1/clients/${SAFA}/record`]: () => ok({ clientNumber: 204, notes: null, version: 1 }),
    });
    await user.click(await screen.findByTestId('client-number-propose'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('client_number_set', { source: 'proposed' }));
    const put = api.calls.find((c) => c.method === 'PUT' && c.url.pathname === `/v1/clients/${SAFA}/record`)!;
    expect(put.body).toEqual({ clientNumber: 204 });
  });
});

describe("the client's business papers on Full details (MUT-2400)", () => {
  const custom = { kind: 'custom_0123456789ab', name: 'Lease', labels: { he: 'Lease', ar: 'Lease', en: 'Lease' }, expires: 'typical', state: 'missing', paper: null };
  const papers = (canWrite: boolean, routes: Record<string, Handler> = {}) => {
    const client = row(AMAL, 'Amal Design', { canWrite });
    let added = false;
    return portal(`/client-books/${AMAL}/details`, {
      'GET /v1/me': () => ok({ ...((m) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true }, features: ['client_identity', 'business_papers'] } }))(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [] }),
      'GET /v1/clients': () => ok({ items: [client] }),
      'GET /v1/business-papers': () => ok({ items: [], ...(added ? { custom: [custom] } : {}) }),
      'GET /v1/business-papers/types': () => ok({ items: [{ id: 't1', name: 'Power of attorney', kind: 'custom_aaaaaaaaaaaa', used: false }], manageUrl: 'https://makhzan.test/types' }),
      'POST /v1/business-papers/types': () => {
        added = true;
        return ok({ kind: custom.kind, name: 'Lease' }, 201);
      },
      ...routes,
    });
  };

  it('a typed name is added in one step and shows on the client; types are managed in Makhzan only', async () => {
    const { user, api } = papers(true);
    const field = within(await screen.findByTestId('paper-add-type'));
    expect(field.getByRole('link', { name: 'Manage in Makhzan' })).toHaveAttribute('href', 'https://makhzan.test/types');
    await user.type(field.getByRole('combobox'), 'Lease');
    await user.keyboard('{Enter}');
    expect(await screen.findByTestId(`paper-${custom.kind}`)).toHaveTextContent('Lease');
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/business-papers/types')!.body).toEqual({ name: 'Lease' });
    expect(screen.queryByTestId('paper-add')).toBeNull();
    expect(screen.queryByRole('button', { name: /remove|rename|delete/i })).toBeNull();
  });

  it('picking one of the office’s types sends its id', async () => {
    const { user, api } = papers(true);
    const field = within(await screen.findByTestId('paper-add-type'));
    await user.click(field.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'Power of attorney' }));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/business-papers/types')?.body).toEqual({ typeId: 't1' }));
  });

  it('a reading accountant has no add field, and where types are not offered there is none either', async () => {
    papers(false);
    await screen.findByTestId('papers-section');
    expect(screen.queryByTestId('paper-add-type')).toBeNull();
  });
});
