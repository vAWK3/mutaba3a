import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { fail, locationOf, ok, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';

const { countPublicPage } = vi.hoisted(() => ({ countPublicPage: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), countPublicPage }));

/** MUT-2214 (MUT-2010): a quote's public page: the token stripped, Accept with a typed name, the locked line, expired, gone. */

const TOKEN = 'q7Kd2Xr9pLmA4tZ0bN3wYe';

const quote = (overrides: Record<string, unknown> = {}) => ({
  state: 'open',
  language: 'en',
  business: { name: 'Nour Design Studio', logo: null },
  number: 'QT-0012',
  date: '2026-12-10',
  validUntil: '2027-01-09',
  customer: { name: 'Horizon Ltd' },
  currency: 'ILS',
  lines: [{ description: 'Website · phase 1', quantity: '1', unitPrice: '₪4,000.00', discount: '', net: '₪4,000.00' }],
  totals: { net: '₪4,000.00', vat: '₪720.00', gross: '₪4,720.00', discount: '' },
  acceptance: null,
  pdf: true,
  ...overrides,
});

function routes(extra: Record<string, Handler> = {}): Record<string, Handler> {
  return { 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), 'POST /v1/quote-links/view': () => ok(quote()), ...extra };
}

beforeEach(() => {
  sessionStorage.clear();
  countPublicPage.mockClear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe('the quote link page', () => {
  it('strips the token, sets noindex and no-referrer, posts the token and counts the view', async () => {
    const api = stubApi(routes());
    const { router } = renderPortal(`/q#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: /Quote/ })).toBeInTheDocument();
    expect(locationOf(router)).toBe('/q');
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    expect(api.calls.find((c) => c.url.pathname === '/v1/quote-links/view')?.body).toEqual({ token: TOKEN });
    expect(countPublicPage).toHaveBeenCalledWith({ event: 'quote_page_viewed', properties: { state: 'open' } });
  });

  it('shows the business, the lines, the total and "Not a tax document"; no checkbox', async () => {
    stubApi(routes());
    renderPortal(`/q#${TOKEN}`);
    expect(await screen.findByText('Nour Design Studio')).toBeInTheDocument();
    expect(screen.getAllByText('₪4,720.00').length).toBeGreaterThan(0);
    expect(screen.getByText('Website · phase 1')).toBeInTheDocument();
    expect(screen.getByText('Not a tax document')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('asks for a full name under two characters, then accepts and locks the page', async () => {
    const api = stubApi(routes({ 'POST /v1/quote-links/accept': () => ok(quote({ state: 'accepted', acceptance: { name: 'Dana Levi', on: '2026-12-18', source: 'CUSTOMER', at: '2026-12-18T09:30:00.000Z' } })) }));
    const { user } = renderPortal(`/q#${TOKEN}`);
    await user.type(await screen.findByLabelText('Your name'), 'D');
    await user.click(screen.getByTestId('quote-link-accept'));
    expect(await screen.findByText('Type your full name')).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname === '/v1/quote-links/accept')).toBe(false);
    await user.type(screen.getByLabelText('Your name'), 'ana Levi');
    await user.click(screen.getByTestId('quote-link-accept'));
    expect(await screen.findByTestId('quote-link-accepted')).toHaveTextContent('Accepted · Dana Levi');
    expect(api.calls.find((c) => c.url.pathname === '/v1/quote-links/accept')?.body).toEqual({ token: TOKEN, name: 'Dana Levi' });
    expect(screen.queryByTestId('quote-link-accept')).toBeNull();
    expect(countPublicPage).toHaveBeenCalledWith({ event: 'quote_accept_clicked', properties: {} });
  });

  it('a failed save keeps the typed name and says so', async () => {
    stubApi(routes({ 'POST /v1/quote-links/accept': () => fail(500, 'INTERNAL') }));
    const { user } = renderPortal(`/q#${TOKEN}`);
    await user.type(await screen.findByLabelText('Your name'), 'Dana Levi');
    await user.click(screen.getByTestId('quote-link-accept'));
    expect(await screen.findByText('Not saved. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Your name')).toHaveValue('Dana Levi'));
  });

  it('an already accepted quote shows the locked line and no button', async () => {
    stubApi(routes({ 'POST /v1/quote-links/view': () => ok(quote({ state: 'accepted', acceptance: { name: 'Dana Levi', on: '2026-12-18', source: 'CUSTOMER', at: '2026-12-18T09:30:00.000Z' } })) }));
    renderPortal(`/q#${TOKEN}`);
    expect(await screen.findByTestId('quote-link-accepted')).toBeInTheDocument();
    expect(screen.queryByTestId('quote-link-accept')).toBeNull();
  });

  it('an expired quote says so, with no button', async () => {
    stubApi(routes({ 'POST /v1/quote-links/view': () => ok(quote({ state: 'expired' })) }));
    renderPortal(`/q#${TOKEN}`);
    expect(await screen.findByTestId('quote-link-expired')).toHaveTextContent('This quote expired on');
    expect(screen.queryByTestId('quote-link-accept')).toBeNull();
  });

  it('a 409 on Accept shows the state the quote is in now', async () => {
    stubApi(routes({ 'POST /v1/quote-links/accept': () => fail(409, 'CONFLICT', { reason: 'QUOTE_EXPIRED' }) }));
    const { user } = renderPortal(`/q#${TOKEN}`);
    await user.type(await screen.findByLabelText('Your name'), 'Dana Levi');
    await user.click(screen.getByTestId('quote-link-accept'));
    expect(await screen.findByTestId('quote-link-expired')).toBeInTheDocument();
  });

  it('speaks the quote’s language, right to left for Hebrew', async () => {
    stubApi(routes({ 'POST /v1/quote-links/view': () => ok(quote({ language: 'he' })) }));
    renderPortal(`/q#${TOKEN}`);
    const heading = await screen.findByRole('heading', { name: /הצעת מחיר/ });
    expect(heading.closest('[dir]')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: 'אישור הצעת המחיר' })).toBeInTheDocument();
  });

  it('an unknown or cancelled link shows the same calm page with no figures', async () => {
    stubApi(routes({ 'POST /v1/quote-links/view': () => fail(404, 'NOT_FOUND', { reason: 'QUOTE_LINK_UNAVAILABLE' }) }));
    renderPortal(`/q#${TOKEN}`);
    expect(await screen.findByText('This link no longer works.')).toBeInTheDocument();
    expect(screen.queryByText('₪4,720.00')).toBeNull();
  });
});
