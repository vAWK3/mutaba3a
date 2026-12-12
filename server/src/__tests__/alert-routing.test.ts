import { describe, expect, it } from 'vitest';
import { routedAccountantsOf } from '../accountants/alert-routing.js';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1550 (epic MUT-1368, ADR-512 d4): a client's alerts go to its account manager, the office owners when it has none,
 * and to the accountant who holds the grant when there is no office. Reassigning moves new alerts only.
 */
type H = AccountantHarness;
const harness = () => accountantHarness({ accountantOffice: true });
const setManager = (h: H, p: Person, profileId: string, managerUserId: string | null) => h.app.request(`/v1/clients/${profileId}/manager`, json({ managerUserId }, p.auth, 'PUT'));

async function office(h: H) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  const accountant = await shared(h, owner, profileId);
  const res = await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, accountant.auth, 'PUT'));
  expect(res.status).toBe(200);
  const officeId = (await read(res)).office.profileId as string;
  await h.store.features.grant({ userId: accountant.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
  const staff = await person(h, { displayName: 'Omar Staff' });
  await h.store.memberships.grant(staff.userId, officeId, h.now());
  const other = await person(h, { displayName: 'Lina Staff' });
  await h.store.memberships.grant(other.userId, officeId, h.now());
  return { profileId, accountant, staff, other, officeId };
}

describe('routedAccountantsOf', () => {
  it('no office: the accountant who holds the grant', async () => {
    const h = harness();
    const owner = await person(h, { displayName: 'Samer Haddad' });
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    expect(await routedAccountantsOf(h.store, profileId)).toEqual([{ userId: accountant.userId, to: 'holder' }]);
  });

  it('an office client with no manager reaches the office owners', async () => {
    const h = harness();
    const { profileId, accountant } = await office(h);
    expect(await routedAccountantsOf(h.store, profileId)).toEqual([{ userId: accountant.userId, to: 'owner' }]);
  });

  it('a manager takes the alert alone; reassigning moves it, clearing sends it back to the owners', async () => {
    const h = harness();
    const { profileId, accountant, staff, other } = await office(h);
    expect((await setManager(h, accountant, profileId, staff.userId)).status).toBe(200);
    expect(await routedAccountantsOf(h.store, profileId)).toEqual([{ userId: staff.userId, to: 'manager' }]);
    expect((await setManager(h, accountant, profileId, other.userId)).status).toBe(200);
    expect(await routedAccountantsOf(h.store, profileId)).toEqual([{ userId: other.userId, to: 'manager' }]);
    expect((await setManager(h, accountant, profileId, null)).status).toBe(200);
    expect(await routedAccountantsOf(h.store, profileId)).toEqual([{ userId: accountant.userId, to: 'owner' }]);
  });

  it('a manager who left the office team falls back to the owners', async () => {
    const h = harness();
    const { profileId, accountant, staff, officeId } = await office(h);
    await setManager(h, accountant, profileId, staff.userId);
    await h.store.memberships.revoke(staff.userId, officeId);
    expect(await routedAccountantsOf(h.store, profileId)).toEqual([{ userId: accountant.userId, to: 'owner' }]);
  });
});
