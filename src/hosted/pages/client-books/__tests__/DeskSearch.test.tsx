import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-1408 (epic MUT-1400): the desk's search over every identifier, the lit cell, the full-ID lookup, and the Who step's search. */

const { trackPortal, trackClientSearch } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}), trackClientSearch: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal, trackClientSearch }));

const AMAL = '55555555-5555-4555-8555-555555555555';
const SAFA = '66666666-6666-4666-8666-666666666666';

const row = (profileId: string, name: string, over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats =>
  ({ profileId, name, ownerName: name, sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, needsPlan: false, entriesThisMonth: 1, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, viaPartnerLink: false, ...over }) as AccountantClientWithStats;

const amal = row(AMAL, 'أمل للتصميم', { ownerName: 'أحمد حداد', clientNumber: 204, identity: { legalName: 'Amal Design Ltd', tradeName: 'Amal', businessType: 'COMPANY', companyNumber: '515234567', idLast4: null, withholdingFileNumber: '912345678', changedByClient: [] } as never });
const safa = row(SAFA, 'Safa Garage', { ownerName: 'Samer Safa', clientNumber: 105, identity: { legalName: 'Safa Garage', tradeName: null, businessType: 'LICENSED', companyNumber: null, idLast4: '6782', withholdingFileNumber: null, changedByClient: [] } as never });
const asAccountant = (m: ReturnType<typeof me>) => {
  const out = { ...m, user: { ...m.user, roles: { business: false, accountant: true }, features: ['client_identity'] } };
  return out;
};

let lookups: Record<string, AccountantClientWithStats[]> = {};

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': (req) => (req.url.searchParams.get('idNumber') ? ok({ items: lookups[req.url.searchParams.get('idNumber')!] ?? [] }) : ok({ items: [amal, safa] })),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  lookups = {};
  trackPortal.mockClear();
  trackClientSearch.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const rowsOf = () => within(screen.getByRole('table', { name: 'Client books' })).getAllByRole('row');

describe('the desk search', () => {
  it('lights nothing while nothing is searched', async () => {
    portal('/client-books');
    const table = await screen.findByRole('table', { name: 'Client books' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(table.querySelectorAll('mark.hp-desk-hit')).toHaveLength(0);
  });

  it('uses the new placeholder only where the server has the flag, and finds a client by its number', async () => {
    const { user } = portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    await user.type(screen.getByPlaceholderText('Client, document number, customer or amount'), '204');
    await waitFor(() => expect(rowsOf()).toHaveLength(2));
    expect(rowsOf()[1]).toHaveTextContent('أمل للتصميم');
    // MUT-1631: the number has a column, so its cell is lit and no hint repeats it under the name
    expect(rowsOf()[1]!.querySelector('mark.hp-desk-hit')).toHaveTextContent('204');
    expect(within(rowsOf()[1]!).queryByTestId('desk-match-hint')).toBeNull();
  });

  it('finds a client by company number, withholding file and ID last four, and says nothing it does not hold', async () => {
    const { user } = portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    const box = screen.getByPlaceholderText('Client, document number, customer or amount');
    await user.type(box, '515-234');
    await waitFor(() => expect(rowsOf()).toHaveLength(2));
    await user.clear(box);
    await user.type(box, '912345');
    await waitFor(() => expect(rowsOf()[1]).toHaveTextContent('أمل للتصميم'));
    await user.clear(box);
    await user.type(box, '6782');
    await waitFor(() => expect(rowsOf()[1]).toHaveTextContent('Safa Garage'));
    expect(rowsOf()[1]!.querySelector('mark.hp-desk-hit')).toHaveTextContent('•••••6782');
    expect(within(rowsOf()[1]!).queryByTestId('desk-match-hint')).toBeNull();
  });

  it('lets احمد find أحمد, and lights the cell that matched', async () => {
    const { user } = portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    await user.type(screen.getByPlaceholderText('Client, document number, customer or amount'), 'احمد');
    await waitFor(() => expect(rowsOf()).toHaveLength(2));
    expect(rowsOf()[1]!.querySelector('mark.hp-desk-hit')).toHaveTextContent('أحمد حداد');
  });

  it('asks the server for a full ID no loaded row holds, shows its row, and counts the search without the query', async () => {
    lookups = { '123456782': [safa] };
    const { user, api } = portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    await user.type(screen.getByPlaceholderText('Client, document number, customer or amount'), '123456782');
    await waitFor(() => expect(api.calls.some((c) => c.url.searchParams.get('idNumber') === '123456782')).toBe(true));
    await waitFor(() => expect(rowsOf()).toHaveLength(2));
    expect(rowsOf()[1]).toHaveTextContent('Safa Garage');
    await waitFor(() => expect(trackClientSearch).toHaveBeenCalledWith('id_lookup', 'desk'), { timeout: 3000 });
    for (const call of trackClientSearch.mock.calls) expect(JSON.stringify(call)).not.toContain('123456782');
  });

  it('says there is no match, once the lookup finds nobody', async () => {
    const { user } = portal('/client-books');
    await screen.findByRole('table', { name: 'Client books' });
    await user.type(screen.getByPlaceholderText('Client, document number, customer or amount'), '111111111');
    expect(await screen.findByText('No client book matches “111111111”.')).toBeInTheDocument();
  });
});
