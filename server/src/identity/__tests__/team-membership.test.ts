import { describe, expect, it, vi } from 'vitest';
import type { TeamMembership } from '../team-client.js';
import {
  createLayeredMembershipStore,
  createLocalMembershipStore,
  createTeamMembershipChecker,
  createUpstashMembershipStore,
  membershipCacheKey,
  type MembershipCacheStore,
} from '../team-membership.js';

const row = (status: TeamMembership['status']): TeamMembership => ({ id: 'u1', role: 'MEMBER', status, isOwner: false, source: 'TEAM', cacheTtlSeconds: 60, outageGraceSeconds: 600 });

function setup(answers: Array<TeamMembership | null | Error>) {
  let t = 1_000_000;
  const now = () => t;
  const memberOf = vi.fn(async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next ?? null;
  });
  const checker = createTeamMembershipChecker({ client: { memberOf }, store: createLocalMembershipStore(now), pepper: 'p', now });
  return { checker, memberOf, advance: (seconds: number) => { t += seconds * 1000; } };
}

describe('team membership cache (BAR-66)', () => {
  it('serves a fresh answer for 60 s without asking again', async () => {
    const s = setup([row('ACTIVE')]);
    expect(await s.checker.check('org', 'u1')).toEqual({ verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'MEMBER' });
    s.advance(59);
    expect(await s.checker.check('org', 'u1')).toEqual({ verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'MEMBER' });
    expect(s.memberOf).toHaveBeenCalledTimes(1);
  });

  it('asks again once the answer is 60 s old', async () => {
    const s = setup([row('ACTIVE'), row('REMOVED')]);
    await s.checker.check('org', 'u1');
    s.advance(60);
    expect(await s.checker.check('org', 'u1')).toEqual({ verdict: 'REMOVED', stale: false, source: 'TEAM', role: 'MEMBER' });
    expect(s.memberOf).toHaveBeenCalledTimes(2);
  });

  it('serves the last ACTIVE answer through a Team error within 600 s of its fetch', async () => {
    const s = setup([row('ACTIVE'), new Error('503')]);
    await s.checker.check('org', 'u1');
    s.advance(599);
    expect(await s.checker.check('org', 'u1')).toEqual({ verdict: 'ACTIVE', stale: true, source: 'TEAM', role: 'MEMBER' });
  });

  it('refuses once the grace is over', async () => {
    const s = setup([row('ACTIVE'), new Error('503'), new Error('503')]);
    await s.checker.check('org', 'u1');
    s.advance(300);
    expect((await s.checker.check('org', 'u1')).verdict).toBe('ACTIVE');
    s.advance(300);
    expect(await s.checker.check('org', 'u1')).toEqual({ verdict: 'UNAVAILABLE', stale: false, source: 'TEAM' });
  });

  it('never serves REMOVED (or INVITED, or no row) from grace', async () => {
    for (const first of [row('REMOVED'), row('INVITED'), null]) {
      const s = setup([first, new Error('503')]);
      await s.checker.check('org', 'u1');
      s.advance(61);
      expect(await s.checker.check('org', 'u1')).toMatchObject({ verdict: 'UNAVAILABLE', stale: false });
    }
  });

  it('no row any more (Team 404) ends access at once and drops the cached ACTIVE, outage or not', async () => {
    const s = setup([row('ACTIVE'), null, new Error('503')]);
    await s.checker.check('org', 'u1');
    s.advance(60);
    expect((await s.checker.check('org', 'u1')).verdict).toBe('UNKNOWN');
    s.advance(60);
    expect((await s.checker.check('org', 'u1')).verdict).toBe('UNAVAILABLE');
  });

  it('ages an answer from when it was asked, so a slow Team service never stretches the minute', async () => {
    let t = 0;
    const memberOf = vi.fn(async () => { t += 9_000; return row('ACTIVE'); });
    const checker = createTeamMembershipChecker({ client: { memberOf }, store: createLocalMembershipStore(() => t), pepper: 'p', now: () => t });
    await checker.check('org', 'u1');
    t = 60_000;
    await checker.check('org', 'u1');
    expect(memberOf).toHaveBeenCalledTimes(2);
  });

  it('refuses at once when the Team service errs with nothing cached', async () => {
    expect((await setup([new Error('down')]).checker.check('org', 'u1')).verdict).toBe('UNAVAILABLE');
  });

  it('answers UNKNOWN when the business or the row is missing', async () => {
    expect((await setup([null]).checker.check('org', 'u1')).verdict).toBe('UNKNOWN');
  });

  it('never calls the Team service for MIRROR or LEGACY businesses', async () => {
    const s = setup([row('ACTIVE')]);
    expect(await s.checker.forAccess('MIRROR', 'org', 'u1')).toBeNull();
    expect(await s.checker.forAccess('LEGACY', 'org', 'u1')).toBeNull();
    expect(s.memberOf).not.toHaveBeenCalled();
    expect(await s.checker.forAccess('TEAM', 'org', 'u1')).toEqual({ verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'MEMBER' });
    expect(s.memberOf).toHaveBeenCalledTimes(1);
  });

  it('keys by an HMAC of org and uid, so the shared cache holds no id', () => {
    const key = membershipCacheKey('pepper', 'org-1', 'uid-1');
    expect(key).toMatch(/^mtb3a:team:m:[0-9a-f]{32}$/);
    expect(key).not.toContain('uid-1');
    expect(key).not.toBe(membershipCacheKey('pepper', 'org-1', 'uid-2'));
  });
});

describe('asking now, for a write (MUT-2891)', () => {
  it('asks again inside the fresh minute, and gives no grace when the service is silent', async () => {
    const s = setup([row('ACTIVE'), row('REMOVED'), new Error('503')]);
    await s.checker.check('org', 'u1');
    expect(await s.checker.fresh('org', 'u1')).toMatchObject({ verdict: 'REMOVED', stale: false });
    expect(await s.checker.check('org', 'u1')).toMatchObject({ verdict: 'REMOVED' });
    expect(await s.checker.fresh('org', 'u1')).toEqual({ verdict: 'UNAVAILABLE', stale: false, source: null });
    expect(s.memberOf).toHaveBeenCalledTimes(3);
  });
});

describe('membership stores', () => {
  it('Upstash: writes with a TTL and reads back', async () => {
    const data = new Map<string, unknown>();
    const set = vi.fn(async (k: string, v: unknown) => { data.set(k, v); return 'OK'; });
    const redis = { get: async (k: string) => data.get(k) ?? null, set } as unknown as Parameters<typeof createUpstashMembershipStore>[0];
    const store = createUpstashMembershipStore(redis);
    await store.set('k', { answer: 'ACTIVE', fetchedAt: 5 }, 600);
    expect(set).toHaveBeenCalledWith('k', { answer: 'ACTIVE', fetchedAt: 5 }, { ex: 600 });
    expect(await store.get('k')).toEqual({ answer: 'ACTIVE', fetchedAt: 5 });
  });

  it('layered: falls back to this process when Upstash errs, and writes both', async () => {
    const broken: MembershipCacheStore = { get: async () => { throw new Error('down'); }, set: async () => { throw new Error('down'); } };
    const onSharedError = vi.fn();
    const store = createLayeredMembershipStore({ shared: broken, local: createLocalMembershipStore(), onSharedError });
    await store.set('k', { answer: 'ACTIVE', fetchedAt: 1 }, 600);
    expect(await store.get('k')).toEqual({ answer: 'ACTIVE', fetchedAt: 1 });
    expect(onSharedError).toHaveBeenCalledTimes(2);
  });

  it('layered: a shared hit wins over this process', async () => {
    const shared = createLocalMembershipStore();
    await shared.set('k', { answer: 'REMOVED', fetchedAt: 2 }, 600);
    const local = createLocalMembershipStore();
    await local.set('k', { answer: 'ACTIVE', fetchedAt: 1 }, 600);
    expect(await createLayeredMembershipStore({ shared, local }).get('k')).toEqual({ answer: 'REMOVED', fetchedAt: 2 });
  });

  it('local: an entry leaves after its TTL', async () => {
    let t = 0;
    const store = createLocalMembershipStore(() => t);
    await store.set('k', { answer: 'ACTIVE', fetchedAt: 0 }, 600);
    t = 600_000;
    expect(await store.get('k')).toBeNull();
  });
});
