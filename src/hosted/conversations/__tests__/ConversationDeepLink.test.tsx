import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-1712: an accountant's conversation opens from its address (`?talk=<profileId>`, a Conversations row or a mail
 * link) and a client's list from `?talks=<profileId>`, over whatever page is open. Release QA found the shell never
 * mounting them: only `?ask` and `?thread` reached the support drawers.
 */

const CLIENT = '55555555-5555-4555-8555-555555555555';

function portal(path: string) {
  const threadRead = vi.fn(() => ok({ error: { code: 'NOT_FOUND', message: 'none' } }, 404));
  const listRead = vi.fn(() => ok({ items: [] }));
  const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  stubApi({
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, roles: { business: false, accountant: true }, features: ['accountant_messages', 'accountant_threads'] }, clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [] }),
    [`GET /v1/clients/${CLIENT}/threads`]: threadRead,
    [`GET /v1/me/threads`]: listRead,
  });
  renderPortal(path);
  return { threadRead, listRead };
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
