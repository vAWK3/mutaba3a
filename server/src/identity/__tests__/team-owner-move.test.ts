import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { accountantHarness, businessOf, person } from '../../__tests__/helpers/accountants.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { SeedMember, TeamSource } from '../team-client.js';
import { TeamClientError } from '../team-client.js';
import { createTeamOwnerMove } from '../team-owner-move.js';
import { createTeamReconciler, type TeamSnapshot } from '../team-reconciler.js';

/** Right after a link the team's owner becomes the person's Barmajiyat uid, so their bill opens; the reconciler does what this misses. */
const NOW = new Date('2026-12-30T12:00:00Z');
const now = () => NOW;
const UID = 'uid-1';
interface Copy { ownerId: string; source: TeamSource; members: SeedMember[] }

async function world(fail?: 'state' | 'changeOwner' | 'slow') {
  const store = new MemoryLedgerStore();
  const h = accountantHarness({ store });
  const p = await person(h);
  const mine = await businessOf(h, p);
  const copies = new Map<string, Copy>([[mine, { ownerId: p.userId, source: 'MIRROR', members: [{ id: p.userId, role: 'ADMIN', status: 'ACTIVE' }] }]]);
  await store.businessTeams.record({ organizationId: mine, source: 'MIRROR', mirroredMemberIds: [p.userId], at: NOW });
  const down = { value: fail };
  const client = {
    state: async (id: string) => {
      if (down.value === 'state') throw new Error('down');
      if (down.value === 'slow') await new Promise((r) => setTimeout(r, 200));
      return copies.get(id) ?? null;
    },
    changeOwner: async (id: string, ownerId: string, expected: string) => {
      if (down.value === 'changeOwner') throw new Error('down');
      const copy = copies.get(id)!;
      if (copy.ownerId !== expected) throw new TeamClientError(409, 'OWNER_MISMATCH');
      copies.set(id, { ...copy, ownerId, members: [...copy.members.filter((m) => m.id !== ownerId), { id: ownerId, role: 'ADMIN', status: 'ACTIVE' }] });
      return { ownerId, changed: true };
    },
    seed: async () => ({ created: true, changed: true }),
    rename: async () => ({ created: false }),
    mirrorMember: async (id: string, member: string, role: SeedMember['role'], status: SeedMember['status']) => {
      const copy = copies.get(id)!;
      copies.set(id, { ...copy, members: [...copy.members.filter((m) => m.id !== member), ...(status === 'REMOVED' ? [] : [{ id: member, role, status }])] });
      return { changed: true };
    },
  };
  const move = createTeamOwnerMove({ client: client as never, store, now, logger: pino({ level: 'silent' }), waitMs: 50 });
  const job = async () => createTeamReconciler({
    client: client as never, teams: store.businessTeams, now,
    load: async (): Promise<TeamSnapshot> => ({
      census: { orgs: [{ organizationId: mine, profileType: 'BUSINESS', ownerUserId: p.userId, personalOwnerUserId: null, memberSynced: false, firmEnabled: false }], memberships: [{ userId: p.userId, organizationId: mine, role: 'OWNER' }], invitations: [] },
      uids: new Map([[p.userId, UID]]), teams: new Map([[mine, (await store.businessTeams.get(mine))!]]), userIds: new Set([p.userId]), memberSince: new Map(),
    }),
  }).run(false);
  return { store, p, mine, copies, move, job, down };
}

describe('the owner in the Team service right after a link', () => {
  it('moves at once, and the job then only removes the old id', async () => {
    const w = await world();
    await w.move({ userId: w.p.userId, uid: UID });
    expect(w.copies.get(w.mine)!.ownerId).toBe(UID);
    expect((await w.store.businessTeams.get(w.mine))!.mirroredMemberIds.sort()).toEqual([UID, w.p.userId].sort());
    expect(await w.job()).toMatchObject({ skipped: 0, ownerMoved: 0 });
    expect(w.copies.get(w.mine)).toMatchObject({ ownerId: UID, members: [{ id: UID, role: 'ADMIN', status: 'ACTIVE' }] });
  });

  it.each(['state', 'changeOwner'] as const)('the service fails (%s): the link is not held up, and the job moves the owner', async (fail) => {
    const w = await world(fail);
    await expect(w.move({ userId: w.p.userId, uid: UID })).resolves.toBeUndefined();
    expect(w.copies.get(w.mine)!.ownerId).toBe(w.p.userId);
    w.down.value = undefined;
    expect(await w.job()).toMatchObject({ skipped: 0 });
    expect(w.copies.get(w.mine)!.ownerId).toBe(UID);
  });

  it('a slow service: the caller goes on after the wait, and the move still ends by itself', async () => {
    const w = await world('slow');
    await w.move({ userId: w.p.userId, uid: UID });
    expect(w.copies.get(w.mine)!.ownerId).toBe(w.p.userId);
    await vi.waitFor(() => expect(w.copies.get(w.mine)!.ownerId).toBe(UID));
  });

  it('keeps ids the job recorded while the Team service was answering', async () => {
    const w = await world('slow');
    const moving = w.move({ userId: w.p.userId, uid: UID });
    await w.store.businessTeams.record({ organizationId: w.mine, source: 'MIRROR', mirroredMemberIds: [w.p.userId, 'invite:new'], at: NOW });
    await moving;
    await vi.waitFor(() => expect(w.copies.get(w.mine)!.ownerId).toBe(UID));
    expect((await w.store.businessTeams.get(w.mine))!.mirroredMemberIds.sort()).toEqual([UID, 'invite:new', w.p.userId].sort());
  });

  it('leaves alone a team that owns itself, one owned by somebody else, and a business of another owner', async () => {
    const w = await world();
    w.copies.set(w.mine, { ...w.copies.get(w.mine)!, source: 'TEAM' });
    await w.move({ userId: w.p.userId, uid: UID });
    expect(w.copies.get(w.mine)!.ownerId).toBe(w.p.userId);
    w.copies.set(w.mine, { ownerId: 'uid-other', source: 'MIRROR', members: [] });
    await w.move({ userId: w.p.userId, uid: UID });
    expect(w.copies.get(w.mine)!.ownerId).toBe('uid-other');
    w.copies.set(w.mine, { ownerId: 'stranger', source: 'MIRROR', members: [] });
    await w.move({ userId: 'stranger', uid: 'uid-2' });
    expect(w.copies.get(w.mine)!.ownerId).toBe('stranger');
  });
});
