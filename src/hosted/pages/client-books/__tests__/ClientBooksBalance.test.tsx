import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { booksLines } from '../clientBooksBalanceRules';

/**
 * MUT-2071 (Basel 2026-12-15, option A): a business client's book shows Receivables (from the tax invoice onward),
 * Billed without a tax invoice when not zero, Payables and the period's VAT, under business terms only.
 */
const STUDIO = '55555555-5555-4555-8555-555555555555';
const client = (profileType: 'business' | 'personal') =>
  ({
    profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType, status: 'active', endedReason: null, endedAt: null,
    entriesThisMonth: 3, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 1, receiptsSince: 0, receiptsCantClaim: 0,
  }) as AccountantClientWithStats;
const block = (currency: string, over: Record<string, string> = {}) => ({ currency, receivables: '1180.00', billedWithoutTaxInvoice: '0.00', payables: '200.00', outputVat: '180.00', inputVat: '34.00', inputVatWithTaxInvoice: '17.00', ...over });

function book(options: { terms?: boolean; type?: 'business' | 'personal'; routes?: Record<string, Handler> } = {}) {
  const studio = client(options.type ?? 'business');
  const base = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  const features = [...base.user.features, ...(options.terms === false ? [] : ['business_terms'])];
  const api = stubApi({
    'GET /v1/me': () => ok({ ...base, user: { ...base.user, features, roles: { business: false, accountant: true } }, clients: [studio] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [studio] }),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/clients/vat-periods': () => fail(404, 'NOT_FOUND'),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-11-01', to: '2026-11-30', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [] }),
    'GET /v1/summaries/payables': () => fail(409, 'CONFLICT'),
    'GET /v1/summaries/books': () => ok({ from: '2026-11-01', to: '2026-11-30', vatExempt: false, currencies: [block('ILS')] }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/issued-documents': () => fail(404, 'NOT_FOUND'),
    ...options.routes,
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

describe('booksLines (MUT-2071)', () => {
  it('Billed without a tax invoice only when not zero; an exempt dealer has no VAT lines', () => {
    expect(booksLines(block('ILS'), false)).toEqual(['receivables', 'payables', 'outputVat', 'inputVat']);
    expect(booksLines(block('ILS', { billedWithoutTaxInvoice: '590.00' }), false)).toEqual(['receivables', 'billedWithoutTaxInvoice', 'payables', 'outputVat', 'inputVat']);
    expect(booksLines(block('JOD', { billedWithoutTaxInvoice: '0.000' }), true)).toEqual(['receivables', 'payables']);
  });
});

describe('the books band in a business client\'s book (MUT-2071)', () => {
  it('shows Receivables, Billed without a tax invoice, Payables and the VAT lines, per currency', async () => {
    book({ routes: { 'GET /v1/summaries/books': () => ok({ from: '2026-11-01', to: '2026-11-30', vatExempt: false, currencies: [block('ILS', { billedWithoutTaxInvoice: '590.00' }), block('USD', { receivables: '10.00' })] }) } });
    const band = await screen.findByTestId('client-books-balance');
    expect(band.querySelectorAll('dl')).toHaveLength(2);
    for (const word of ['Receivables', 'Billed without a tax invoice', 'Payables', 'Output VAT', 'Input VAT']) expect(band).toHaveTextContent(word);
    expect(band).toHaveTextContent('1,180.00');
    expect(band).toHaveTextContent('590.00');
  });

  it('an exempt client: no VAT lines', async () => {
    book({ routes: { 'GET /v1/summaries/books': () => ok({ from: '2026-11-01', to: '2026-11-30', vatExempt: true, currencies: [block('ILS')] }) } });
    const band = await screen.findByTestId('client-books-balance');
    expect(band).toHaveTextContent('Receivables');
    expect(band).not.toHaveTextContent('Output VAT');
  });

  it('flag off, or a personal client: the band is unchanged and the read is never made', async () => {
    for (const options of [{ terms: false }, { type: 'personal' as const }]) {
      const { api, unmount } = book(options);
      await screen.findByRole('heading', { level: 1 });
      await waitFor(() => expect(api.count('GET /v1/summaries/activity')).toBeGreaterThan(0));
      expect(screen.queryByTestId('client-books-balance')).toBeNull();
      expect(api.count('GET /v1/summaries/books')).toBe(0);
      unmount();
    }
  });

  it('Payables is in the band, so the We owe strip keeps only a late amount', async () => {
    const payables = (overdue: string) => ({ currency: 'ILS', outstanding: '200.00', overdue, openBills: 2, overdueBills: 1, aging: { notDue: '0.00', days1To30: overdue, days31To60: '0.00', days60Plus: '0.00' } });
    book({ routes: { 'GET /v1/summaries/payables': () => ok({ asOf: '2026-11-06', currencies: [payables('50.00'), { ...payables('0.000'), currency: 'JOD' }] }) } });
    const strip = await screen.findByTestId('client-payables');
    expect(strip.querySelectorAll('dl')).toHaveLength(1);
    expect(strip).toHaveTextContent('50.00');
    expect(strip).not.toHaveTextContent('We owe');
  });

  it('an error leaves the band out, with no alert', async () => {
    book({ routes: { 'GET /v1/summaries/books': () => fail(500, 'INTERNAL') } });
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(screen.queryByTestId('client-books-balance')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
