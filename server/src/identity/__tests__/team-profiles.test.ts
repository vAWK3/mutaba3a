import { describe, expect, it, vi } from 'vitest';
import type { TeamMembership, TeamOrgRow } from '../team-client.js';
import { createLocalMembershipStore, createTeamMembershipChecker } from '../team-membership.js';
import { applyTeamDecision, createTeamProfilesView } from '../team-profiles.js';
import { teamRoleOf } from '../team-roles.js';

const membership = (status: TeamMembership['status'], source: TeamMembership['source'] = 'TEAM'): TeamMembership => ({ id: 'uid-1', role: 'MEMBER', status, isOwner: false, source, cacheTtlSeconds: 60, outageGraceSeconds: 600 });
const org = (orgId: string, over: Partial<TeamOrgRow> = {}): TeamOrgRow => ({ orgId, name: `Biz ${orgId}`, role: 'MEMBER', status: 'ACTIVE', source: 'TEAM', isOwner: false, ...over });

function setup(opts: { linked?: boolean; rows?: Record<string, TeamMembership | null | Error>; orgs?: TeamOrgRow[] | Error }) {
  let t = 1_000_000;
  const now = () => t;
  const memberOf = vi.fn(async (orgId: string) => {
    const r = opts.rows?.[orgId];
    if (r instanceof Error) throw r;
    return r ?? null;
  });
  const orgsOf = vi.fn(async () => {
    if (opts.orgs instanceof Error) throw opts.orgs;
    return opts.orgs ?? [];
  });
  const checker = createTeamMembershipChecker({ client: { memberOf }, store: createLocalMembershipStore(now), pepper: 'p', now });
  const identities = { findByUser: vi.fn(async () => (opts.linked === false ? null : { id: 'l1', uid: 'uid-1', userId: 'user-1', proof: 'EMAIL_CODE' as never, linkedAt: new Date(0), email: null })) };
  const view = createTeamProfilesView({ identities, client: { orgsOf }, checker, now });
  return { view, memberOf, orgsOf, identities, advance: (s: number) => { t += s * 1000; } };
}

describe('Team profile list (BAR-69)', () => {
  it('keeps LEGACY (no team) and MIRROR businesses whatever the Team says', async () => {
    const s = setup({ rows: { legacy: null, mirror: membership('REMOVED', 'MIRROR') } });
    const d = await s.view.decide('user-1', ['legacy', 'mirror']);
    expect([...d!.hide]).toEqual([]);
  });

  it('hides a TEAM business the person was removed from', async () => {
    const s = setup({ rows: { team: membership('REMOVED'), kept: membership('ACTIVE') }, orgs: [org('kept')] });
    const d = await s.view.decide('user-1', ['team', 'kept']);
    expect([...d!.hide]).toEqual(['team']);
    expect(d!.noAccess).toEqual([]);
  });

  it('lists a TEAM business without an MTB3A role as no access, never a MIRROR or INVITED one', async () => {
    const s = setup({ orgs: [org('team-no-role', { name: 'Zeituna' }), org('mirror-no-role', { source: 'MIRROR' }), org('invited', { status: 'INVITED' })] });
    const d = await s.view.decide('user-1', []);
    expect(d!.noAccess).toEqual([{ id: 'team-no-role', name: 'Zeituna' }]);
  });

  it('a business both local and in the org list is not repeated as no access (dedupe by id)', async () => {
    const s = setup({ rows: { both: membership('ACTIVE') }, orgs: [org('both')] });
    expect((await s.view.decide('user-1', ['both']))!.noAccess).toEqual([]);
  });

  it('drops a TEAM business once the outage grace is over, keeps it within the grace', async () => {
    const rows: Record<string, TeamMembership | Error> = { team: membership('ACTIVE') };
    const s = setup({ rows });
    await s.view.decide('user-1', ['team']);
    rows.team = new Error('down');
    s.advance(300);
    expect([...(await s.view.decide('user-1', ['team']))!.hide]).toEqual([]);
    s.advance(301);
    expect([...(await s.view.decide('user-1', ['team']))!.hide]).toEqual(['team']);
  });

  it('Team down with nothing cached: local list unchanged, no greyed rows', async () => {
    const s = setup({ rows: { a: new Error('down') }, orgs: new Error('down') });
    expect(await s.view.decide('user-1', ['a'])).toEqual({ hide: new Set(), noAccess: [] });
  });

  it('asks for a person’s businesses once at a time, and after no answer not again for a moment (BAR-131)', async () => {
    const s = setup({ orgs: new Error('down') });
    await Promise.all([s.view.decide('user-1', []), s.view.decide('user-1', [])]);
    await s.view.decide('user-1', []);
    expect(s.orgsOf).toHaveBeenCalledTimes(1);
    s.advance(16);
    await s.view.decide('user-1', []);
    expect(s.orgsOf).toHaveBeenCalledTimes(2);
  });

  it('does nothing for a person not linked to Identity, and never asks the Team', async () => {
    const s = setup({ linked: false });
    expect(await s.view.decide('user-1', ['a'])).toBeNull();
    expect(s.memberOf).not.toHaveBeenCalled();
    expect(s.orgsOf).not.toHaveBeenCalled();
  });

  it('asks only about the business ids it is given (the caller never passes Personal)', async () => {
    const s = setup({});
    await s.view.decide('user-1', ['biz']);
    expect(s.memberOf.mock.calls.map((c) => c[0])).toEqual(['biz']);
  });

  it('applies a decision: order kept, hidden default cleared, teamNoAccess only when any', () => {
    const me = { user: { defaultProfileId: 'b' }, profiles: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
    expect(applyTeamDecision(me, { hide: new Set(['b']), noAccess: [] })).toEqual({ user: { defaultProfileId: null }, profiles: [{ id: 'a' }, { id: 'c' }] });
    expect(applyTeamDecision(me, { hide: new Set(), noAccess: [{ id: 'z', name: null }] }).teamNoAccess).toEqual([{ id: 'z', name: null }]);
    expect(applyTeamDecision(me, null)).toBe(me);
  });

  it('owner and co-owner are ADMIN, every other role MEMBER (one shared teamRoleOf)', () => {
    expect(teamRoleOf('OWNER')).toBe('ADMIN');
    expect(teamRoleOf('BOOKKEEPER')).toBe('MEMBER');
    expect(teamRoleOf('SUBMITTER')).toBe('MEMBER');
  });
});
