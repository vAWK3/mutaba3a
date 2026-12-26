import { describe, expect, it } from 'vitest';
import { entitlementsFor } from '../billing/coverage.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { json, read } from './helpers/accountants.js';
import { partnerPerson, partnerPersonVerifier } from './helpers/partner-person.js';
import { call, payrollHarness } from './helpers/payroll.js';

/**
 * MUT-1881 follow-up (ADR-547 amendment): what a profile Mthool provisioned can do. Its owner's MTB3A plan never reaches
 * the partner door: the billing gate and the plan limits belong to a person's session, the service token's door reads
 * neither. MUT-2554: the profile has its person as owner, and on the free plan it may be the read-only one of two.
 */

const SERVICE = 'mthool-service-token-with-at-least-32-chars';
const door = (h: ReturnType<typeof payrollHarness>, method: string, path: string, body?: unknown) =>
  call(h, method, path, { 'x-service-token': SERVICE, 'x-tenant-id': 'new-tenant' }, body);

describe('a profile Mthool provisioned', () => {
  async function provisioned(gate: boolean) {
    const h = payrollHarness({ partnerServiceTokens: { MTHOOL: SERVICE }, identityVerifier: partnerPersonVerifier, billingGate: gate });
    (h.store as MemoryLedgerStore).setStarterPlan(true);
    const owner = await partnerPerson(h.store, h.now());
    const make = async (externalTenantId: string) => {
      const res = await h.app.request('/partner/v1/MTHOOL/profiles', json({ externalTenantId, displayName: 'Cohen Accounting' }, { 'x-service-token': SERVICE, ...owner.headers }));
      expect(res.status).toBe(201);
      return (await read(res)).profileId as string;
    };
    await make('the-first');
    return { h, profileId: await make('new-tenant') };
  }

  it('is read-only in MTB3A when it is the second on the free plan', async () => {
    const { h, profileId } = await provisioned(false);
    const org = (await h.store.organizations.getById(profileId))!;
    const entitlement = (await entitlementsFor(h.store, [{ organization: org, malafatConnected: false }], h.now())).get(profileId);
    expect(entitlement).toMatchObject({ state: 'READ_ONLY', source: 'STARTER', planLimit: true });
  });

  it('is served by the partner door with the billing gate on: any number of employees, no plan cap, never 402', async () => {
    const { h, profileId } = await provisioned(true);
    for (let n = 1; n <= 8; n++) {
      const res = await door(h, 'POST', '/partner/v1/MTHOOL/people/employees', { firstName: `E${n}`, lastName: 'Test', startOn: '2026-11-01' });
      expect(res.status).toBe(201);
    }
    const list = await read(await door(h, 'GET', '/partner/v1/MTHOOL/people/employees?limit=100'));
    expect(list.items).toHaveLength(8);
    expect(list.items.every((e: { businessId: string }) => e.businessId === profileId)).toBe(true);
    expect((await door(h, 'GET', '/partner/v1/MTHOOL/entitlements?profileId=' + profileId + '&key=hr.work_hours')).status).toBe(200);
  });
});
