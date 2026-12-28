import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { TeamClient } from '../team-client.js';
import { createTeamRegister } from '../team-register.js';

/** MUT-2554 (ADR-799): a business an app makes is in the Team service, or the reconciler is left to do it. */
const logger = pino({ level: 'silent' });
type Client = Pick<TeamClient, 'state' | 'seed'>;
const client = (over: Partial<Client> = {}) => ({ state: vi.fn(over.state ?? (async () => null)), seed: vi.fn(over.seed ?? (async () => ({ created: true, changed: true }))) });
const NOW = new Date('2026-12-26T12:00:00Z');
const call = (c: Client, budgetMs?: number, teams = new MemoryLedgerStore().businessTeams) => createTeamRegister({ client: c, teams, now: () => NOW, logger, ...(budgetMs ? { budgetMs } : {}) })({ organizationId: 'org-1', uid: 'uid-1' });

describe('createTeamRegister', () => {
  it('seeds a business the Team service does not have, with its owner as the one admin', async () => {
    const c = client();
    expect(await call(c)).toBe(true);
    expect(c.seed).toHaveBeenCalledExactlyOnceWith('org-1', 'uid-1', [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }]);
  });

  it('sends the business’s name with TEAM_NAMES, and never without (MUT-2722)', async () => {
    const seedOf = async (names: boolean, name?: string) => {
      const c = client();
      await createTeamRegister({ client: c, teams: new MemoryLedgerStore().businessTeams, now: () => NOW, logger, names })({ organizationId: 'org-1', uid: 'uid-1', ...(name === undefined ? {} : { name }) });
      return (c.seed.mock.calls[0] as unknown[]).slice(3);
    };
    expect(await seedOf(true, ' Studio ')).toEqual(['Studio']);
    expect(await seedOf(false, 'Studio')).toEqual([]);
    expect(await seedOf(true, '  ')).toEqual([]);
    expect(await seedOf(true)).toEqual([]);
  });

  it('never seeds over a team that exists, and says whether this person owns it', async () => {
    const mine = client({ state: async () => ({ ownerId: 'uid-1', source: 'TEAM', members: [] }) });
    const theirs = client({ state: async () => ({ ownerId: 'uid-2', source: 'MIRROR', members: [] }) });
    expect(await call(mine)).toBe(true);
    expect(await call(theirs)).toBe(false);
    expect(mine.seed).not.toHaveBeenCalled();
    expect(theirs.seed).not.toHaveBeenCalled();
  });

  it('records its row before sending it, beside the ones already recorded', async () => {
    const { businessTeams } = new MemoryLedgerStore();
    await businessTeams.record({ organizationId: 'org-1', source: 'MIRROR', mirroredMemberIds: ['uid-0'], at: NOW });
    await call(client({ seed: async () => { throw new Error('down'); } }), undefined, businessTeams);
    expect(await businessTeams.get('org-1')).toMatchObject({ source: 'MIRROR', mirroredMemberIds: ['uid-0', 'uid-1'] });
  });

  it('never seeds a business whose team owns itself and is missing (BAR-46)', async () => {
    const { businessTeams } = new MemoryLedgerStore();
    await businessTeams.record({ organizationId: 'org-1', source: 'TEAM', mirroredMemberIds: [], at: NOW });
    const c = client();
    expect(await call(c, undefined, businessTeams)).toBe(false);
    expect(c.seed).not.toHaveBeenCalled();
    expect(await businessTeams.get('org-1')).toMatchObject({ source: 'TEAM' });
  });

  it('answers false, never throws, when the service fails or is slow', async () => {
    expect(await call(client({ state: async () => { throw new Error('down'); } }))).toBe(false);
    expect(await call(client({ seed: async () => { throw new Error('down'); } }))).toBe(false);
    expect(await call(client({ state: () => new Promise(() => undefined) }), 20)).toBe(false);
  });
});
