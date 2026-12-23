import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';

/** MUT-2052 (epic MUT-2048): `/go/<token>`, a campaign mail's link: the server says where it leads, and the page goes there. */
const TOKEN = 'c2VuZA.1.L3JlcG9ydHM.c2ln';
const ASK = `POST /v1/mail-links/${TOKEN}`;

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('/go/<token>', () => {
  it('asks once and gives way to the page, query and fragment included, so Back does not return to the link', async () => {
    const api = stubApi({ 'GET /v1/me': () => ok(me([profile()], 'en')), [ASK]: () => ok({ path: '/mail-off?mail=product-news#tok.sig' }) });
    const { router, history } = renderPortal(`/go/${TOKEN}`);
    const replace = vi.spyOn(router.history, 'replace');
    await waitFor(() => expect(router.state.location.pathname).toBe('/mail-off'));
    expect(replace.mock.calls[0]?.[0]).toBe('/mail-off?mail=product-news#tok.sig');
    expect(api.count(ASK)).toBe(1);
    expect(history.length).toBe(1);
  });

  it('a page that needs a sign-in asks for it, and keeps where the link was going', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), [ASK]: () => ok({ path: '/reports' }) });
    const { router } = renderPortal(`/go/${TOKEN}`);
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(decodeURIComponent(locationOf(router))).toContain('/reports');
  });

  it('never shows an error: a server that fails leads to the start page', async () => {
    stubApi({ 'GET /v1/me': () => ok(me([profile()], 'en')), [ASK]: () => fail(500, 'INTERNAL') });
    const { router } = renderPortal(`/go/${TOKEN}`);
    await waitFor(() => expect(router.state.location.pathname).not.toContain('/go/'));
  });
});
