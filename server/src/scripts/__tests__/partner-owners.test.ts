import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisterBusinessTeam } from '../../identity/team-register.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { runPartnerOwners, type PartnerOwnersOptions } from '../partner-owners.js';

/** MUT-2554 (ADR-799): `partner:owners` lists the app businesses nobody owns and gives one its owner. */
const NOW = new Date('2026-12-26T12:00:00Z');

describe('partner:owners', () => {
  let store: MemoryLedgerStore;
  let out: string[];
  let err: string[];
  let register: ReturnType<typeof vi.fn<RegisterBusinessTeam>>;
  let orgId: string;
  let userId: string;

  const run = (options: Partial<PartnerOwnersOptions> = {}, team = true) =>
    runPartnerOwners({ store, registerTeam: team ? register : null, now: () => NOW, out: (l) => void out.push(l), err: (l) => void err.push(l) }, { apply: false, ...options });

  beforeEach(async () => {
    store = new MemoryLedgerStore();
    out = [];
    err = [];
    register = vi.fn<RegisterBusinessTeam>(async () => true);
    const org = await store.organizations.create({ name: 'Secret name', slug: 'old', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    orgId = org.id;
    await store.integrations.connect({ organizationId: orgId, provider: 'MTHOOL', externalTenantId: 't-1', displayName: 'Secret name', connectedByApiKeyId: null, at: NOW });
    const { user } = await store.users.create({ email: 'secret@person.example', displayName: 'Nour', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: 'p', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW });
    userId = user.id;
    await store.barmajiyatIdentities.link({ uid: 'uid-1', userId, proof: 'PASSWORD', at: NOW, audit: [] });
  });

  it('lists ids, app and date, never a name or an address', async () => {
    expect(await run()).toBe(0);
    expect(out[0]).toContain(orgId);
    expect(out[0]).toContain('MTHOOL');
    expect(out.at(-1)).toContain('1 business(es) without an owner');
    expect(out.join('\n')).not.toContain('Secret name');
  });

  it('writes nothing without --apply', async () => {
    expect(await run({ orgId, uid: 'uid-1' })).toBe(0);
    expect(out.join('\n')).toContain('dry run');
    expect((await store.organizations.getById(orgId))?.ownerUserId).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('with --apply sets the owner and registers it in Team; again changes nothing', async () => {
    expect(await run({ orgId, uid: 'uid-1', apply: true })).toBe(0);
    expect(await store.organizations.getById(orgId)).toMatchObject({ ownerUserId: userId, profileType: 'BUSINESS' });
    expect(register).toHaveBeenCalledExactlyOnceWith({ organizationId: orgId, uid: 'uid-1' });
    const audits = (await store.audit.listByOrganization(orgId, 50)).length;
    expect(await run({ orgId, uid: 'uid-1', apply: true })).toBe(0);
    expect(out.join('\n')).toContain('already done');
    expect((await store.audit.listByOrganization(orgId, 50)).length).toBe(audits);
    expect(out.join('\n')).not.toMatch(/secret@|Secret name/);
  });

  it('says who does it when Team is not configured here', async () => {
    expect(await run({ orgId, uid: 'uid-1', apply: true }, false)).toBe(0);
    expect(out.join('\n')).toContain('the reconciler');
  });

  it('refuses an unknown Barmajiyat id, a business with an owner, and bad arguments', async () => {
    expect(await run({ orgId, uid: 'nobody', apply: true })).toBe(1);
    expect(err.at(-1)).toContain('signs in to MTB3A with Barmajiyat once first');
    expect(await run({ orgId })).toBe(2);
    expect(await run({ orgId: 'x', uid: 'uid-1' })).toBe(2);
    expect(await run({ apply: true })).toBe(2);
    const { user } = await store.users.create({ email: 'b@b.example', displayName: 'B', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: 'p2', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW });
    await store.barmajiyatIdentities.link({ uid: 'uid-2', userId: user.id, proof: 'PASSWORD', at: NOW, audit: [] });
    await run({ orgId, uid: 'uid-1', apply: true });
    expect(await run({ orgId, uid: 'uid-2', apply: true })).toBe(1);
    expect(err.at(-1)).toContain('already has an owner');
  });
});
