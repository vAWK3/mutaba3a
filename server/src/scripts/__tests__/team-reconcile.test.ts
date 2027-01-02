import { describe, expect, it } from 'vitest';
import { TeamClientError, type SeedMember } from '../../identity/team-client.js';
import type { TeamPlan } from '../team-backfill/plan.js';
import { memoryBusinessTeams } from '../../repositories/memory-business-teams.js';
import type { BusinessTeamRecord } from '../../repositories/ports.js';
import { planReconcile as plan, reconcileAll, rowOwner, type KnownIds, type ReconcileKnowledge, type TeamState } from '../team-backfill/reconcile.js';

const known = (over: Partial<Record<keyof KnownIds, string[]>> = {}): KnownIds => ({ mirrored: new Set(over.mirrored), userIds: new Set(over.userIds), linkedUids: new Set(over.linkedUids) });
/** With `gone`, `old` and `invite:x` recorded as MTB3A's. */
const planReconcile = (d: TeamPlan, a: TeamState | null, k: KnownIds = known({ mirrored: ['gone', 'old'] })) => plan(d, a, k);
const NOW = new Date('2026-12-26T10:00:00Z');
function records(rows: Array<Pick<BusinessTeamRecord, 'organizationId' | 'source' | 'mirroredMemberIds'>> = [], over: Partial<ReconcileKnowledge> = {}) {
  const map = new Map(rows.map((r) => [r.organizationId, { ...r, updatedAt: NOW }]));
  const teams = memoryBusinessTeams(map, new Map());
  let writes = 0;
  const options = (dryRun: boolean) => ({
    dryRun,
    known: { teams: structuredClone(map), userIds: new Set<string>(), linkedUids: new Set<string>(), ...over },
    records: { teams: { record: async (i: Parameters<typeof teams.record>[0]) => { writes += 1; await teams.record(i); } }, now: () => NOW },
  });
  return { map, options, writes: () => writes };
}

const m = (id: string, role: SeedMember['role'] = 'MEMBER', status: SeedMember['status'] = 'ACTIVE'): SeedMember => ({ id, role, status });
const desired = (members: SeedMember[]): TeamPlan => ({ orgId: 'b1', ownerId: 'o', ownerUserId: 'user-o', members: [m('o', 'ADMIN'), ...members] });
const actual = (members: SeedMember[], source: TeamState['source'] = 'MIRROR', ownerId = 'o'): TeamState => ({ ownerId, source, members: [m('o', 'ADMIN'), ...members] });

describe('planReconcile', () => {
  it('seeds when the business has no team', () => {
    const r = planReconcile(desired([m('a')]), null);
    expect(r).toMatchObject({ kind: 'ops', ops: [{ op: 'seed', orgId: 'b1', ownerId: 'o' }] });
  });
  it('is empty when the copy matches (no drift)', () => {
    expect(planReconcile(desired([m('a')]), actual([m('a')]))).toEqual({ kind: 'ops', ops: [], kept: [], unsure: [] });
  });
  it('adds a new person and changes a role', () => {
    const r = planReconcile(desired([m('a', 'ADMIN'), m('b')]), actual([m('a')]));
    expect(r.kind === 'ops' && r.ops).toEqual([
      { op: 'mirror', orgId: 'b1', id: 'a', role: 'ADMIN', status: 'ACTIVE' },
      { op: 'mirror', orgId: 'b1', id: 'b', role: 'MEMBER', status: 'ACTIVE' },
    ]);
  });
  it('marks a person MTB3A no longer lists as REMOVED, never deleting, and leaves an already REMOVED row alone', () => {
    const r = planReconcile(desired([]), actual([m('gone'), m('old', 'MEMBER', 'REMOVED')]));
    expect(r.kind === 'ops' && r.ops).toEqual([{ op: 'mirror', orgId: 'b1', id: 'gone', role: 'MEMBER', status: 'REMOVED' }]);
  });
  it('brings back someone MTB3A lists again', () => {
    const r = planReconcile(desired([m('a')]), actual([m('a', 'MEMBER', 'REMOVED')]));
    expect(r.kind === 'ops' && r.ops).toEqual([{ op: 'mirror', orgId: 'b1', id: 'a', role: 'MEMBER', status: 'ACTIVE' }]);
  });
  it('expires an invitation that is no longer live', () => {
    const r = planReconcile(desired([]), actual([m('invite:x', 'MEMBER', 'INVITED')]));
    expect(r.kind === 'ops' && r.ops[0]).toMatchObject({ id: 'invite:x', status: 'REMOVED' });
  });
  it('skips a business already in TEAM, or whose owner differs', () => {
    expect(planReconcile(desired([]), actual([], 'TEAM'))).toEqual({ kind: 'skip', reason: 'NOT_MIRROR' });
    expect(planReconcile(desired([]), actual([], 'MIRROR', 'someone'))).toEqual({ kind: 'skip', reason: 'OWNER_CHANGED' });
  });
});

describe('reconcileAll', () => {
  const fake = (states: Record<string, TeamState | null | Error>) => {
    const calls: string[] = [];
    return {
      calls,
      client: {
        state: async (id: string) => { const s = states[id]; if (s instanceof Error) throw s; return s ?? null; },
        seed: async (id: string) => { calls.push(`seed ${id}`); return { created: true, changed: true }; },
        mirrorMember: async (id: string, who: string, _r: string, st: string) => { calls.push(`mirror ${id} ${who} ${st}`); return { changed: true }; },
        rename: async () => ({ created: false }),
        setNames: async (id: string) => { calls.push(`names ${id}`); },
        setLogo: async (id: string) => { calls.push(`logo ${id}`); },
        removeLogo: async (id: string) => { calls.push(`no-logo ${id}`); },
        changeOwner: async (id: string, ownerId: string) => { calls.push(`owner ${id} ${ownerId}`); return { ownerId, changed: true }; },
      },
    };
  };
  const plans: TeamPlan[] = [{ ...desired([m('a')]), orgId: 'new' }, { ...desired([m('a')]), orgId: 'same' }, { ...desired([]), orgId: 'drift' }, { ...desired([]), orgId: 'broken' }];
  const states = { new: null, same: actual([m('a')]), drift: actual([m('invite:x')]), broken: new Error('boom') };

  it('dry run counts and sends nothing', async () => {
    const f = fake(states);
    const r = await reconcileAll(f.client, plans, records().options(true));
    expect(f.calls).toEqual([]);
    expect(r).toMatchObject({ businesses: 4, inSync: 1, seeded: 1, changed: 1, operations: 2 });
    expect(r.skipped).toEqual([{ orgId: 'broken', reason: 'boom' }]);
  });
  it('apply sends the operations; one failing business does not stop the rest', async () => {
    const f = fake(states);
    await reconcileAll(f.client, plans, records().options(false));
    expect(f.calls).toEqual(['seed new', 'mirror drift invite:x REMOVED']);
  });
});

/** BAR-46 (G7): one team holds every app's people, so MTB3A removes only the rows it knows are its own. */
describe('whose row is it', () => {
  const UUID = '99999999-9999-4999-8999-999999999999';
  it('MTB3A’s: a row it recorded (linked or purged), its invitations, and an MTB3A user id', () => {
    const k = known({ mirrored: ['uid-member', UUID], userIds: ['user-1'], linkedUids: ['uid-member'] });
    for (const id of ['uid-member', UUID, 'invite:abc', 'user-1']) expect(rowOwner(id, k)).toBe('mtb3a');
  });
  it('unsure: a linked MTB3A person’s uid with no record, and an id shaped like ours that no account has', () => {
    const k = known({ linkedUids: ['uid-both'] });
    expect(rowOwner('uid-both', k)).toBe('unsure');
    expect(rowOwner(UUID, k)).toBe('unsure');
  });
  it('another app’s: a uid no MTB3A person is linked to', () => {
    expect(rowOwner('malafatOnlyFirebaseUid00001', known())).toBe('other');
  });
  it('Malafat-only staff stay ACTIVE while a removed MTB3A member is marked REMOVED, and what can’t be told is reported', () => {
    const r = plan(desired([m('uid-staying')]), actual([m('uid-staying'), m('uid-removed'), m('malafat-staff'), m('uid-both')]), known({ mirrored: ['o', 'uid-staying', 'uid-removed'], linkedUids: ['uid-both', 'uid-staying'] }));
    expect(r).toEqual({ kind: 'ops', ops: [{ op: 'mirror', orgId: 'b1', id: 'uid-removed', role: 'MEMBER', status: 'REMOVED' }], kept: ['malafat-staff'], unsure: ['uid-both'] });
  });
  it('rows left alone are not drift', () => {
    expect(plan(desired([]), actual([m('malafat-staff')]), known())).toEqual({ kind: 'ops', ops: [], kept: ['malafat-staff'], unsure: [] });
  });
});

describe('what MTB3A records of a team', () => {
  const noDetails = {
    setNames: async () => { throw new Error('no names expected'); },
    setLogo: async () => { throw new Error('no logo expected'); },
    removeLogo: async () => { throw new Error('no logo expected'); },
  };
  const team = (initial: TeamState | null) => {
    let state = initial;
    return {
      get: () => state,
      set: (next: TeamState) => { state = next; },
      client: {
        state: async () => structuredClone(state),
        seed: async (_o: string, ownerId: string, members: SeedMember[]) => { state = { ownerId, source: 'MIRROR', members }; return { created: true, changed: true }; },
        rename: async () => ({ created: false }),
        ...noDetails,
        changeOwner: async (_o: string, ownerId: string, expectedOwnerId: string) => {
          if (state!.source !== 'MIRROR') throw new TeamClientError(409, 'NOT_MIRRORED');
          if (state!.ownerId === ownerId) return { ownerId, changed: false };
          if (state!.ownerId !== expectedOwnerId) throw new TeamClientError(409, 'OWNER_MISMATCH');
          state = { ...state!, ownerId, members: [...state!.members.filter((x) => x.id !== ownerId), { id: ownerId, role: 'ADMIN', status: 'ACTIVE' }] };
          return { ownerId, changed: true };
        },
        mirrorMember: async (_o: string, id: string, role: SeedMember['role'], status: SeedMember['status']) => { state!.members = [...state!.members.filter((x) => x.id !== id), { id, role, status }]; return { changed: true }; },
      },
    };
  };

  it('a member removed from MTB3A is REMOVED on the next run; staff another app added meanwhile are not', async () => {
    const t = team(null);
    const r = records();
    await reconcileAll(t.client, [desired([m('uid-a')])], r.options(false));
    expect(r.map.get('b1')).toMatchObject({ source: 'MIRROR', mirroredMemberIds: ['o', 'uid-a'] });
    t.get()!.members.push(m('malafat-staff'));
    const report = await reconcileAll(t.client, [desired([])], r.options(false));
    expect(report).toMatchObject({ operations: 1, kept: [{ orgId: 'b1', ids: ['malafat-staff'] }], unsure: [] });
    expect(Object.fromEntries(t.get()!.members.map((x) => [x.id, x.status]))).toEqual({ o: 'ACTIVE', 'uid-a': 'REMOVED', 'malafat-staff': 'ACTIVE' });
    // Let go by MTB3A, then added by the other app: that app's row from now on.
    expect(r.map.get('b1')!.mirroredMemberIds).toEqual(['o']);
    await t.client.mirrorMember('b1', 'uid-a', 'MEMBER', 'ACTIVE');
    expect(await reconcileAll(t.client, [desired([])], r.options(false))).toMatchObject({ operations: 0, inSync: 1 });
  });

  it('a run that stops half way still knows its own rows', async () => {
    const t = team(actual([m('uid-a')]));
    const r = records([{ organizationId: 'b1', source: 'MIRROR', mirroredMemberIds: ['o', 'uid-a'] }]);
    const down = { ...t.client, mirrorMember: async () => { throw new Error('down'); } };
    expect((await reconcileAll(down, [desired([m('uid-b')])], r.options(false))).skipped).toEqual([{ orgId: 'b1', reason: 'down' }]);
    expect(r.map.get('b1')!.mirroredMemberIds).toEqual(['o', 'uid-a', 'uid-b']);
    await reconcileAll(t.client, [desired([m('uid-b')])], r.options(false));
    expect(t.get()!.members.find((x) => x.id === 'uid-a')!.status).toBe('REMOVED');
  });

  it('a dry run and a quiet run write nothing', async () => {
    const dry = records();
    await reconcileAll(team(null).client, [desired([m('a')])], dry.options(true));
    expect(dry.writes()).toBe(0);
    const quiet = records([{ organizationId: 'b1', source: 'MIRROR', mirroredMemberIds: ['a', 'o'] }]);
    await reconcileAll(team(actual([m('a')])).client, [desired([m('a')])], quiet.options(false));
    expect(quiet.writes()).toBe(0);
  });

  it('a flip to TEAM is recorded and the team is untouched; a return to MIRROR is recorded too', async () => {
    const t = team(actual([m('a')], 'TEAM'));
    const r = records([{ organizationId: 'b1', source: 'MIRROR', mirroredMemberIds: ['a', 'o'] }]);
    expect((await reconcileAll(t.client, [desired([])], r.options(false))).skipped).toEqual([{ orgId: 'b1', reason: 'NOT_MIRROR' }]);
    expect(r.map.get('b1')).toMatchObject({ source: 'TEAM' });
    expect(t.get()!.members.find((x) => x.id === 'a')!.status).toBe('ACTIVE');
    t.set(actual([m('a')], 'MIRROR'));
    await reconcileAll(t.client, [desired([m('a')])], r.options(false));
    expect(r.map.get('b1')).toMatchObject({ source: 'MIRROR' });
  });

  /** The team as copied while the owner's id was still their MTB3A user id. */
  const beforeLink = (extra: SeedMember[] = []): TeamState => ({ ownerId: 'user-o', source: 'MIRROR', members: [m('user-o', 'ADMIN'), ...extra] });
  const recorded = (ids: string[], over: Partial<ReconcileKnowledge> = {}) => records([{ organizationId: 'b1', source: 'MIRROR', mirroredMemberIds: ids }], { userIds: new Set(['user-o', 'user-p']), linkedUids: new Set(['o']), ...over });
  const statuses = (t: ReturnType<typeof team>) => Object.fromEntries(t.get()!.members.map((x) => [x.id, `${x.role} ${x.status}`]));

  it('changes the owner, then copies the rest in the same run: the old id and a removed member go, another app’s staff stay', async () => {
    const t = team(beforeLink([m('leaver'), m('malafat-staff')]));
    const r = recorded(['leaver', 'user-o']);
    const report = await reconcileAll(t.client, [desired([m('new')])], r.options(false));
    expect(report).toMatchObject({ changed: 1, inSync: 0, skipped: [], ownerStuck: [], ownerMoved: [{ orgId: 'b1', teamOwnerId: 'user-o', ownerId: 'o', linked: true }], operations: 4 });
    expect(t.get()!.ownerId).toBe('o');
    expect(statuses(t)).toEqual({ o: 'ADMIN ACTIVE', new: 'MEMBER ACTIVE', leaver: 'MEMBER REMOVED', 'user-o': 'ADMIN REMOVED', 'malafat-staff': 'MEMBER ACTIVE' });
    expect(r.map.get('b1')!.mirroredMemberIds).toEqual(['new', 'o']);
    expect(await reconcileAll(t.client, [desired([m('new')])], r.options(false))).toMatchObject({ inSync: 1, operations: 0, ownerMoved: [] });
  });

  it('a handover: the former owner gets their real role, and is let go when they are no longer a member', async () => {
    const handed = (): TeamState => ({ ownerId: 'uid-p', source: 'MIRROR', members: [m('uid-p', 'ADMIN'), m('o')] });
    const over = { linkedUids: new Set(['o', 'uid-p']) };
    const stays = team(handed());
    expect(await reconcileAll(stays.client, [desired([m('uid-p')])], recorded(['o', 'uid-p'], over).options(false))).toMatchObject({ ownerMoved: [{ teamOwnerId: 'uid-p', ownerId: 'o', linked: false }], ownerStuck: [] });
    expect(statuses(stays)).toEqual({ o: 'ADMIN ACTIVE', 'uid-p': 'MEMBER ACTIVE' });
    // Even with no record of them: only MTB3A sets the owner of a MIRROR team, so the row is its own.
    const leaves = team(handed());
    expect(await reconcileAll(leaves.client, [desired([])], recorded([], over).options(false))).toMatchObject({ unsure: [] });
    expect(statuses(leaves)).toEqual({ o: 'ADMIN ACTIVE', 'uid-p': 'ADMIN REMOVED' });
  });

  it('a dry run counts what an apply would do, and changes and records nothing', async () => {
    const t = team(beforeLink([m('leaver')]));
    const r = recorded(['leaver', 'user-o']);
    const before = structuredClone(t.get());
    const dry = await reconcileAll(t.client, [desired([m('new')])], r.options(true));
    expect(t.get()).toEqual(before);
    expect(r.writes()).toBe(0);
    expect(dry).toMatchObject({ operations: 4, changed: 1, ownerStuck: [] });
    expect(await reconcileAll(t.client, [desired([m('new')])], r.options(false))).toEqual(dry);
  });

  it.each([
    ['the Team service has no such call yet (0.15.0)', 404, 'NOT_FOUND'],
    ['the owner changed meanwhile', 409, 'OWNER_MISMATCH'],
  ])('%s: the business is reported and left as it is, and the others are copied', async (_name, status, code) => {
    const t = team(beforeLink([m('leaver')]));
    const other = team({ ...actual([m('leaver')]) });
    const pick = (id: string) => (id === 'b1' ? t.client : other.client);
    const client = {
      state: (id: string) => pick(id).state(),
      seed: (id: string, ownerId: string, members: SeedMember[]) => pick(id).seed(id, ownerId, members),
      mirrorMember: (id: string, who: string, role: SeedMember['role'], st: SeedMember['status']) => pick(id).mirrorMember(id, who, role, st),
      rename: async () => ({ created: false }),
      ...noDetails,
      changeOwner: async () => { throw new TeamClientError(status, code); },
    };
    const r = records([{ organizationId: 'b1', source: 'MIRROR', mirroredMemberIds: ['leaver', 'user-o'] }, { organizationId: 'b2', source: 'MIRROR', mirroredMemberIds: ['leaver', 'o'] }], { userIds: new Set(['user-o']) });
    const before = structuredClone(t.get());
    const report = await reconcileAll(client, [desired([]), { ...desired([]), orgId: 'b2' }], r.options(false));
    expect(report).toMatchObject({ skipped: [{ orgId: 'b1', reason: 'OWNER_CHANGED' }], ownerMoved: [], ownerStuck: [{ orgId: 'b1', teamOwnerId: 'user-o', ownerId: 'o', linked: true, because: code }], changed: 1, operations: 1 });
    expect(t.get()).toEqual(before);
    expect(r.map.get('b1')).toMatchObject({ source: 'MIRROR', mirroredMemberIds: ['leaver', 'user-o'] });
    expect(statuses(other)).toMatchObject({ leaver: 'MEMBER REMOVED' });
  });

  it('a run that stops after the owner changed finishes on the next one', async () => {
    const t = team(beforeLink());
    const r = recorded(['user-o']);
    const down = { ...t.client, mirrorMember: async () => { throw new Error('down'); } };
    expect(await reconcileAll(down, [desired([])], r.options(false))).toMatchObject({ skipped: [{ orgId: 'b1', reason: 'down' }], ownerStuck: [] });
    expect(r.map.get('b1')!.mirroredMemberIds).toEqual(['o', 'user-o']);
    // The person's account is gone meanwhile: the record alone still says the old id was MTB3A's.
    await reconcileAll(t.client, [desired([])], { ...r.options(false), known: { ...r.options(false).known, userIds: new Set() } });
    expect(statuses(t)).toEqual({ o: 'ADMIN ACTIVE', 'user-o': 'ADMIN REMOVED' });
  });

  it('any other failure of the change is reported as stuck too; a team moved to TEAM meanwhile is not', async () => {
    const failing = (e: Error) => reconcileAll({ ...team(beforeLink()).client, changeOwner: async () => { throw e; } }, [desired([])], recorded(['user-o']).options(false));
    expect(await failing(new Error('timeout'))).toMatchObject({ skipped: [{ orgId: 'b1', reason: 'timeout' }], ownerStuck: [{ because: 'timeout' }], ownerMoved: [] });
    expect(await failing(new TeamClientError(409, 'NOT_MIRRORED'))).toMatchObject({ skipped: [{ orgId: 'b1' }], ownerStuck: [], ownerMoved: [] });
  });

  it('a team whose owner no MTB3A person has as an id is left alone: a reset must not take the owner’s uid out of the team', async () => {
    const t = team(actual([], 'MIRROR', 'uid-reset'));
    const report = await reconcileAll(t.client, [desired([m('a')])], recorded(['uid-reset']).options(false));
    expect(report).toMatchObject({ operations: 0, skipped: [{ orgId: 'b1', reason: 'OWNER_CHANGED' }], ownerStuck: [{ orgId: 'b1', teamOwnerId: 'uid-reset', ownerId: 'o', linked: false, because: 'TEAM_OWNER_UNKNOWN' }] });
    expect(t.get()!.ownerId).toBe('uid-reset');
  });

  it('a TEAM business whose team is missing is reported, never seeded', async () => {
    const t = team(null);
    const r = records([{ organizationId: 'b1', source: 'TEAM', mirroredMemberIds: ['o'] }]);
    expect((await reconcileAll(t.client, [desired([])], r.options(false))).skipped).toEqual([{ orgId: 'b1', reason: 'TEAM_MISSING' }]);
    expect(t.get()).toBeNull();
  });
});
