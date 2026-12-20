import { describe, expect, it } from 'vitest';
import type { SeedMember } from '../../identity/team-client.js';
import type { TeamPlan } from '../team-backfill/plan.js';
import { planReconcile, reconcileAll, type TeamState } from '../team-backfill/reconcile.js';

const m = (id: string, role: SeedMember['role'] = 'MEMBER', status: SeedMember['status'] = 'ACTIVE'): SeedMember => ({ id, role, status });
const desired = (members: SeedMember[]): TeamPlan => ({ orgId: 'b1', ownerId: 'o', members: [m('o', 'ADMIN'), ...members] });
const actual = (members: SeedMember[], source: TeamState['source'] = 'MIRROR', ownerId = 'o'): TeamState => ({ ownerId, source, members: [m('o', 'ADMIN'), ...members] });

describe('planReconcile', () => {
  it('seeds when the business has no team', () => {
    const r = planReconcile(desired([m('a')]), null);
    expect(r).toMatchObject({ kind: 'ops', ops: [{ op: 'seed', orgId: 'b1', ownerId: 'o' }] });
  });
  it('is empty when the copy matches (no drift)', () => {
    expect(planReconcile(desired([m('a')]), actual([m('a')]))).toEqual({ kind: 'ops', ops: [] });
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
      },
    };
  };
  const plans: TeamPlan[] = [{ ...desired([m('a')]), orgId: 'new' }, { ...desired([m('a')]), orgId: 'same' }, { ...desired([]), orgId: 'drift' }, { ...desired([]), orgId: 'broken' }];
  const states = { new: null, same: actual([m('a')]), drift: actual([m('x')]), broken: new Error('boom') };

  it('dry run counts and sends nothing', async () => {
    const f = fake(states);
    const r = await reconcileAll(f.client, plans, true);
    expect(f.calls).toEqual([]);
    expect(r).toMatchObject({ businesses: 4, inSync: 1, seeded: 1, changed: 1, operations: 2 });
    expect(r.skipped).toEqual([{ orgId: 'broken', reason: 'boom' }]);
  });
  it('apply sends the operations; one failing business does not stop the rest', async () => {
    const f = fake(states);
    await reconcileAll(f.client, plans, false);
    expect(f.calls).toEqual(['seed new', 'mirror drift x REMOVED']);
  });
});
