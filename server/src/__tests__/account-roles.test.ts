import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, person, read } from './helpers/accountants.js';

/**
 * MUT-787 (account roles): `accountant` is the operator's role, set and cleared with desk approval; `business` is the
 * person's own choice. A client-book grant alone gives neither. `/v1/me` carries both as `roles`.
 */
describe('account roles (MUT-787)', () => {
  it('sets the accountant role with the desk approval, and clears it with the approval', async () => {
    const h = accountantHarness({ store: new MemoryLedgerStore({ starterPlan: true }), accountantProvisioning: true });
    const accountant = await person(h, { sharing: false, displayName: 'Hadi Khatib' });

    await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
    expect((await h.store.users.getById(accountant.userId))?.accountantAt).not.toBeNull();

    await h.store.provision.setApproval({ userId: accountant.userId, enabled: false, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
    expect((await h.store.users.getById(accountant.userId))?.accountantAt).toBeNull();
  });

  it('starts with neither role', async () => {
    const h = accountantHarness({ store: new MemoryLedgerStore({ starterPlan: true }), accountantProvisioning: true });
    const who = await person(h, { sharing: false, displayName: 'Lina Qasem' });
    const user = await h.store.users.getById(who.userId);
    expect(user?.businessAt).toBeNull();
    expect(user?.accountantAt).toBeNull();
  });

  it('reports roles on /v1/me, with a grant alone not counting as accountant', async () => {
    const h = accountantHarness({ store: new MemoryLedgerStore({ starterPlan: true }), accountantProvisioning: true, accountantAccess: true });
    const who = await person(h, { sharing: false, displayName: 'Rami Nasr' });
    const res = await h.app.request('/v1/me', { headers: who.auth });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.user.roles).toEqual({ business: false, accountant: false });
  });
});
