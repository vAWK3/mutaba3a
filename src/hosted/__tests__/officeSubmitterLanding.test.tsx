import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from './harness';
import type { Me } from '../api/client';
import { PORTAL_LANGUAGE_KEY } from '../i18n/HostedLanguageProvider';

/** MUT-2553 (sidebar on): office staff who only submit expenses have no desk; anyone who keeps books still lands on it. */

type Role = 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';

function account(role: Role, over: { nav?: boolean; accountant?: boolean; clients?: unknown[]; ownBusiness?: boolean } = {}): Me {
  const office = profile({ id: ORG_B, name: 'Dar Accounting', type: 'BUSINESS', owned: role === 'OWNER', role });
  const other = profile({ id: ORG_A, name: 'Sami', ...(over.ownBusiness ? { type: 'BUSINESS', owned: true } : { type: 'PERSONAL', owned: true, isPersonalDefault: true }) });
  const base = me([office, other]);
  base.user.features = over.nav === false ? [] : ['portal_nav'];
  base.user.roles = { business: false, accountant: over.accountant === true };
  return { ...base, office: { profileId: ORG_B, role }, clients: (over.clients ?? []) as Me['clients'] };
}

async function open(m: Me, path = '/') {
  stubApi({ 'GET /v1/me': () => ok(m), ...emptyProfileRoutes(), 'GET /v1/clients': () => ok({ items: [] }) });
  const { router } = renderPortal(path);
  await waitFor(() => expect(locationOf(router)).not.toBe('/'));
  return router;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('where office staff land (MUT-2553)', () => {
  it('a submitter lands on a profile, not the desk, and the desk’s address sends them there too', async () => {
    const home = await open(account('SUBMITTER'));
    await waitFor(() => expect(locationOf(home)).toMatch(new RegExp(`^/p/${ORG_A}`)));
    const desk = await open(account('SUBMITTER'), '/client-books');
    await waitFor(() => expect(locationOf(desk)).toMatch(new RegExp(`^/p/${ORG_A}`)));
  });

  it('a submitter who keeps their own business lands in it', async () => {
    const router = await open(account('SUBMITTER', { ownBusiness: true }));
    await waitFor(() => expect(locationOf(router)).toMatch(new RegExp(`^/p/${ORG_A}`)));
  });

  it.each([
    ['the office’s owner', account('OWNER')],
    ['office staff who keep books', account('BOOKKEEPER')],
    ['a submitter who is an accountant themselves', account('SUBMITTER', { accountant: true })],
    ['a submitter with a client book of their own', account('SUBMITTER', { clients: [{ profileId: 'c', name: 'Client', status: 'active' }] })],
    ['a submitter with the sidebar off', account('SUBMITTER', { nav: false })],
  ])('%s still opens on the desk', async (_who, m) => {
    const router = await open(m);
    expect(locationOf(router)).toMatch(/^\/client-books/);
  });
});
