import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { IssuingSetup } from '../../../api/client';

/** MUT-2217 (W2): the Price list page: the list, suggestions with Save, archive with Undo, the empty and the error states. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };

const ITEM = { id: 'a1111111-1111-4111-8111-111111111111', names: { en: 'Design day', he: 'יום עיצוב' }, kind: 'SERVICE', unitPrice: '800.00', currency: 'ILS', pricesIncludeVat: false, vatExempt: false, unit: 'day', archivedAt: null, useCount: 2, lastUsedAt: null, version: 1 };
const line = (description: string) => ({ description, kind: 'SERVICE', quantity: '1', unitPrice: '100.00', discount: '0.00', net: '100.00', pricesIncludeVat: false, vatRateBasisPoints: 1800, vat: '18.00', index: 0 });
const doc = (n: number) => ({ id: `d${n}`, docType: 'TAX_INVOICE', number: n, displayNumber: String(n), documentDate: '2026-12-01', currency: 'ILS', pricesIncludeVat: false, lines: [line('Logo')] });

function portal(routes: Record<string, Handler> = {}) {
  const shop = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false });
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'business_details', 'saved_items'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/saved-items': () => ok({ items: [ITEM] }),
    'GET /v1/issued-documents': () => ok({ items: [doc(1), doc(2), doc(3)], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/price-list`), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the price list page (MUT-2217)', () => {
  it('lists the items with kind, VAT, unit, uses and price', async () => {
    portal();
    const row = await screen.findByTestId('price-list-item');
    expect(row).toHaveTextContent('Design day');
    expect(row).toHaveTextContent('Service · VAT 18% · day · Used 2 times');
  });

  it('suggests a line typed three times and saves it from the suggestion', async () => {
    const { user, api } = portal({ 'POST /v1/saved-items': () => ok({ ...ITEM, id: 'n1' }, 201) });
    const suggestions = await screen.findByTestId('price-list-suggestions');
    expect(suggestions).toHaveTextContent('Logo');
    expect(suggestions).toHaveTextContent('You wrote it 3 times');
    await user.click(within(suggestions).getByTestId('price-list-suggestion-save'));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')?.body).toMatchObject({ fromLine: { description: 'Logo', unitPrice: '100.00' } }));
    expect(trackPortal).toHaveBeenCalledWith('saved_item_created', { source: 'suggestion' });
  });

  it('Archive confirms with an Undo toast and counts the archive', async () => {
    const { user, api } = portal({ 'POST /v1/saved-items/a1111111-1111-4111-8111-111111111111/archive': () => ok({ ...ITEM, archivedAt: '2026-12-18T10:00:00Z' }) });
    await user.click(await screen.findByTestId('price-list-item'));
    await user.click(await screen.findByTestId('price-item-archive'));
    expect(await screen.findByText('Design day archived')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname.endsWith('/archive'))).toBe(true);
    expect(trackPortal).toHaveBeenCalledWith('saved_item_archived', {});
  });

  it('says so in one line when there are no items', async () => {
    portal({ 'GET /v1/saved-items': () => ok({ items: [] }), 'GET /v1/issued-documents': () => ok({ items: [], nextCursor: null }) });
    expect(await screen.findByTestId('price-list-empty')).toHaveTextContent('No items yet');
  });

  it('a New item needs a name and a price, then posts the item', async () => {
    const { user, api } = portal({ 'POST /v1/saved-items': () => ok({ ...ITEM, id: 'n2' }, 201) });
    await user.click(await screen.findByTestId('price-list-new'));
    await user.click(await screen.findByTestId('price-item-save'));
    expect(await screen.findByText('Type a name')).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')).toBe(false);
    await user.type(screen.getByLabelText('Name (English)'), 'Consulting hour');
    await user.type(screen.getByLabelText('Price'), '250');
    await user.click(screen.getByTestId('price-item-save'));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')?.body).toMatchObject({ names: { en: 'Consulting hour' }, unitPrice: '250', currency: 'ILS' }));
    expect(trackPortal).toHaveBeenCalledWith('saved_item_created', { source: 'settings' });
  });

  it('MUT-2821: a JOD price with three decimals is saved as typed', async () => {
    const { user, api } = portal({ 'POST /v1/saved-items': () => ok({ ...ITEM, id: 'n3' }, 201) });
    await user.click(await screen.findByTestId('price-list-new'));
    await user.type(await screen.findByLabelText('Name (English)'), 'Bread');
    await user.selectOptions(screen.getByLabelText('Currency'), 'JOD');
    await user.type(screen.getByLabelText('Price'), '1.250');
    await user.click(screen.getByTestId('price-item-save'));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')?.body).toMatchObject({ unitPrice: '1.250', currency: 'JOD' }));
  });

  it('MUT-2821: switching to ILS with three decimals typed says the currency cannot hold them and sends nothing', async () => {
    const { user, api } = portal({ 'POST /v1/saved-items': () => ok({ ...ITEM, id: 'n4' }, 201) });
    await user.click(await screen.findByTestId('price-list-new'));
    await user.type(await screen.findByLabelText('Name (English)'), 'Bread');
    await user.selectOptions(screen.getByLabelText('Currency'), 'JOD');
    await user.type(screen.getByLabelText('Price'), '1.255');
    expect(screen.queryByText(/decimals in/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Currency'), 'ILS');
    expect(screen.getByText(/decimals in ILS/)).toBeInTheDocument();
    expect(screen.getByLabelText('Price')).toHaveValue('1.255');
    await user.click(screen.getByTestId('price-item-save'));
    expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')).toBe(false);
  });
});
