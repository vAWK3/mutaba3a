import { afterEach, describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, renderPortal, stubApi } from '../../../__tests__/harness';

const TERMS_URL = 'https://mutaba3a.example/terms';

afterEach(() => vi.unstubAllGlobals());

/** MUT-324: the terms are one click away from You › App (MUT-425; was the account menu) and the sign-in page. */
describe('Terms links (MUT-324)', () => {
  it('Settings › About links the terms in a new tab', async () => {
    vi.stubGlobal('__TERMS_URL__', TERMS_URL);
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(me()) });
    renderPortal(`/p/${ORG_A}/settings/about`);
    const terms = await screen.findByRole('link', { name: /Terms of service/ });
    expect(terms).toHaveAttribute('href', `${TERMS_URL}?lang=en`);
    expect(terms).toHaveAttribute('target', '_blank');
  });

  it('the sign-in page links the terms', async () => {
    vi.stubGlobal('__TERMS_URL__', TERMS_URL);
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    renderPortal('/sign-in');
    expect(await screen.findByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', `${TERMS_URL}?lang=en`);
  });
});
