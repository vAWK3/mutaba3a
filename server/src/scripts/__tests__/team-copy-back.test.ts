import { beforeEach, describe, expect, it } from 'vitest';
import type { SeedMember, TeamSource } from '../../identity/team-client.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { parseCopyBackArgs } from '../team-backfill/copy-back-cli.js';
import { copyBack, type CopyBackResult } from '../team-backfill/copy-back.js';

/** BAR-46 (G5): a team copied back into MTB3A's memberships before a business returns to MIRROR. */
const AT = new Date('2026-12-26T10:00:00Z');
type Done = Extract<CopyBackResult, { kind: 'done' }>;

describe('team:copy-back', () => {
  let store: MemoryLedgerStore;
  let orgId: string;
  const people: Record<string, string> = {};
  let team: { ownerId: string; source: TeamSource; members: SeedMember[] };
  let n = 0;

  const makePerson = async (name: string, uid?: string) => {
    n += 1;
    const { user } = await store.users.create({ email: `p${n}@studio.example`, displayName: name, passwordHash: 'h', locale: 'en', personal: { name: 'P', slug: `p-${n}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    people[name] = user.id;
    if (uid) await store.barmajiyatIdentities.link({ uid, userId: user.id, proof: 'EMAIL', at: AT, audit: [] });
    return user.id;
  };
  const row = (id: string, status: SeedMember['status'] = 'ACTIVE', role: SeedMember['role'] = 'MEMBER'): SeedMember => ({ id, role, status });
  const run = async (apply: boolean) => copyBack(store, { state: async () => team }, { organizationId: orgId, apply, at: AT });
  const members = async () => (await store.memberships.listByOrganization(orgId)).map((m) => m.userId).sort();
  const audits = () => (store as unknown as { events: Array<{ action: string; entityId: string; actorType: string; metadata: unknown }> }).events.filter((e) => e.action === 'member.removed');

  beforeEach(async () => {
    store = new MemoryLedgerStore();
    n = 0;
    const owner = await makePerson('owner', 'uid-owner');
    const created = await store.organizations.createOwned(owner, { name: 'B', slug: 'b', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: AT }, 6, { actorId: owner, requestId: null });
    if (created.kind !== 'created') throw new Error(created.kind);
    orgId = created.organization.id;
    for (const [name, uid] of [['linked', 'uid-linked'], ['unlinked', undefined], ['stays', 'uid-stays']] as const) await store.memberships.grant(await makePerson(name, uid), orgId, AT);
    team = { ownerId: 'uid-owner', source: 'TEAM', members: [row('uid-owner', 'ACTIVE', 'ADMIN'), row('uid-stays'), row('uid-linked', 'REMOVED'), row(people.unlinked!, 'REMOVED')] };
    await store.features.grant({ userId: owner, feature: 'team_access', grantedBy: 'test', at: AT, audit: [] });
    for (const name of ['linked', 'unlinked', 'stays']) {
      const set = await store.memberships.setRole({ organizationId: orgId, userId: people[name]!, role: 'BOOKKEEPER', at: AT, audit: { organizationId: orgId, actorType: 'ADMIN', actorId: null, action: 'x', entityType: 'user', entityId: people[name]!, requestId: null } });
      if (set.kind !== 'updated' && set.kind !== 'unchanged') throw new Error(set.kind);
    }
  });

  it('a dry run lists the people the team removed and changes nothing', async () => {
    const before = await members();
    const r = (await run(false)) as Done;
    expect(r.plan.remove.map((x) => x.userId).sort()).toEqual([people.linked, people.unlinked].sort());
    expect(r).toMatchObject({ applied: false, removed: [], ready: false });
    expect(await members()).toEqual(before);
    expect(audits()).toEqual([]);
  });

  it('--apply removes exactly them, audited, and a second run has nothing to do', async () => {
    const r = (await run(true)) as Done;
    expect([...r.removed].sort()).toEqual([people.linked, people.unlinked].sort());
    expect(await members()).toEqual([people.owner, people.stays].sort());
    expect(audits().map((a) => a.entityId).sort()).toEqual([people.linked, people.unlinked].sort());
    expect(audits()[0]).toMatchObject({ actorType: 'ADMIN', metadata: { reason: 'team_copy_back' } });
    const again = (await run(true)) as Done;
    expect(again).toMatchObject({ removed: [], refused: [], ready: true });
    expect(audits()).toHaveLength(2);
  });

  it('never gives a role: a person on the team with no MTB3A membership is listed', async () => {
    const newcomer = await makePerson('newcomer', 'uid-new');
    team.members.push(row('uid-new', 'ACTIVE', 'ADMIN'));
    const r = (await run(true)) as Done;
    expect(r.plan.needsRole).toEqual([{ userId: newcomer, teamRole: 'ADMIN' }]);
    expect(r.ready).toBe(false);
    expect(await store.memberships.find(newcomer, orgId)).toBeNull();
  });

  it('another app’s staff, another role and a member the team never had are listed and left', async () => {
    const stranger = await makePerson('stranger');
    await store.memberships.grant(stranger, orgId, AT);
    team.members = team.members.map((m) => (m.id === 'uid-stays' ? { ...m, role: 'ADMIN' } : m));
    team.members.push(row('malafat-staff'));
    const r = (await run(true)) as Done;
    expect(r.plan.notMtb3a).toEqual(['malafat-staff']);
    expect(r.plan.roleDiffers).toEqual([{ userId: people.stays, role: 'BOOKKEEPER', teamRole: 'ADMIN' }]);
    expect(r.plan.notOnTeam).toMatchObject([{ userId: stranger, teamStatus: 'NONE' }]);
    expect((await store.memberships.find(people.stays!, orgId))!.role).toBe('BOOKKEEPER');
    expect(await store.memberships.find(stranger, orgId)).not.toBeNull();
  });

  it('the uid row speaks for a linked person, whatever an old row under their MTB3A id says', async () => {
    team.members.push(row(people.linked!), row(people.stays!, 'REMOVED'));
    const r = (await run(true)) as Done;
    expect(r.removed).toContain(people.linked);
    expect(r.removed).not.toContain(people.stays);
    // Removed here, with an ACTIVE row left under the old id: still not on the team.
    expect(((await run(true)) as Done).plan.needsRole).toEqual([]);
  });

  it('never removes the owner', async () => {
    team.members = team.members.map((m) => (m.id === 'uid-owner' ? { ...m, status: 'REMOVED' } : m));
    const r = (await run(true)) as Done;
    expect(r.refused).toEqual([{ userId: people.owner, reason: 'creator' }]);
    expect(r.ready).toBe(false);
    expect(await members()).toContain(people.owner);
  });

  it('refuses a business that is not TEAM, has no team, or whose owner differs', async () => {
    team.source = 'MIRROR';
    expect(await run(true)).toEqual({ kind: 'refused', reason: 'NOT_TEAM' });
    team.source = 'TEAM';
    team.ownerId = 'uid-other';
    expect(await run(true)).toEqual({ kind: 'refused', reason: 'OWNER_DIFFERS' });
    expect(await copyBack(store, { state: async () => null }, { organizationId: orgId, apply: true, at: AT })).toEqual({ kind: 'refused', reason: 'NO_TEAM' });
    expect(await copyBack(store, { state: async () => team }, { organizationId: '11111111-1111-4111-8111-111111111111', apply: true, at: AT })).toEqual({ kind: 'refused', reason: 'NOT_FOUND' });
    expect(audits()).toEqual([]);
  });

  it('works for a firm nobody created, whose owner is its named one; a firm with none is refused', async () => {
    const firm = await store.organizations.create({ name: 'F', slug: 'f', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    orgId = firm.id;
    expect(await run(false)).toEqual({ kind: 'refused', reason: 'NOT_FOUND' });
    await store.memberships.grant(people.owner!, firm.id, AT);
    await store.memberships.grant(people.linked!, firm.id, AT);
    expect((await store.organizations.getById(firm.id))!).toMatchObject({ ownerUserId: null, firmOwnerUserId: people.owner });
    team = { ownerId: 'uid-owner', source: 'TEAM', members: [row('uid-owner', 'ACTIVE', 'ADMIN'), row('uid-linked', 'REMOVED')] };
    expect(((await run(false)) as Done).plan.remove.map((x) => x.userId)).toEqual([people.linked]);
    team.ownerId = 'uid-linked';
    expect(await run(true)).toEqual({ kind: 'refused', reason: 'OWNER_DIFFERS' });
  });

  it('takes one --only and --apply, and nothing else', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(parseCopyBackArgs(['--only', id])).toEqual({ organizationId: id, apply: false });
    expect(parseCopyBackArgs(['--only', id, '--apply'])).toEqual({ organizationId: id, apply: true });
    for (const bad of [[], ['--apply'], ['--only', 'all'], ['--only', id, '--force'], ['--only', id, '--only', id]]) expect(parseCopyBackArgs(bad)).toBeNull();
  });
});
