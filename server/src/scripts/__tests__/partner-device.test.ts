import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { completePairing } from '../../platform/devices/service.js';
import { runPartnerDeviceCli } from '../partner-device.js';

/** MUT-1176: the operator's pairing CLI, on the service the owner's routes use. */
const AT = new Date('2026-12-23T10:00:00Z');
const PEPPER = 'session-pepper-with-at-least-32-chars!!';

async function setup(owned = true) {
  const store = new MemoryLedgerStore();
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const org = await store.organizations.create({ name: 'Shop', slug: 'shop', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } as never);
  if (owned) Object.assign((store as unknown as { orgs: Map<string, object> }).orgs.get(org.id)!, { ownerUserId: ownerId });
  await store.integrations.connect({ organizationId: org.id, provider: 'SONDOK', externalTenantId: 't', displayName: 'Shop', connectedByApiKeyId: null, at: AT });
  const out: string[] = [];
  const err: string[] = [];
  const run = (argv: string[], over: object = {}) => runPartnerDeviceCli(argv, { store, pepper: PEPPER, environment: 'test', partnerApps: true, now: () => AT, out: (l) => out.push(l), err: (l) => err.push(l), ...over });
  return { store, org, ownerId, run, out, err };
}

describe('partner:device', () => {
  it('pairs as the owner, prints a code that works, lists it and ends it; audited as the operator', async () => {
    const { store, org, ownerId, run, out } = await setup();
    expect(await run(['pair', '--profile', org.id, '--name', 'Counter'])).toBe(0);
    const code = /code (\S+),/.exec(out.join('\n'))![1]!;
    const paired = await completePairing({ store, pepper: PEPPER, environment: 'test', partnerApps: true }, { code, platform: null, appVersion: null, requestId: null, at: AT });
    expect(paired?.device).toMatchObject({ pairedByUserId: ownerId, number: 1, status: 'ACTIVE', scopes: ['issuing:device', 'entitlements:read'] });
    expect(await run(['list', '--profile', org.id])).toBe(0);
    expect(out.join('\n')).toContain('ACTIVE  Counter');
    expect(await run(['revoke', '--profile', org.id, '--device', paired!.device.id])).toBe(0);
    expect(await store.partnerDevices.getById(org.id, paired!.device.id)).toMatchObject({ status: 'REVOKED', revokedReason: 'REVOKED_BY_OPERATOR' });
    expect((await store.audit.listByOrganization(org.id, 10)).filter((e) => e.actorType === 'ADMIN').map((e) => e.action).sort()).toEqual(['partner_device.pairing_started', 'partner_device.revoked']);
  });

  it('refuses without the server’s pepper, while PARTNER_APPS is off, and on a profile nobody owns', async () => {
    const a = await setup();
    expect(await a.run(['pair', '--profile', a.org.id, '--name', 'x'], { pepper: undefined })).toBe(2);
    expect(await a.run(['pair', '--profile', a.org.id, '--name', 'x'], { partnerApps: false })).toBe(1);
    const b = await setup(false);
    expect(await b.run(['pair', '--profile', b.org.id, '--name', 'x'])).toBe(1);
    expect(await a.store.partnerDevices.list(a.org.id)).toEqual([]);
    expect(await b.store.partnerDevices.list(b.org.id)).toEqual([]);
  });
});
