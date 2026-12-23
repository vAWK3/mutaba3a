import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, fail, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { IssuingSetup } from '../../api/client';

/** MUT-2217 (MUT-2007, MUT-2056): the price list in the issue drawer's lines, and the customer's order number. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };

const CLIENT = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Acme', version: 1 };
const ITEM = { id: 'a1111111-1111-4111-8111-111111111111', names: { en: 'Design day', he: 'יום עיצוב' }, kind: 'SERVICE', unitPrice: '800.00', currency: 'ILS', pricesIncludeVat: false, vatExempt: false, unit: null, archivedAt: null, useCount: 2, lastUsedAt: null, version: 1 };
const OTHER = { ...ITEM, id: 'a2222222-1111-4111-8111-111111111111', names: { en: 'Design day USD' }, unitPrice: '300.00', currency: 'USD' };

function portal(routes: Record<string, Handler> = {}, features: string[] = ['saved_items']) {
  const shop = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false });
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'business_details', ...features];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'CUSTOMER' }),
    'GET /v1/customers': () => ok({ items: [CLIENT], nextCursor: null }),
    'GET /v1/saved-items': () => ok({ items: [ITEM, OTHER] }),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null }),
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/owed`), api };
}
const open = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByTestId('issue-open'));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the price list in the issue drawer (MUT-2217)', () => {
  it('suggests items as the person types; Enter fills the line and counts the pick', async () => {
    const { user } = portal();
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Description'), 'Des');
    const options = await drawer.findAllByTestId('line-picker-option');
    expect(options[0]).toHaveTextContent('Design day');
    expect(options[1]).toHaveTextContent('Design day USD');
    await user.keyboard('{Enter}');
    expect(drawer.getByLabelText('Description')).toHaveValue('Design day');
    expect(drawer.getByLabelText('Price')).toHaveValue('800.00');
    expect(trackPortal).toHaveBeenCalledWith('saved_item_picked', { from: 'suggest' });
  });

  it('MUT-1955 (Q5): an item in another currency sits under Other currencies and comes with its own number, never converted', async () => {
    const { user } = portal();
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Price'), '50');
    await user.type(drawer.getByLabelText('Description'), 'Des');
    expect(await drawer.findByTestId('line-picker-other-heading')).toHaveTextContent('Other currencies');
    await user.click((await drawer.findAllByTestId('line-picker-option'))[1]!);
    expect(drawer.getByLabelText('Description')).toHaveValue('Design day USD');
    expect(drawer.getByLabelText('Price')).toHaveValue('300.00');
  });

  it('Add to price list saves the typed line once', async () => {
    const { user, api } = portal({ 'POST /v1/saved-items': () => ok({ ...ITEM, id: 'n1' }, 201) });
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Description'), 'Logo');
    await user.type(drawer.getByLabelText('Price'), '1200');
    await user.click(await drawer.findByTestId('line-add-to-list'));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')?.body).toMatchObject({ fromLine: { description: 'Logo', unitPrice: '1200', currency: 'ILS' } }));
    expect(trackPortal).toHaveBeenCalledWith('saved_item_created', { source: 'save_line' });
    await waitFor(() => expect(drawer.queryByTestId('line-add-to-list')).toBeNull());
  });

  it('a duplicate says it is already there', async () => {
    const { user } = portal({ 'POST /v1/saved-items': () => fail(409, 'CONFLICT', { reason: 'SAVED_ITEM_EXISTS', id: ITEM.id }) });
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Description'), 'Logo');
    await user.type(drawer.getByLabelText('Price'), '1200');
    await user.click(await drawer.findByTestId('line-add-to-list'));
    expect(await screen.findByText('Already in the price list')).toBeInTheDocument();
  });

  it('is a plain field while the price list is off', async () => {
    const { user } = portal({}, []);
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Description'), 'Des');
    expect(drawer.queryByTestId('line-picker')).toBeNull();
    expect(drawer.queryByTestId('line-add-to-list')).toBeNull();
  });
});

describe('the customer’s order number (MUT-2056)', () => {
  it('opens from the add-row and goes into the preview, trimmed', async () => {
    const { user, api } = portal();
    const drawer = await open(user);
    await user.click(drawer.getByTestId('issue-order-ref-add'));
    await user.type(drawer.getByLabelText('Customer’s order no.'), ' 4500-1182 ');
    await user.type(drawer.getByLabelText('Client'), 'Acme');
    await user.click(await drawer.findByRole('option', { name: /Acme/ }));
    await user.type(drawer.getByLabelText('Description'), 'Work');
    await user.type(drawer.getByLabelText('Price'), '100');
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/issued-documents/preview').at(-1)?.body).toMatchObject({ customerOrderRef: '4500-1182' }));
  });
});

describe('the customer’s last order number (MUT-2217)', () => {
  it('fills itself from this customer’s last document and can be changed or cleared', async () => {
    const { user, api } = portal({ 'GET /v1/issuing/order-ref-suggestion': () => ok({ customerOrderRef: 'PO-77' }) });
    const drawer = await open(user);
    expect(drawer.queryByTestId('issue-order-ref')).toBeNull();
    await user.type(drawer.getByLabelText('Client'), 'Acme');
    await user.click(await drawer.findByRole('option', { name: /Acme/ }));
    await waitFor(() => expect(drawer.getByTestId('issue-order-ref')).toHaveValue('PO-77'));
    await user.type(drawer.getByLabelText('Description'), 'Work');
    await user.type(drawer.getByLabelText('Price'), '100');
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/issued-documents/preview').at(-1)?.body).toMatchObject({ customerOrderRef: 'PO-77' }));
    await user.clear(drawer.getByTestId('issue-order-ref'));
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/issued-documents/preview').at(-1)?.body).not.toHaveProperty('customerOrderRef'));
  });
});

describe('Save for next time (MUT-2217)', () => {
  const issue = (over: Record<string, unknown> = {}) => ({ 'POST /v1/issued-documents': (r: { body: unknown }) => ok({ id: 'doc-1', ...(r.body as object), docType: 'TAX_INVOICE', ...over }, 201) });

  it('offers the typed lines after Issue, ticked; Save adds them and finishes', async () => {
    const { user, api } = portal({ ...issue(), 'POST /v1/saved-items': () => ok({ ...ITEM, id: 'n1' }, 201) });
    const drawer = await open(user);
    await user.type(drawer.getByLabelText('Client'), 'Acme');
    await user.click(await drawer.findByRole('option', { name: /Acme/ }));
    await user.type(drawer.getByLabelText('Description'), 'Logo');
    await user.type(drawer.getByLabelText('Price'), '1200');
    await user.click(drawer.getByTestId('issue-submit'));
    const sheet = await screen.findByTestId('save-for-next');
    expect(within(sheet).getByText('Save for next time?')).toBeInTheDocument();
    expect(within(sheet).getByTestId('save-for-next-line')).toBeChecked();
    await user.click(within(sheet).getByTestId('save-for-next-save'));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')?.body).toMatchObject({ fromLine: { description: 'Logo', unitPrice: '1200', currency: 'ILS' } }));
    expect(trackPortal).toHaveBeenCalledWith('saved_item_created', { source: 'after_issue' });
    await waitFor(() => expect(screen.queryByTestId('save-for-next')).toBeNull());
  });

  it('Not now saves nothing; no sheet while the price list is off', async () => {
    const first = portal(issue());
    const drawer = await open(first.user);
    await first.user.type(drawer.getByLabelText('Client'), 'Acme');
    await first.user.click(await drawer.findByRole('option', { name: /Acme/ }));
    await first.user.type(drawer.getByLabelText('Description'), 'Logo');
    await first.user.type(drawer.getByLabelText('Price'), '1200');
    await first.user.click(drawer.getByTestId('issue-submit'));
    await first.user.click(await screen.findByTestId('save-for-next-skip'));
    expect(first.api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/saved-items')).toBe(false);
    await waitFor(() => expect(screen.queryByTestId('save-for-next')).toBeNull());
  });
});
