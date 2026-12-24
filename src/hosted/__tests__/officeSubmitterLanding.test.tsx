import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from './harness';
import type { Me } from '../api/client';
import { PORTAL_LANGUAGE_KEY } from '../i18n/HostedLanguageProvider';

/** MUT-2553, MUT-2569 (sidebar on): office staff who only submit expenses have no desk and open on the office's Expenses; anyone who keeps books still lands on the desk. */

const ORG_C = '33333333-3333-4333-8333-333333333333';
type Role = 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';

function account(role: Role, over: { nav?: boolean; accountant?: boolean; clients?: unknown[]; ownBusiness?: boolean; otherBusiness?: boolean; removed?: boolean; locked?: boolean; chosenDefault?: boolean } = {}): Me {
  const office = profile({ id: ORG_B, name: 'Dar Accounting', type: 'BUSINESS', owned: role === 'OWNER', role, ...(over.locked ? { billing: { state: 'LOCKED', source: 'TRIAL', until: null } as never } : {}) });
  const other = profile({ id: ORG_A, name: 'Sami', ...(over.ownBusiness ? { type: 'BUSINESS', owned: true } : { type: 'PERSONAL', owned: true, isPersonalDefault: true }) });
  const shop = profile({ id: ORG_C, name: 'Shop', type: 'BUSINESS', owned: false, role: 'BOOKKEEPER' });
  const base = me([...(over.removed ? [] : [office]), other, ...(over.otherBusiness ? [shop] : [])]);
  if (over.locked) base.billingStanding = true as never;
  if (over.chosenDefault) base.user.defaultProfileId = ORG_A;
  base.user.features = over.nav === false ? [] : ['portal_nav'];
  base.user.roles = { business: false, accountant: over.accountant === true };
  return { ...base, office: over.removed ? null : { profileId: ORG_B, role }, clients: (over.clients ?? []) as Me['clients'] };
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
  const lands = async (m: Me, path: string | RegExp, from = '/') => {
    const router = await open(m, from);
    await waitFor(() => expect(locationOf(router)).toMatch(path));
    return router;
  };
  const officeExpenses = new RegExp(`^/p/${ORG_B}/expenses`);
  const personal = new RegExp(`^/p/${ORG_A}`);

  it('MUT-2569: a submitter with no business opens the office’s Expenses, from "/" and from the desk’s address', async () => {
    await lands(account('SUBMITTER'), officeExpenses);
    await lands(account('SUBMITTER'), officeExpenses, '/client-books');
  });

  it('MUT-2569: one with a business of their own, or a place in another, lands as before', async () => {
    await lands(account('SUBMITTER', { ownBusiness: true }), personal);
    const other = await open(account('SUBMITTER', { otherBusiness: true }));
    await waitFor(() => expect(locationOf(other)).not.toBe('/'));
    expect(locationOf(other)).not.toContain('/expenses');
  });

  it('MUT-2569: a link they opened wins, and Personal stays theirs to open', async () => {
    const router = await open(account('SUBMITTER'), `/p/${ORG_A}/expenses?newExpense=true`);
    await waitFor(() => expect(locationOf(router)).toContain('newExpense'));
    expect(locationOf(router)).toMatch(personal);
  });

  it('MUT-2569: removed by the office, or with it locked, they land on Personal', async () => {
    await lands(account('SUBMITTER', { removed: true }), personal);
    await lands(account('SUBMITTER', { locked: true }), personal);
  });

  it('MUT-2569: a default profile they chose still wins', async () => {
    await lands(account('SUBMITTER', { chosenDefault: true }), personal);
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
