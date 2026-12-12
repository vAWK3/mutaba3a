import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-1712: an accountant's conversation opens from its address (`?talk=<profileId>`, a Conversations row or a mail
 * link) and a client's list from `?talks=<profileId>`, over whatever page is open. Release QA found the shell never
 * mounting them: only `?ask` and `?thread` reached the support drawers.
 */

const CLIENT = '55555555-5555-4555-8555-555555555555';

function portal(path: string, messagesOn = false) {
  const threadRead = vi.fn(() => ok({ error: { code: 'NOT_FOUND', message: 'none' } }, 404));
  const listRead = vi.fn(() => ok({ items: [] }));
  const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  stubApi({
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, roles: { business: false, accountant: true }, features: ['accountant_messages', 'accountant_threads'] }, clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [] }),
    'GET /v1/clients/message-settings': () => (messagesOn ? ok({ officeName: null }) : fail(404, 'NOT_FOUND')),
    'GET /v1/clients/threads': () => ok({ threads: [], nextCursor: null }),
    'GET /v1/clients/messages': () => ok({ items: [] }),
    'GET /v1/clients/message-templates': () => ok({ items: [] }),
    [`GET /v1/clients/${CLIENT}/threads`]: threadRead,
    [`GET /v1/me/threads`]: listRead,
  });
  const rendered = renderPortal(path);
  return { threadRead, listRead, ...rendered };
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

describe('an accountant conversation by its address', () => {
  it('?talk=<profileId> opens the conversation drawer, which reads that client’s thread', async () => {
    const { threadRead } = portal(`/client-books?view=messages&tab=conversations&talk=${CLIENT}`);
    await waitFor(() => expect(threadRead).toHaveBeenCalled());
  });
});

/** MUT-1818: a mail or push link to a thread lands on the Messages page, whatever shape it has. */
describe('a thread link lands on the Messages page', () => {
  it('turns /client-books?talk=<id> (the mail link) into the Messages page with the conversation open', async () => {
    const { threadRead, router } = portal(`/client-books?talk=${CLIENT}`, true);
    // The conversation read answers 404 here, so its drawer closes itself: watch every address the page passes through.
    const seen: string[] = [];
    router.history.subscribe(() => seen.push(locationOf(router)));
    await waitFor(() => expect(seen.some((href) => href.includes('view=messages'))).toBe(true));
    const landed = seen.find((href) => href.includes('view=messages'))!;
    expect(landed).toContain('tab=conversations');
    expect(landed).toContain(`talk=${CLIENT}`);
    await waitFor(() => expect(threadRead).toHaveBeenCalled());
  });

  it('leaves the address alone while the Messages switch is off: the conversation opens over Client books as before', async () => {
    const { threadRead, router } = portal(`/client-books?talk=${CLIENT}`, false);
    await waitFor(() => expect(threadRead).toHaveBeenCalled());
    expect(locationOf(router)).not.toContain('view=messages');
  });
});
