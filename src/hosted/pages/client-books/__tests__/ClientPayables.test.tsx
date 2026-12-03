import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-799 (TD-390): a firm client's "We owe" in the accountant's client book. Per currency, read-only; nothing at all where
 * the profile is not a firm or the server refuses the read.
 */
const STUDIO = '55555555-5555-4555-8555-555555555555';
const studio = {
  profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
  entriesThisMonth: 3, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 1, receiptsSince: 0, receiptsCantClaim: 0,
} as AccountantClientWithStats;
const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });
const block = (currency: string, outstanding: string, overdue: string) => ({ currency, outstanding, overdue, openBills: 2, overdueBills: 1, aging: { notDue: '0.00', days1To30: overdue, days31To60: '0.00', days60Plus: '0.00' } });

function book(routes: Record<string, Handler> = {}) {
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
    'GET /v1/issued-documents': () => fail(404, 'NOT_FOUND'),
    ...routes,
  });
  return { ...renderPortal(`/client-books/${STUDIO}`), api };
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

describe('a firm client\'s We owe in the client book (MUT-799)', () => {
  it('shows We owe and Overdue per currency, never summed', async () => {
    book({ 'GET /v1/summaries/payables': () => ok({ asOf: '2026-11-06', currencies: [block('ILS', '117.00', '50.00'), block('JOD', '20.500', '0.000')] }) });
    const strip = await screen.findByTestId('client-payables');
    expect(strip).toHaveTextContent('117.00');
    expect(strip).toHaveTextContent('50.00');
    expect(strip).toHaveTextContent('20.500');
    expect(strip.querySelectorAll('dl')).toHaveLength(2);
  });

  it('shows nothing, and no error, where the profile is not a firm', async () => {
    book({ 'GET /v1/summaries/payables': () => fail(409, 'CONFLICT') });
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(screen.queryByTestId('client-payables')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
