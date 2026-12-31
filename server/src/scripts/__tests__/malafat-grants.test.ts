import { beforeEach, describe, expect, it } from 'vitest';
import { MALAFAT_GRANTED_BY } from '../../billing/entitlement.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { exitCodeOf, runMalafatGrants } from '../malafat-grants.js';

/** MUT-2812: every business connected to Malafat keeps what it has when MALAFAT_PAYS goes on. */
const NOW = new Date('2027-01-20T09:00:00Z');
const BEFORE = new Date('2027-01-10T09:00:00Z');

describe('billing:malafat-grants', () => {
  let store: MemoryLedgerStore;
  let out: string[];
  let connected: { organizationId: string; connectedAt: Date }[];
  const firm = async (name: string, connectedAt = BEFORE) => {
    const { id } = await store.organizations.create({ name, slug: name, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await store.integrations.connect({ organizationId: id, provider: 'MALAFAT', externalTenantId: `t-${name}`, displayName: name, connectedByApiKeyId: null, at: connectedAt });
    connected.push({ organizationId: id, connectedAt });
    return id;
  };
  const run = (apply: boolean, connectedBefore: Date | null = NOW) => runMalafatGrants({ store, connected: async () => connected, now: NOW, out: (l) => void out.push(l) }, { apply, connectedBefore });
  const grantsOf = (organizationId: string) => store.billing.listGrants({ organizationId });

  beforeEach(() => {
    store = new MemoryLedgerStore();
    out = [];
    connected = [];
  });

  it('a dry run writes nothing and prints counts only', async () => {
    const id = await firm('secret-firm');
    expect(await run(false)).toMatchObject({ connected: 1, toGrant: 1, granted: 0, same: 1, different: 0 });
    expect(await grantsOf(id)).toEqual([]);
    expect(out.join('\n')).toContain('nothing written');
    expect(out.join('\n')).not.toContain('secret-firm');
    expect(out.join('\n')).not.toContain(id);
  });

  it('gives each one grant with no end, audited, once', async () => {
    const id = await firm('a');
    expect(await run(true)).toMatchObject({ granted: 1, same: 1, different: 0 });
    expect(await grantsOf(id)).toMatchObject([{ grantedBy: MALAFAT_GRANTED_BY, tier: 'FIRM', expiresAt: null, revokedAt: null }]);
    expect((await store.audit.listByOrganization(id, 10)).map((e) => e.action)).toContain('billing.grant_created');
    expect(await run(true)).toMatchObject({ had: 1, granted: 0, same: 1, different: 0 });
    expect(await grantsOf(id)).toHaveLength(1);
  });

  it('a business connected from the switch on gets none, and is told apart', async () => {
    const late = await firm('late', NOW);
    expect(await run(true)).toMatchObject({ later: 1, granted: 0, same: 0, different: 1 });
    expect(await grantsOf(late)).toEqual([]);
  });

  it('--check counts only the grants that exist', async () => {
    const id = await firm('a');
    const check = () => runMalafatGrants({ store, connected: async () => connected, now: NOW, out: (l) => void out.push(l) }, { apply: false, connectedBefore: null, check: true });
    expect(await check()).toMatchObject({ toGrant: 1, same: 0, different: 1 });
    expect(await grantsOf(id)).toEqual([]);
    await run(true);
    expect(await check()).toMatchObject({ had: 1, toGrant: 0, same: 1, different: 0 });
    expect((await grantsOf(id))[0]!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('counts firms with no owner and firms on the free plan apart, and ends with how many have no grant', async () => {
    await firm('no-owner');
    const created = await store.users.create({ email: 'o@example.test', displayName: 'O', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: 'p-o', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: BEFORE });
    const owned = (await store.organizations.listOwnedBy(created.user.id))[0]!.id;
    await store.integrations.connect({ organizationId: owned, provider: 'MALAFAT', externalTenantId: 't-owned', displayName: 'owned', connectedByApiKeyId: null, at: BEFORE });
    connected.push({ organizationId: owned, connectedAt: BEFORE });

    const none = { connected: 0, withoutGrant: 0 };
    expect(await run(false)).toMatchObject({ kinds: { noOwner: { connected: 1, withoutGrant: 1 }, starter: { connected: 1, withoutGrant: 1 }, own: none }, withoutGrant: 2 });
    expect(out.at(-1)).toBe('[malafat-grants] firms without a grant: 2');
    expect(await run(true)).toMatchObject({ same: 2, different: 0, kinds: { noOwner: { connected: 1, withoutGrant: 0 }, starter: { connected: 1, withoutGrant: 0 }, own: none }, withoutGrant: 0 });
    expect(out.at(-1)).toBe('[malafat-grants] firms without a grant: 0');
    // A plan or trial of its own is the third kind; it needs the grant all the same.
    await store.billing.createGrant({ id: crypto.randomUUID(), userId: null, organizationId: owned, tier: 'SOLO', reason: 'x', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
    expect((await run(false)).kinds).toMatchObject({ starter: none, own: { connected: 1, withoutGrant: 0 } });
    expect(out.join('\n')).not.toMatch(/no-owner|t-owned|example\.test/);
  });

  it('--check stops the release until every business has its grant, never for one connected after the switch, and on an empty database', async () => {
    const check = (connectedBefore: Date | null) => runMalafatGrants({ store, connected: async () => connected, now: NOW, out: (l) => void out.push(l) }, { apply: false, connectedBefore, check: true });
    expect(exitCodeOf(await check(null), true)).toBe(3);
    await firm('a');
    expect(exitCodeOf(await check(null), true)).toBe(3);
    expect(exitCodeOf(await check(NOW), true)).toBe(3);
    await run(true);
    expect(exitCodeOf(await check(null), true)).toBe(0);
    await firm('late', NOW);
    expect(await check(NOW)).toMatchObject({ later: 1, withoutGrant: 0 });
    expect(exitCodeOf(await check(NOW), true)).toBe(0);
    expect(exitCodeOf(await check(null), true)).toBe(3);
  });

  it('a grant that was ended never comes back', async () => {
    const id = await firm('ended');
    await run(true);
    await store.billing.revokeGrant((await grantsOf(id))[0]!.id, NOW, []);
    expect(await run(true)).toMatchObject({ had: 1, granted: 0, different: 1, withoutGrant: 1 });
    expect(await grantsOf(id)).toHaveLength(1);
  });
});
