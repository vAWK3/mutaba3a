import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fail, locationOf, ok, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { browserLanguage } from '../statementLinkCopy';

/** MUT-665: a live statement link's page: public, the link's language (Hebrew too), the calm off page (D23). */

const TOKEN = 'q7Kd2Xr9pLmA4tZ0bN3wYe';

const statement = (overrides: Record<string, unknown> = {}) => ({
  language: 'en',
  business: { name: 'Nour Design Studio', idLine: 'Licensed dealer no. 301234567', address: '12 HaKarmel St, Haifa', logo: null },
  client: { name: 'Horizon Ltd' },
  currency: 'ILS',
  asOf: '2026-11-30',
  opening: '0.00',
  closing: '₪4,500.00',
  inCredit: false,
  truncatedBefore: false,
  lines: [
    { date: '02/10/2026', movement: 'Website · phase 1', document: 'Tax invoice 1031', debit: '3,400.00', credit: '', balance: '3,400.00' },
    { date: '20/10/2026', movement: 'Payment · Bank transfer', document: 'Receipt 2205', debit: '', credit: '1,400.00', balance: '2,000.00' },
  ],
  ...overrides,
});

function routes(extra: Record<string, Handler> = {}): Record<string, Handler> {
  return { 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), 'POST /v1/statement-links/view': () => ok(statement()), ...extra };
}

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe('the live statement page', () => {
  it('strips the token, sets noindex and no-referrer, and posts the token in the body', async () => {
    const api = stubApi(routes());
    const { router } = renderPortal(`/s#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Statement' })).toBeInTheDocument();
    expect(locationOf(router)).toBe('/s');
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    expect(api.calls.find((c) => c.url.pathname === '/v1/statement-links/view')?.body).toEqual({ token: TOKEN });
    expect(sessionStorage.getItem('mtb3a.statementLink')).toBe(TOKEN);
  });

  it('shows the business, the balance, every movement and "not a tax document"', async () => {
    stubApi(routes());
    renderPortal(`/s#${TOKEN}`);
    expect(await screen.findByText('Nour Design Studio')).toBeInTheDocument();
    expect(screen.getByText('Balance owed')).toBeInTheDocument();
    expect(screen.getByText('₪4,500.00')).toBeInTheDocument();
    expect(screen.getAllByText('Website · phase 1').length).toBeGreaterThan(0);
    expect(screen.getByText('Statement for information · not a tax document')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument();
  });

  it('a client in credit says so', async () => {
    stubApi(routes({ 'POST /v1/statement-links/view': () => ok(statement({ inCredit: true, closing: '₪200.00' })) }));
    renderPortal(`/s#${TOKEN}`);
    expect(await screen.findByText('Client in credit')).toBeInTheDocument();
  });

  it('speaks the link\'s language, right to left for Hebrew', async () => {
    stubApi(routes({ 'POST /v1/statement-links/view': () => ok(statement({ language: 'he' })) }));
    renderPortal(`/s#${TOKEN}`);
    const heading = await screen.findByRole('heading', { name: 'דף חשבון' });
    expect(heading.closest('[dir]')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: 'הורדת PDF' })).toBeInTheDocument();
  });

  it.each([
    ['turned off', () => fail(410, 'STATEMENT_LINK_OFF')],
    ['unknown', () => fail(404, 'NOT_FOUND', { reason: 'STATEMENT_LINK_UNAVAILABLE' })],
  ])('a link %s shows the same calm page, with no figures', async (_name, answer) => {
    stubApi(routes({ 'POST /v1/statement-links/view': answer }));
    renderPortal(`/s#${TOKEN}`);
    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('4,500');
  });

  it('a failure offers Try again', async () => {
    stubApi(routes({ 'POST /v1/statement-links/view': () => fail(500, 'INTERNAL') }));
    renderPortal(`/s#${TOKEN}`);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again|حاول مجدداً|נסו שוב/ })).toBeInTheDocument();
  });

  it('with no token, shows the off page', async () => {
    stubApi(routes());
    renderPortal('/s');
    expect(await screen.findByRole('status')).toBeInTheDocument();
  });
});

describe('browserLanguage', () => {
  it('follows the browser, Arabic by default', () => {
    expect(browserLanguage(['he-IL', 'en'])).toBe('he');
    expect(browserLanguage(['iw'])).toBe('he');
    expect(browserLanguage(['fr-FR'])).toBe('ar');
    expect(browserLanguage(['en-GB'])).toBe('en');
  });
});
