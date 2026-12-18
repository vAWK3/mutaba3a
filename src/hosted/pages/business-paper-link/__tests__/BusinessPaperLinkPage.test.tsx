import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fail, locationOf, ok, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';

/** MUT-2224: a business paper's public page: the token leaves the address, one calm line when the link is gone. */

const TOKEN = 'q7Kd2Xr9pLmA4tZ0bN3wYe';
const paper = () => ({ business: { name: 'Nour Design Studio' }, kind: 'books_approval', labels: { he: 'אישור ניהול ספרים', ar: 'شهادة إدارة الدفاتر', en: 'Books management approval' }, fileName: 'a.pdf', download: { url: 'https://files.test/a.pdf', expiresAt: '2026-12-18T10:02:00.000Z' } });
const routes = (extra: Record<string, Handler> = {}): Record<string, Handler> => ({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), 'POST /v1/business-paper-links/view': () => ok(paper()), ...extra });

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe('the business paper page', () => {
  it('strips the token, posts it in the body, and shows the business, the paper and Download', async () => {
    const api = stubApi(routes());
    const { router } = renderPortal(`/bp#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Books management approval' })).toBeInTheDocument();
    expect(screen.getByText('Nour Design Studio')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(locationOf(router)).toBe('/bp');
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    expect(api.calls.find((c) => c.url.pathname === '/v1/business-paper-links/view')?.body).toEqual({ token: TOKEN });
  });

  it('an unknown, stopped or ended link is one calm line', async () => {
    stubApi(routes({ 'POST /v1/business-paper-links/view': () => fail(404, 'NOT_FOUND', { reason: 'PAPER_LINK_UNAVAILABLE' }) }));
    renderPortal(`/bp#${TOKEN}`);
    expect(await screen.findByTestId('paper-link-off')).toHaveTextContent('This link has ended');
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  });

  it('without a token it says the same line', async () => {
    stubApi(routes());
    renderPortal('/bp');
    expect(await screen.findByTestId('paper-link-off')).toBeInTheDocument();
  });
});
