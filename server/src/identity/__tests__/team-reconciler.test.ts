import { describe, expect, it } from 'vitest';
import { createTeamReconciler, knowledgeOf, TEAM_MIRROR_LAG_ALERT_SECONDS, type TeamSnapshot } from '../team-reconciler.js';
import type { SeedMember, TeamSource } from '../team-client.js';
import { planBackfill } from '../../scripts/team-backfill/plan.js';
import { reconcileAll } from '../../scripts/team-backfill/reconcile.js';

/** BAR-78: the MIRROR reconciler as a job. A fake Team service holds the copies; nothing here touches a network. */
const NOW = new Date('2026-12-21T10:00:00Z');
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1000);
const org = (organizationId: string, profileType: string, ownerUserId: string | null) => ({ organizationId, profileType, ownerUserId, personalOwnerUserId: null, memberSynced: false, firmEnabled: false });

function snapshot(extra: Partial<TeamSnapshot> = {}): TeamSnapshot {
  return {
    census: {
      orgs: [org('b1', 'BUSINESS', 'u1'), org('b2', 'BUSINESS', 'u1'), org('p1', 'PERSONAL', 'u1')],
      memberships: [
        { userId: 'u1', organizationId: 'b1', role: 'OWNER' }, { userId: 'u2', organizationId: 'b1', role: 'BOOKKEEPER' },
        { userId: 'u1', organizationId: 'b2', role: 'OWNER' }, { userId: 'u1', organizationId: 'p1', role: 'OWNER' },
      ],
      invitations: [],
    },
    uids: new Map([['u1', 'uid-1']]),
    teams: new Map(),
    userIds: new Set(['u1', 'u2', 'ghost']),
    memberSince: new Map([['b1:u2', at(300)]]),
    ...extra,
  };
}

interface Copy { ownerId: string; source: TeamSource; members: SeedMember[] }
function fakeTeam(initial: Record<string, Copy> = {}, failFor?: string) {
  const copies = new Map(Object.entries(initial));
  const calls: string[] = [];
  const client = {
    state: async (orgId: string) => { calls.push(`state ${orgId}`); if (orgId === failFor) throw new Error('boom'); return copies.get(orgId) ?? null; },
    seed: async (orgId: string, ownerId: string, members: SeedMember[]) => {
      calls.push(`seed ${orgId}`);
      const created = !copies.has(orgId);
      copies.set(orgId, { ownerId, source: 'MIRROR', members });
      return { created, changed: true };
    },
    mirrorMember: async (orgId: string, id: string, role: SeedMember['role'], status: SeedMember['status']) => {
      calls.push(`mirror ${orgId} ${id}`);
      const copy = copies.get(orgId)!;
      copy.members = [...copy.members.filter((m) => m.id !== id), { id, role, status }];
      return { changed: true };
    },
  };
  return { client, calls, copies };
}
const make = (team: ReturnType<typeof fakeTeam>, snap: TeamSnapshot = snapshot()) => createTeamReconciler({ load: async () => snap, client: team.client, teams: { record: async () => undefined }, now: () => NOW });

describe('team reconciler job (BAR-78)', () => {
  it('a dry run counts the drift and writes nothing', async () => {
    const team = fakeTeam();
    const summary = await make(team).run(true);
    expect(summary).toMatchObject({ dryRun: true, businesses: 2, inSync: 0, drift: 2, seeded: 2, changed: 0, skipped: 0 });
    expect(team.calls.filter((c) => !c.startsWith('state'))).toEqual([]);
  });

  it('apply seeds the businesses, never the personal profile, and a second run finds nothing to do', async () => {
    const team = fakeTeam();
    const first = await make(team).run(false);
    expect(first).toMatchObject({ dryRun: false, seeded: 2, drift: 2 });
    expect([...team.copies.keys()].sort()).toEqual(['b1', 'b2']);
    expect(team.calls.some((c) => c.includes('p1'))).toBe(false);
    const second = await make(team).run(false);
    expect(second).toMatchObject({ businesses: 2, inSync: 2, drift: 0, seeded: 0, changed: 0, oldestUnmirroredSeconds: null, undatedChanges: 0 });
    expect(team.calls.filter((c) => c.startsWith('seed') || c.startsWith('mirror')).length).toBe(2);
  });

  it('dates a person MTB3A has and the copy lacks by when their membership began', async () => {
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'MIRROR', members: [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }] }, b2: { ownerId: 'uid-1', source: 'MIRROR', members: [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }] } });
    const summary = await make(team).run(false);
    expect(summary).toMatchObject({ drift: 1, changed: 1, seeded: 0, inSync: 1, oldestUnmirroredSeconds: 300, undatedChanges: 0 });
    expect(300).toBeGreaterThan(TEAM_MIRROR_LAG_ALERT_SECONDS);
    expect(team.copies.get('b1')!.members.map((m) => m.id).sort()).toEqual(['u2', 'uid-1']);
  });

  it('a removal or a role change is counted but not dated', async () => {
    const members: SeedMember[] = [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }, { id: 'u2', role: 'ADMIN', status: 'ACTIVE' }, { id: 'ghost', role: 'MEMBER', status: 'ACTIVE' }];
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'MIRROR', members }, b2: { ownerId: 'uid-1', source: 'MIRROR', members: [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }] } });
    const summary = await make(team).run(false);
    expect(summary).toMatchObject({ drift: 2, changed: 1, oldestUnmirroredSeconds: null, undatedChanges: 2 });
    expect(team.copies.get('b1')!.members.find((m) => m.id === 'ghost')!.status).toBe('REMOVED');
  });

  it('another app’s staff are left alone and counted, never drift', async () => {
    const owner: SeedMember = { id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' };
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'MIRROR', members: [owner, { id: 'u2', role: 'MEMBER', status: 'ACTIVE' }, { id: 'malafat-staff', role: 'MEMBER', status: 'ACTIVE' }] }, b2: { ownerId: 'uid-1', source: 'MIRROR', members: [owner, { id: '99999999-9999-4999-8999-999999999999', role: 'MEMBER', status: 'ACTIVE' }] } });
    expect(await make(team).run(false)).toMatchObject({ inSync: 2, drift: 0, kept: 1, unsure: 1 });
    expect(team.calls.filter((c) => !c.startsWith('state'))).toEqual([]);
  });

  it('skips a business already flipped to TEAM and leaves it untouched', async () => {
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'TEAM', members: [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }] } });
    const summary = await make(team).run(false);
    expect(summary).toMatchObject({ skipped: 1, seeded: 1, drift: 1 });
    expect(team.calls.filter((c) => c === 'seed b1' || c.startsWith('mirror b1'))).toEqual([]);
  });

  it('a Team error for one business is counted and the others still run', async () => {
    const team = fakeTeam({}, 'b1');
    const summary = await make(team).run(false);
    expect(summary).toMatchObject({ skipped: 1, seeded: 1 });
    expect(team.copies.has('b1')).toBe(false);
    expect(team.copies.has('b2')).toBe(true);
  });

  it('an owner who links their Barmajiyat account after the first seed stops their business being copied: counted, nobody touched (the contract has no owner change)', async () => {
    const team = fakeTeam();
    const before = snapshot({ uids: new Map() });
    expect(await make(team, before).run(false)).toMatchObject({ seeded: 2, ownerChanged: 0, ownerLinked: 0 });
    team.calls.length = 0;
    // u1 owns b1 and b2 and links; u2 leaves b1 meanwhile.
    const linked = snapshot({ census: { ...before.census, memberships: before.census.memberships.filter((m) => m.userId !== 'u2') } });
    expect(await make(team, linked).run(false)).toMatchObject({ skipped: 2, ownerChanged: 2, ownerLinked: 2, drift: 0 });
    expect(team.calls.filter((c) => !c.startsWith('state'))).toEqual([]);
    expect(team.copies.get('b1')!.members.find((m) => m.id === 'u2')!.status).toBe('ACTIVE');
  });

  it('another member linking is not stuck: their old row is REMOVED and the uid takes its place', async () => {
    const team = fakeTeam();
    await make(team).run(false);
    const linked = snapshot({ uids: new Map([['u1', 'uid-1'], ['u2', 'uid-2']]) });
    expect(await make(team, linked).run(false)).toMatchObject({ skipped: 0, ownerChanged: 0, changed: 1 });
    expect(Object.fromEntries(team.copies.get('b1')!.members.map((m) => [m.id, m.status]))).toEqual({ 'uid-1': 'ACTIVE', u2: 'REMOVED', 'uid-2': 'ACTIVE' });
  });

  it('a business handed to another partner is counted, and is not a link', async () => {
    const handed = (ownerUserId: string): TeamSnapshot => snapshot({ census: { orgs: [org('b1', 'BUSINESS', ownerUserId)], memberships: [{ userId: 'u1', organizationId: 'b1', role: 'OWNER' }, { userId: 'u2', organizationId: 'b1', role: 'OWNER' }], invitations: [] } });
    const team = fakeTeam();
    await make(team, handed('u2')).run(false);
    expect(team.copies.get('b1')!.ownerId).toBe('u2');
    expect(await make(team, handed('u1')).run(false)).toMatchObject({ skipped: 1, ownerChanged: 1, ownerLinked: 0 });
  });

  it('MUT-2584: an owner whose connection a reset removed keeps the Team’s owner, reported OWNER_CHANGED until they connect again', async () => {
    const team = fakeTeam();
    const snap = { ...snapshot(), census: { ...snapshot().census, orgs: [org('b1', 'BUSINESS', 'u1'), org('b3', 'BUSINESS', 'u2')], memberships: [{ userId: 'u1', organizationId: 'b1', role: 'OWNER' }, { userId: 'u2', organizationId: 'b3', role: 'OWNER' }] } };
    await make(team, snap).run(false);
    const before = structuredClone(team.copies.get('b1'));
    team.calls.length = 0;
    const unlinked = await make(team, { ...snap, uids: new Map() }).run(false);
    expect(unlinked).toMatchObject({ businesses: 2, skipped: 1, inSync: 1, drift: 0 });
    const report = await reconcileAll(team.client, planBackfill(snap.census, new Map(), NOW).plans, { dryRun: true, known: knowledgeOf(snap), records: { teams: { record: async () => undefined }, now: () => NOW } });
    expect(report.skipped).toEqual([{ orgId: 'b1', reason: 'OWNER_CHANGED' }]);
    expect(team.copies.get('b1')).toEqual(before);
    expect(team.calls.filter((c) => !c.startsWith('state'))).toEqual([]);
    expect(await make(team, snap).run(false)).toMatchObject({ skipped: 0, inSync: 2, drift: 0 });
  });
});
