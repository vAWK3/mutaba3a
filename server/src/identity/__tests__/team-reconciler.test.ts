import { describe, expect, it } from 'vitest';
import { createTeamReconciler, knowledgeOf, TEAM_MIRROR_LAG_ALERT_SECONDS, type TeamSnapshot } from '../team-reconciler.js';
import { createHash } from 'node:crypto';
import { TeamClient, TeamClientError, type SeedMember, type TeamSource } from '../team-client.js';
import { planBackfill } from '../../scripts/team-backfill/plan.js';
import { reconcileAll } from '../../scripts/team-backfill/reconcile.js';
import { readTeamSnapshot } from '../team-snapshot-db.js';
import { QUERIES } from '../../scripts/census/mtb3a.js';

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

interface Copy { ownerId: string; source: TeamSource; name?: string | null; members: SeedMember[]; details?: { names?: Record<string, string>; logo?: { ref: string } } }
function fakeTeam(initial: Record<string, Copy> = {}, failFor?: string) {
  const copies = new Map(Object.entries(initial));
  const calls: string[] = [];
  const client = {
    state: async (orgId: string) => { calls.push(`state ${orgId}`); if (orgId === failFor) throw new Error('boom'); return copies.get(orgId) ?? null; },
    setNames: async (orgId: string, names: Record<string, string>) => {
      calls.push(`names ${orgId} ${JSON.stringify(names)}`);
      const copy = copies.get(orgId)!;
      copies.set(orgId, { ...copy, details: { ...copy.details, names } });
    },
    setLogo: async (orgId: string, bytes: Uint8Array, contentType: string) => {
      calls.push(`logo ${orgId} ${contentType}`);
      const copy = copies.get(orgId)!;
      copies.set(orgId, { ...copy, details: { ...copy.details, logo: { ref: createHash('sha256').update(bytes).digest('hex') } } });
    },
    removeLogo: async (orgId: string) => {
      calls.push(`logo-removed ${orgId}`);
      const copy = copies.get(orgId)!;
      copies.set(orgId, { ...copy, details: copy.details?.names ? { names: copy.details.names } : {} });
    },
    rename: async (orgId: string, ownerId: string, name: string) => {
      calls.push(`rename ${orgId} ${name}`);
      const copy = copies.get(orgId);
      if (copy && copy.ownerId !== ownerId) throw new TeamClientError(409, 'OWNER_MISMATCH');
      // As the service does it: a missing one is made, as TEAM with only its owner.
      copies.set(orgId, copy ? { ...copy, name } : { ownerId, source: 'TEAM', name, members: [{ id: ownerId, role: 'ADMIN', status: 'ACTIVE' }] });
      return { created: !copy };
    },
    seed: async (orgId: string, ownerId: string, members: SeedMember[], name?: string) => {
      calls.push(`seed ${orgId}`);
      const created = !copies.has(orgId);
      copies.set(orgId, { ownerId, source: 'MIRROR', name: name ?? null, members });
      return { created, changed: true };
    },
    changeOwner: async (orgId: string, ownerId: string, expectedOwnerId: string) => {
      calls.push(`owner ${orgId} ${ownerId}`);
      const copy = copies.get(orgId)!;
      if (copy.ownerId === ownerId) return { ownerId, changed: false };
      if (copy.ownerId !== expectedOwnerId) throw new TeamClientError(409, 'OWNER_MISMATCH');
      copies.set(orgId, { ...copy, ownerId, members: [...copy.members.filter((m) => m.id !== ownerId), { id: ownerId, role: 'ADMIN', status: 'ACTIVE' }] });
      return { ownerId, changed: true };
    },
    mirrorMember: async (orgId: string, id: string, role: SeedMember['role'], status: SeedMember['status']) => {
      calls.push(`mirror ${orgId} ${id}`);
      const copy = copies.get(orgId)!;
      if (copy.ownerId === id && (role !== 'ADMIN' || status !== 'ACTIVE')) throw new TeamClientError(409, 'OWNER_PROTECTED');
      copy.members = [...copy.members.filter((m) => m.id !== id), { id, role, status }];
      return { changed: true };
    },
  };
  return { client, calls, copies };
}
const make = (team: ReturnType<typeof fakeTeam>, snap: TeamSnapshot = snapshot()) => createTeamReconciler({ load: async () => snap, client: team.client, teams: { record: async () => undefined }, now: () => NOW });

describe('names (MUT-2722)', () => {
  const owner: SeedMember = { id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }, u2: SeedMember = { id: 'u2', role: 'MEMBER', status: 'ACTIVE' };
  const named = (b1: string, b2 = 'Two') => snapshot({ names: new Map([['b1', b1], ['b2', b2], ['p1', 'Salma']]) });
  const sent = (team: ReturnType<typeof fakeTeam>) => team.calls.filter((c) => !c.startsWith('state'));

  it('a new business is seeded with its name, never made by a rename; a personal profile’s name is never sent', async () => {
    const team = fakeTeam();
    expect(await make(team, named('One')).run(false)).toMatchObject({ seeded: 2, renamed: 0, nameStuck: 0 });
    expect(sent(team)).toEqual(['seed b1', 'seed b2']);
    expect([...team.copies].map(([id, c]) => [id, c.source, c.name])).toEqual([['b1', 'MIRROR', 'One'], ['b2', 'MIRROR', 'Two']]);
  });
  it('sends the new name of a Malafat firm, as Malafat sent it here (MAL-2041)', async () => {
    const firm = { organizationId: 'f1', profileType: null, ownerUserId: null, firmOwnerUserId: 'u1', personalOwnerUserId: null, memberSynced: true, firmEnabled: false };
    const team = fakeTeam({ f1: { ownerId: 'uid-1', source: 'MIRROR', name: 'Sader', members: [owner] } });
    await make(team, snapshot({ census: { orgs: [firm], memberships: [{ userId: 'u1', organizationId: 'f1', role: 'OWNER' }], invitations: [] }, names: new Map([['f1', 'Sader & Partners']]) })).run(false);
    expect(team.calls).toContain('rename f1 Sader & Partners');
    expect(team.copies.get('f1')!.name).toBe('Sader & Partners');
  });
  it('fills one with no name and one that was renamed, TEAM ones too, and then sends nothing', async () => {
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'TEAM', name: null, members: [owner] }, b2: { ownerId: 'uid-1', source: 'MIRROR', name: 'Old', members: [owner] } });
    expect(await make(team, named('One')).run(false)).toMatchObject({ renamed: 2, nameStuck: 0, drift: 0, changed: 0, inSync: 1, skipped: 1 });
    expect(sent(team)).toEqual(['rename b1 One', 'rename b2 Two']);
    // Its people are the team's own.
    expect(team.copies.get('b1')).toMatchObject({ source: 'TEAM', members: [owner] });
    expect(await make(team, named('One')).run(false)).toMatchObject({ renamed: 0, drift: 0 });
    expect(sent(team)).toHaveLength(2);
  });
  it('a dry run counts and sends nothing; without names nothing is compared', async () => {
    const copies = () => ({ b1: { ownerId: 'uid-1', source: 'MIRROR' as const, name: null, members: [owner, u2] }, b2: { ownerId: 'uid-1', source: 'MIRROR' as const, name: 'Two', members: [owner] } });
    const dry = fakeTeam(copies()), off = fakeTeam(copies());
    expect(await make(dry, named('One')).run(true)).toMatchObject({ renamed: 1, drift: 0 });
    expect(await make(off).run(false)).toMatchObject({ renamed: 0, nameStuck: 0, inSync: 2 });
    expect([...sent(dry), ...sent(off)]).toEqual([]);
  });
  it('a Team service that does not say the name is not sent it on every run', async () => {
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'MIRROR', members: [owner, u2] }, b2: { ownerId: 'uid-1', source: 'TEAM', members: [owner] } });
    expect(await make(team, named('One')).run(false)).toMatchObject({ renamed: 0, nameStuck: 0 });
    expect(sent(team)).toEqual([]);
  });
  it('MUT-2891: a TEAM business whose team owner differs is still named, under that owner, who stays', async () => {
    const team = fakeTeam({ b1: { ownerId: 'uid-9', source: 'TEAM', name: null, members: [] }, b2: { ownerId: 'uid-1', source: 'MIRROR', name: 'Two', members: [owner] } });
    expect(await make(team, named('One')).run(false)).toMatchObject({ renamed: 1, nameStuck: 0, ownerMoved: 0 });
    expect(sent(team)).toEqual(['rename b1 One']);
    expect(team.copies.get('b1')!.ownerId).toBe('uid-9');
  });
  it('the owner is brought first, then the name', async () => {
    const team = fakeTeam({ b1: { ownerId: 'u1', source: 'MIRROR', name: null, members: [{ ...owner, id: 'u1' }] }, b2: { ownerId: 'uid-1', source: 'MIRROR', name: 'Two', members: [owner] } });
    expect(await make(team, { ...named('One'), userIds: new Set(['u1', 'u2']) }).run(false)).toMatchObject({ ownerMoved: 1, renamed: 1, nameStuck: 0 });
    expect(sent(team).slice(0, 2)).toEqual(['owner b1 uid-1', 'rename b1 One']);
  });
  it('a name that fails holds back nobody’s removal', async () => {
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'MIRROR', name: null, members: [owner, u2, { id: 'ghost', role: 'MEMBER', status: 'ACTIVE' }] }, b2: { ownerId: 'uid-1', source: 'MIRROR', name: 'Two', members: [owner] } });
    team.client.rename = async () => { throw new Error('One is slow'); };
    expect(await make(team, named('One')).run(false)).toMatchObject({ nameStuck: 1, renamed: 0, changed: 1, skipped: 0 });
    expect(team.copies.get('b1')!.members.find((x) => x.id === 'ghost')!.status).toBe('REMOVED');
  });
  it('a name is made one the service takes: trimmed, at most 200 characters, and nothing when it is empty', async () => {
    const team = fakeTeam();
    await make(team, named(`  ${'x'.repeat(250)} `, '   ')).run(false);
    expect([team.copies.get('b1')!.name, team.copies.get('b2')!.name]).toEqual(['x'.repeat(200), null]);
    expect(await make(team, named(`  ${'x'.repeat(250)} `, '   ')).run(false)).toMatchObject({ renamed: 0 });
  });
});

describe('names by language and logo (MUT-2862)', () => {
  const owner: SeedMember = { id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }, u2: SeedMember = { id: 'u2', role: 'MEMBER', status: 'ACTIVE' };
  const bytes = new Uint8Array([1, 2, 3]);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const brands = (b1: { names: Record<string, string>; logo?: { id: string; sha256: string } }) => snapshot({ brands: new Map([['b1', b1], ['p1', { names: { en: 'Salma' } }]]) });
  const two = (source: TeamSource = 'MIRROR') => ({ b1: { ownerId: 'uid-1', source, members: [owner, u2] }, b2: { ownerId: 'uid-1', source: 'MIRROR' as const, members: [owner] } });
  const logos = () => { const read: string[] = []; return { read, load: async (orgId: string, id: string) => { read.push(`${orgId} ${id}`); return { bytes, contentType: 'image/png' }; } }; };
  const job = (team: ReturnType<typeof fakeTeam>, snap: TeamSnapshot, extra: { load?: ReturnType<typeof logos>['load']; lines?: unknown[] } = {}) =>
    createTeamReconciler({ load: async () => snap, client: team.client, teams: { record: async () => undefined }, now: () => NOW, logo: extra.load ?? logos().load, log: (line) => { extra.lines?.push(line); } });
  const sent = (team: ReturnType<typeof fakeTeam>) => team.calls.filter((c) => c.startsWith('names') || c.startsWith('logo'));

  it('sends changed names and logo once, to a TEAM business too, and reads the file only when its id changed', async () => {
    const team = fakeTeam(two('TEAM'));
    const files = logos();
    const snap = brands({ names: { ar: ' زيتون ', en: 'Zaytoun' }, logo: { id: 'l1', sha256: sha } });
    expect(await job(team, snap, { load: files.load }).run(false)).toMatchObject({ detailsSent: 1, detailsStuck: 0, drift: 0 });
    expect(sent(team)).toEqual(['names b1 {"ar":"زيتون","en":"Zaytoun"}', 'logo b1 image/png']);
    expect(files.read).toEqual(['b1 l1']);
    expect(await job(team, snap, { load: files.load }).run(false)).toMatchObject({ detailsSent: 0 });
    expect(sent(team)).toHaveLength(2);
    expect(files.read).toHaveLength(1);
  });

  it('a seeded business gets them in the same run; a name taken away is taken away', async () => {
    const team = fakeTeam();
    expect(await job(team, brands({ names: { en: 'Zaytoun' } })).run(false)).toMatchObject({ seeded: 2, detailsSent: 1 });
    expect(sent(team)).toEqual(['names b1 {"en":"Zaytoun"}']);
    expect(await job(team, brands({ names: {} })).run(false)).toMatchObject({ detailsSent: 1 });
    expect(sent(team).at(-1)).toBe('names b1 {}');
  });

  it('the last name cleared and the logo removed reach the team once, though nothing is left to read', async () => {
    const team = fakeTeam(two());
    await job(team, brands({ names: { en: 'Zaytoun' }, logo: { id: 'l1', sha256: sha } })).run(false);
    // Nothing left for b1: the snapshot has no row for it at all.
    const gone = snapshot({ brands: new Map() });
    expect(await job(team, gone).run(false)).toMatchObject({ detailsSent: 1, detailsStuck: 0 });
    expect(sent(team).slice(-2)).toEqual(['names b1 {}', 'logo-removed b1']);
    expect(await job(team, gone).run(false)).toMatchObject({ detailsSent: 0 });
    expect(sent(team)).toHaveLength(4);
  });

  it('every business’s members go before anyone’s names or logo, so a hanging route delays nobody’s removal', async () => {
    const ghost: SeedMember = { id: 'ghost', role: 'MEMBER', status: 'ACTIVE' };
    const team = fakeTeam({ b1: { ownerId: 'uid-1', source: 'MIRROR', members: [owner, u2, ghost] }, b2: { ownerId: 'uid-1', source: 'MIRROR', members: [owner, ghost] } });
    await job(team, brands({ names: { en: 'Z' }, logo: { id: 'l1', sha256: sha } })).run(false);
    expect(team.calls.filter((c) => !c.startsWith('state'))).toEqual(['mirror b1 ghost', 'mirror b2 ghost', 'names b1 {"en":"Z"}', 'logo b1 image/png']);
  });

  it('an owner changed again during the run: nothing is sent about that business', async () => {
    const team = fakeTeam({ b1: { ownerId: 'u1', source: 'MIRROR', members: [{ id: 'u1', role: 'ADMIN', status: 'ACTIVE' }] } });
    team.client.changeOwner = async (orgId: string, ownerId: string) => {
      team.copies.set(orgId, { ...team.copies.get(orgId)!, ownerId: 'someone-else' });
      return { ownerId, changed: true };
    };
    expect(await job(team, brands({ names: { en: 'Z' } })).run(false)).toMatchObject({ skipped: 1, detailsSent: 0 });
    expect(sent(team)).toEqual([]);
  });

  it('a last name cleared in MTB3A is read as nothing and cleared in the team (loader to reconciler)', async () => {
    const reader = (firmName: string | null) => ({
      rows: async (sql: string): Promise<Array<Record<string, unknown>>> => {
        if (sql.includes('"business_brand_locales"')) return firmName === null ? [] : [{ organizationId: 'b1', locale: 'en', firmName }];
        if (sql === QUERIES.orgs) return [{ id: 'b1', profileType: 'BUSINESS', ownerUserId: 'u1', firmOwnerUserId: null, personalOwnerUserId: null, memberSynced: false, firmEnabled: false }];
        if (sql.includes('FROM "memberships"')) return [{ userId: 'u1', organizationId: 'b1', role: 'OWNER', createdAt: at(300) }];
        if (sql.includes('FROM "barmajiyat_identities"')) return [{ userId: 'u1', uid: 'uid-1' }];
        if (sql.includes('FROM "users"')) return [{ id: 'u1' }];
        return [];
      },
    });
    const team = fakeTeam();
    const run = async (firmName: string | null) => {
      const load = () => readTeamSnapshot(reader(firmName), { brand: true });
      return createTeamReconciler({ load, client: team.client, teams: { record: async () => undefined }, now: () => NOW, logo: async () => null }).run(false);
    };
    expect(await run('Zaytoun')).toMatchObject({ seeded: 1, detailsSent: 1 });
    expect(await run(null)).toMatchObject({ detailsSent: 1, detailsStuck: 0 });
    expect(sent(team)).toEqual(['names b1 {"en":"Zaytoun"}', 'names b1 {}']);
  });

  it('a dry run counts and sends nothing; with TEAM_BRAND off nothing is compared', async () => {
    const dry = fakeTeam(two()), off = fakeTeam(two()), files = logos();
    expect(await job(dry, brands({ names: { en: 'Z' }, logo: { id: 'l1', sha256: sha } }), { load: files.load }).run(true)).toMatchObject({ detailsSent: 1 });
    expect(await job(off, snapshot()).run(false)).toMatchObject({ detailsSent: 0, detailsStuck: 0 });
    expect([...sent(dry), ...sent(off), ...files.read]).toEqual([]);
  });

  it('a refused logo is logged by business id once, not sent again until it changes, and holds back no member', async () => {
    const team = fakeTeam({ ...two(), b1: { ownerId: 'uid-1', source: 'MIRROR', members: [owner] } });
    let tries = 0;
    team.client.setLogo = async () => { tries += 1; throw new TeamClientError(400, 'LOGO_TYPE'); };
    const lines: unknown[] = [];
    const reconciler = job(team, brands({ names: {}, logo: { id: 'l1', sha256: sha } }), { lines });
    expect(await reconciler.run(false)).toMatchObject({ detailsStuck: 1, detailsSent: 0, changed: 1, skipped: 0 });
    expect(await reconciler.run(false)).toMatchObject({ detailsStuck: 1, inSync: 2 });
    expect(tries).toBe(1);
    expect(lines).toEqual([{ event: 'team_logo_refused', businessId: 'b1', code: 'LOGO_TYPE' }]);
    expect(team.copies.get('b1')!.members.map((m) => m.id)).toContain('u2');
  });

  it('a failure that may pass is tried again on the next run', async () => {
    const team = fakeTeam(two());
    const setNames = team.client.setNames;
    team.client.setNames = async () => { throw new TeamClientError(503, 'UNAVAILABLE'); };
    const reconciler = job(team, brands({ names: { en: 'Z' } }));
    expect(await reconciler.run(false)).toMatchObject({ detailsStuck: 1 });
    team.client.setNames = setNames;
    expect(await reconciler.run(false)).toMatchObject({ detailsSent: 1, detailsStuck: 0 });
  });
});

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

  const before = snapshot({ uids: new Map() });
  // u1 owns b1 and b2 and links their Barmajiyat account; u2 leaves b1 meanwhile.
  const linked = snapshot({ census: { ...before.census, memberships: before.census.memberships.filter((m) => m.userId !== 'u2') } });

  it('an owner who links their Barmajiyat account after the first seed: the team’s owner becomes the uid, and a removal goes through in the same run', async () => {
    const team = fakeTeam();
    expect(await make(team, before).run(false)).toMatchObject({ seeded: 2, ownerMoved: 0, ownerChanged: 0, ownerLinked: 0 });
    expect(team.copies.get('b1')!.ownerId).toBe('u1');
    expect(await make(team, linked).run(true)).toMatchObject({ dryRun: true, ownerMoved: 2, ownerChanged: 0, drift: 5 });
    expect(team.copies.get('b1')!.ownerId).toBe('u1');
    // The owner's own membership is old; their new id is no late change.
    expect(await make(team, { ...linked, memberSince: new Map([['b1:u1', at(9000)], ['b2:u1', at(9000)]]) }).run(false)).toMatchObject({ skipped: 0, changed: 2, ownerMoved: 2, ownerChanged: 0, ownerLinked: 0, drift: 5, undatedChanges: 5, oldestUnmirroredSeconds: null });
    for (const id of ['b1', 'b2']) expect(team.copies.get(id)!.ownerId).toBe('uid-1');
    expect(Object.fromEntries(team.copies.get('b1')!.members.map((m) => [m.id, m.status]))).toEqual({ 'uid-1': 'ACTIVE', u1: 'REMOVED', u2: 'REMOVED' });
    expect(await make(team, linked).run(false)).toMatchObject({ inSync: 2, drift: 0, ownerMoved: 0 });
  });

  it('through the real client, a Team service still on 0.15.0: that business is stuck and untouched as before, the others are copied', async () => {
    const team = fakeTeam();
    await make(team, before).run(false);
    team.copies.set('b2', { ownerId: 'uid-1', source: 'MIRROR', members: [{ id: 'uid-1', role: 'ADMIN', status: 'ACTIVE' }, { id: 'u2', role: 'MEMBER', status: 'ACTIVE' }] });
    const untouched = structuredClone(team.copies.get('b1'));
    const paths: string[] = [];
    const fetch = (async (url: URL, init: RequestInit) => {
      const [, , , orgId, what, id] = url.pathname.split('/') as string[];
      paths.push(`${init.method} ${what}`);
      if (what === 'state') return Response.json(team.copies.get(orgId!));
      if (what === 'members') { const b = JSON.parse(String(init.body)) as SeedMember; return Response.json(await team.client.mirrorMember(orgId!, id!, b.role, b.status)); }
      return Response.json({ error: { code: 'NOT_FOUND', message: 'No such route' } }, { status: 404 });
    }) as unknown as typeof globalThis.fetch;
    const client = new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's', fetch });
    const summary = await createTeamReconciler({ load: async () => linked, client, teams: { record: async () => undefined }, now: () => NOW }).run(false);
    expect(summary).toMatchObject({ skipped: 1, ownerChanged: 1, ownerLinked: 1, ownerMoved: 0, changed: 1, drift: 1 });
    expect(paths).toEqual(['GET state', 'PUT owner', 'GET state', 'PUT members']);
    expect(team.copies.get('b1')).toEqual(untouched);
    expect(team.copies.get('b2')!.members.find((m) => m.id === 'u2')!.status).toBe('REMOVED');
  });

  it('another member linking is not stuck: their old row is REMOVED and the uid takes its place', async () => {
    const team = fakeTeam();
    await make(team).run(false);
    const linked = snapshot({ uids: new Map([['u1', 'uid-1'], ['u2', 'uid-2']]) });
    expect(await make(team, linked).run(false)).toMatchObject({ skipped: 0, ownerChanged: 0, changed: 1 });
    expect(Object.fromEntries(team.copies.get('b1')!.members.map((m) => [m.id, m.status]))).toEqual({ 'uid-1': 'ACTIVE', u2: 'REMOVED', 'uid-2': 'ACTIVE' });
  });

  it('a business handed to another partner: they own the team, and the former owner keeps the access MTB3A gives them', async () => {
    const handed = (ownerUserId: string): TeamSnapshot => snapshot({ census: { orgs: [org('b1', 'BUSINESS', ownerUserId)], memberships: [{ userId: 'u1', organizationId: 'b1', role: 'OWNER' }, { userId: 'u2', organizationId: 'b1', role: 'BOOKKEEPER' }], invitations: [] } });
    const team = fakeTeam();
    await make(team, handed('u2')).run(false);
    expect(team.copies.get('b1')!.ownerId).toBe('u2');
    expect(await make(team, handed('u1')).run(false)).toMatchObject({ skipped: 0, ownerMoved: 1, ownerChanged: 0 });
    expect(team.copies.get('b1')!.ownerId).toBe('uid-1');
    expect(Object.fromEntries(team.copies.get('b1')!.members.map((m) => [m.id, `${m.role} ${m.status}`]))).toEqual({ 'uid-1': 'ADMIN ACTIVE', u2: 'MEMBER ACTIVE' });
  });

  it('MUT-2584: an owner whose connection a reset removed keeps the Team’s owner, reported OWNER_CHANGED until they connect again', async () => {
    const team = fakeTeam();
    const snap = { ...snapshot(), census: { ...snapshot().census, orgs: [org('b1', 'BUSINESS', 'u1'), org('b3', 'BUSINESS', 'u2')], memberships: [{ userId: 'u1', organizationId: 'b1', role: 'OWNER' }, { userId: 'u2', organizationId: 'b3', role: 'OWNER' }] } };
    await make(team, snap).run(false);
    const before = structuredClone(team.copies.get('b1'));
    team.calls.length = 0;
    const unlinked = await make(team, { ...snap, uids: new Map() }).run(false);
    expect(unlinked).toMatchObject({ businesses: 2, skipped: 1, inSync: 1, drift: 0 });
    const report = await reconcileAll(team.client, planBackfill(snap.census, new Map(), NOW).plans, { dryRun: true, known: knowledgeOf({ ...snap, uids: new Map() }), records: { teams: { record: async () => undefined }, now: () => NOW } });
    expect(report.skipped).toEqual([{ orgId: 'b1', reason: 'OWNER_CHANGED' }]);
    expect(team.copies.get('b1')).toEqual(before);
    expect(team.calls.filter((c) => !c.startsWith('state'))).toEqual([]);
    expect(await make(team, snap).run(false)).toMatchObject({ skipped: 0, inSync: 2, drift: 0 });
  });
});
