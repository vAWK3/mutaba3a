import { describe, expect, it } from 'vitest';
import { createTeamConfirm, CONFIRM_WINDOW_MS, type TeamConfirm } from '../identity/team-confirm.js';
import { TeamClientError, type TeamChange, type TeamMembership } from '../identity/team-client.js';
import { IdentityUnavailable, type IdentityClaims, type IdentityVerifier } from '../identity/token.js';
import { harness, json, person, read, T0, type Harness, type Person } from './helpers/oauth-agent.js';

/** BAR-85 (decision A): confirm on the Barmajiyat page, then the Team write call. A fake Identity and a fake Team service. */

const ORG = '11111111-1111-4111-8111-111111111111';
const RETURN = 'https://app.example.com/identity/return';
const ADMIN_ROW: TeamMembership = { id: 'uid-1', role: 'ADMIN', status: 'ACTIVE', isOwner: true, source: 'TEAM', cacheTtlSeconds: 60, outageGraceSeconds: 600 };

function setup(over: { row?: TeamMembership | null; requireStrong?: boolean; teamStatus?: number; teamBody?: Record<string, unknown> } = {}) {
  const tokens = new Map<string, IdentityClaims>();
  const keysDown = { value: false };
  const verifier: IdentityVerifier = { verify: async (t) => { if (keysDown.value) throw new IdentityUnavailable(); return tokens.get(t) ?? null; } };
  const calls: Array<{ orgId: string; change: TeamChange; token: string }> = [];
  const accepts: Array<{ uid: string; inviteId: string; email: string }> = [];
  const emails = new Map<string, string>();
  const forgotten: string[] = [];
  const team = {
    state: { row: over.row === undefined ? ADMIN_ROW : over.row, status: over.teamStatus ?? 200, body: over.teamBody ?? { ok: true } },
    memberOf: async () => team.state.row,
    personChange: async (orgId: string, change: TeamChange, token: string) => { calls.push({ orgId, change, token }); return { status: team.state.status, body: team.state.body }; },
    acceptInvite: async (uid: string, inviteId: string, email: string) => {
      accepts.push({ uid, inviteId, email });
      if (team.inviteError.value) throw team.inviteError.value;
      return { orgId: ORG, role: 'MEMBER' as const, status: 'ACTIVE' as const };
    },
    inviteError: { value: null as Error | null },
  };
  const uids = new Map<string, string>();
  const confirm = createTeamConfirm({
    verifier, team, uidOf: async (userId) => uids.get(userId) ?? null,
    verifiedEmailOf: async (userId) => emails.get(userId) ?? null, forgetMembership: async (orgId, uid) => { forgotten.push(`${orgId}:${uid}`); }, pageOrigin: 'https://id.brmajiyat.com', returnUrl: RETURN,
    requireStrong: over.requireStrong ?? false, now: () => h.now(),
  });
  const h: Harness = harness({ app: { teamConfirm: confirm, identityVerifier: verifier } });
  const token = (uid: string, extra: Partial<IdentityClaims> = {}) => {
    const t = `token-for-${uid}-${tokens.size}`.padEnd(24, 'x');
    tokens.set(t, { uid, email: null, emailVerified: true, authTime: h.now(), ...extra });
    return t;
  };
  const link = async (p: Person, uid: string) => { uids.set(p.userId, uid); };
  const post = (p: Person, path: string, body: unknown) => h.app.request(path, json(body, p.cookie));
  const start = async (p: Person, change: TeamChange) => read(await post(p, '/v1/team/confirm/start', { orgId: ORG, change }));
  const stateOf = (url: string) => new URL(url).searchParams.get('state') as string;
  return { h, keysDown, confirm, team, accepts, emails, forgotten, calls, token, link, post, start, stateOf };
}
const REMOVE: TeamChange = { kind: 'remove', id: 'uid-9' };

describe('team change confirm (BAR-85)', () => {
  it('is off (404) until the Team confirm is configured', async () => {
    const h = harness();
    const p = await person(h, { flag: false });
    expect((await h.app.request('/v1/team/confirm/start', json({ orgId: ORG, change: REMOVE }, p.cookie))).status).toBe(404);
  });

  it('start returns the Barmajiyat page (mode=confirm) with a state, only for a signed-in team admin', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    expect((await s.post(p, '/v1/team/confirm/start', { orgId: ORG, change: REMOVE })).status).toBe(403); // not linked yet
    await s.link(p, 'uid-1');
    const res = await s.post(p, '/v1/team/confirm/start', { orgId: ORG, change: REMOVE, locale: 'en' });
    expect(res.status).toBe(200);
    const url = new URL((await read(res)).url);
    expect(url.origin).toBe('https://id.brmajiyat.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ app: 'mtb3a', mode: 'confirm', return: RETURN, locale: 'en' });
    expect(url.searchParams.get('state')!.length).toBeGreaterThanOrEqual(16);
    expect((await s.h.app.request('/v1/team/confirm/start', json({ orgId: ORG, change: REMOVE }, {}))).status).toBe(401);
  });

  it('a member (not an admin), a removed row or a MIRROR business may not start a change', async () => {
    for (const row of [{ ...ADMIN_ROW, role: 'MEMBER' as const }, { ...ADMIN_ROW, status: 'REMOVED' as const }, { ...ADMIN_ROW, source: 'MIRROR' as const }, null]) {
      const s = setup({ row });
      const p = await person(s.h, { flag: false });
      await s.link(p, 'uid-1');
      const res = await s.post(p, '/v1/team/confirm/start', { orgId: ORG, change: REMOVE });
      expect(res.status).toBe(403);
      expect((await read(res)).error.details).toMatchObject({ reason: 'NOT_TEAM_ADMIN' });
    }
  });

  it('a good return makes the pending change at once, with the service key and the fresh token, and opens a 10 minute window', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    const idToken = s.token('uid-1', { authMethod: 'passkey' });
    const res = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ state: 'applied', status: 200 });
    expect(body.grantExpiresAt).toBe(new Date(T0.getTime() + CONFIRM_WINDOW_MS).toISOString());
    expect(JSON.stringify(body)).not.toContain(idToken);
    expect(s.calls).toEqual([{ orgId: ORG, change: REMOVE, token: idToken }]);
    // Second change in the window: no second tap.
    const again = await s.post(p, '/v1/team/changes', { orgId: ORG, change: { kind: 'role', id: 'uid-9', role: 'ADMIN' } });
    expect(again.status).toBe(200);
    expect(s.calls).toHaveLength(2);
    expect(s.calls[1]).toMatchObject({ change: { kind: 'role', id: 'uid-9', role: 'ADMIN' }, token: idToken });
  });

  it('with no grant, a change answers 401 CONFIRM_REQUIRED with the page URL for that change, and nothing is sent', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const res = await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE });
    expect(res.status).toBe(401);
    const err = (await read(res)).error;
    expect(err.details).toMatchObject({ reason: 'CONFIRM_REQUIRED', windowSeconds: 600 });
    expect(new URL(err.details.confirmUrl).searchParams.get('mode')).toBe('confirm');
    expect(s.calls).toEqual([]);
  });

  it('the window ends with the token: after 10 minutes the next change asks again', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-1') });
    s.h.setNow(new Date(T0.getTime() + CONFIRM_WINDOW_MS + 1000));
    expect((await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE })).status).toBe(401);
    expect(s.calls).toHaveLength(1);
  });

  it('another Barmajiyat account answers 403 OTHER_ACCOUNT and changes nothing', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    const res = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-OTHER') });
    expect(res.status).toBe(403);
    expect((await read(res)).error.details).toMatchObject({ reason: 'OTHER_ACCOUNT' });
    expect(s.calls).toEqual([]);
    // No window was opened either.
    expect((await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE })).status).toBe(401);
  });

  it('a token that is forged, or a sign-in older than 10 minutes, is refused', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    let started = await s.start(p, REMOVE);
    const forged = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: 'forged-token-'.padEnd(30, 'x') });
    expect((await read(forged)).error.details).toMatchObject({ reason: 'TOKEN_INVALID' });
    started = await s.start(p, REMOVE);
    const old = s.token('uid-1', { authTime: new Date(T0.getTime() - CONFIRM_WINDOW_MS - 1000) });
    const res = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: old });
    expect(res.status).toBe(401);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CONFIRM_REQUIRED' });
    expect(s.calls).toEqual([]);
  });

  it('a state answers once, belongs to its session, and a made-up one is refused', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    const q = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    await s.link(q, 'uid-2');
    const started = await s.start(p, REMOVE);
    const state = s.stateOf(started.url);
    const stolen = await s.post(q, '/v1/team/confirm/complete', { state, idToken: s.token('uid-2') });
    expect((await read(stolen)).error.details).toMatchObject({ reason: 'STATE_INVALID' });
    // The stolen attempt consumed it: the owner's own state is gone too (a state answers once).
    const retry = await s.post(p, '/v1/team/confirm/complete', { state, idToken: s.token('uid-1') });
    expect(retry.status).toBe(401);
    const made = await s.post(p, '/v1/team/confirm/complete', { state: 'x'.repeat(32), idToken: s.token('uid-1') });
    expect((await read(made)).error.details).toMatchObject({ reason: 'STATE_INVALID' });
    expect(s.calls).toEqual([]);
  });

  it('a pending state that waited more than 10 minutes is refused', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    s.h.setNow(new Date(T0.getTime() + 10 * 60_000 + 1000));
    const res = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-1', { authTime: s.h.now() }) });
    expect((await read(res)).error.details).toMatchObject({ reason: 'STATE_INVALID' });
  });

  it('a cancel from the page leaves nothing changed and opens no window', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    const res = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), error: 'cancelled' });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CANCELLED' });
    expect(s.calls).toEqual([]);
    expect((await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE })).status).toBe(401);
  });

  it('strong confirm: a passkey or a second step passes, a bare password sign-in is refused when required', async () => {
    const s = setup({ requireStrong: true });
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    let started = await s.start(p, REMOVE);
    const weak = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-1') });
    expect(weak.status).toBe(403);
    expect((await read(weak)).error.details).toMatchObject({ reason: 'STRONG_REQUIRED' });
    started = await s.start(p, REMOVE);
    expect((await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-1', { secondFactor: 'email' }) })).status).toBe(200);
    // MUT-1753 AC10: an authenticator app used at Barmajiyat (token.ts reads it as `totp`).
    started = await s.start(p, REMOVE);
    const app = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-1', { secondFactor: 'totp' }) });
    expect(await read(app)).toMatchObject({ state: 'applied', status: 200 });
  });

  it('MUT-1753: Google’s keys unreadable is a 503 that spends nothing, so trying again works', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const state = s.stateOf((await s.start(p, REMOVE)).url);
    const idToken = s.token('uid-1');
    s.keysDown.value = true;
    expect((await s.post(p, '/v1/team/confirm/complete', { state, idToken })).status).toBe(503);
    expect(s.calls).toEqual([]);
    s.keysDown.value = false;
    expect((await s.post(p, '/v1/team/confirm/complete', { state, idToken })).status).toBe(200);
  });

  it('the Team service saying CONFIRM_REQUIRED drops the window and asks again; its other refusals pass through by code', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-1') });
    s.team.state.status = 401; s.team.state.body = { error: { code: 'CONFIRM_REQUIRED', windowSeconds: 600 } };
    const res = await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE });
    expect((await read(res)).error.details).toMatchObject({ reason: 'CONFIRM_REQUIRED' });
    s.team.state.status = 200; s.team.state.body = {};
    expect((await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE })).status).toBe(401); // window was dropped
    const started2 = await s.start(p, REMOVE);
    s.team.state.status = 409; s.team.state.body = { error: { code: 'LAST_ADMIN' } };
    const refused = await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started2.url), idToken: s.token('uid-1') });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'LAST_ADMIN' });
  });

  it('a 401 for a person whose sign-ins were ended since drops the window and asks again; a 429 is a 429 and keeps it', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken: s.token('uid-1') });
    s.team.state.status = 429; s.team.state.body = { error: { code: 'RATE_LIMITED' } };
    const busy = await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE });
    expect(busy.status).toBe(429);
    s.team.state.status = 401; s.team.state.body = { error: { code: 'UNAUTHENTICATED' } };
    const ended = await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE });
    expect(ended.status).toBe(401);
    expect((await read(ended)).error.details).toMatchObject({ reason: 'CONFIRM_REQUIRED', confirmUrl: expect.stringContaining('mode=confirm') });
    s.team.state.status = 200; s.team.state.body = {};
    expect((await s.post(p, '/v1/team/changes', { orgId: ORG, change: REMOVE })).status).toBe(401); // the window is gone
  });

  it('never puts the token in a response body or an error', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    const started = await s.start(p, REMOVE);
    const idToken = s.token('uid-OTHER');
    const bodies = [await (await s.post(p, '/v1/team/confirm/complete', { state: s.stateOf(started.url), idToken })).text()];
    expect(bodies.join()).not.toContain(idToken);
  });

  it('refuses a malformed change and a bad organisation id', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    expect((await s.post(p, '/v1/team/changes', { orgId: 'not-a-uuid', change: REMOVE })).status).toBe(422);
    expect((await s.post(p, '/v1/team/changes', { orgId: ORG, change: { kind: 'remove', id: 'x', extra: 1 } })).status).toBe(422);
    expect((await s.post(p, '/v1/team/changes', { orgId: ORG, change: { kind: 'nuke' } })).status).toBe(422);
  });
});

describe('Team client person write', () => {
  it('sends the service key and the bearer token, one request shape per change', async () => {
    const { TeamClient } = await import('../identity/team-client.js');
    const seen: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
    const client = new TeamClient({
      baseUrl: 'https://team.test', app: 'mtb3a', secret: 's'.repeat(20),
      fetch: (async (url: URL, init: RequestInit) => { seen.push({ url: url.pathname, method: String(init.method), headers: init.headers as Record<string, string>, ...(init.body ? { body: String(init.body) } : {}) }); return new Response('{}', { status: 200 }); }) as unknown as typeof fetch,
    });
    const changes: TeamChange[] = [
      { kind: 'add', id: 'u', role: 'MEMBER' }, { kind: 'invite', email: 'a@b.test', role: 'MEMBER' }, { kind: 'role', id: 'u', role: 'ADMIN' }, { kind: 'remove', id: 'u' },
      { kind: 'approve', requestId: 'r' }, { kind: 'deny', requestId: 'r' }, { kind: 'cancel_invite', inviteId: 'i' }, { kind: 'resend_invite', inviteId: 'i' },
    ];
    for (const c of changes) await client.personChange('o', c, 'tok');
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      'POST /v1/orgs/o/members', 'POST /v1/orgs/o/invites', 'PATCH /v1/orgs/o/members/u', 'DELETE /v1/orgs/o/members/u',
      'POST /v1/orgs/o/requests/r/approve', 'POST /v1/orgs/o/requests/r/deny', 'DELETE /v1/orgs/o/invites/i', 'POST /v1/orgs/o/invites/i/resend',
    ]);
    for (const s of seen) expect(s.headers).toMatchObject({ authorization: 'Bearer tok', 'x-service-key': `mtb3a.${'s'.repeat(20)}` });
    expect(seen[0]!.body).toBe(JSON.stringify({ id: 'u', role: 'MEMBER', status: 'ACTIVE' }));
  });
});

// A compile-time guard that the service type is what the app takes.
const _typecheck = (c: TeamConfirm) => c;
void _typecheck;

describe('accepting your own team invitation (BAR-46 G4)', () => {
  const accept = (s: ReturnType<typeof setup>, p: Person, body: unknown = {}) => s.post(p, '/v1/team/invites/inv-1/accept', body);

  it('is off (404) with the rest of the Team routes', async () => {
    const h = harness();
    const p = await person(h, { flag: false });
    expect((await h.app.request('/v1/team/invites/inv-1/accept', json({}, p.cookie))).status).toBe(404);
  });

  it('accepts for the session\'s own linked uid and verified address, whatever the request says, and the new membership counts at once', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    s.emails.set(p.userId, 'rana@studio.ps');
    const res = await accept(s, p, { uid: 'uid-9', email: 'someone@else.ps' });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ orgId: ORG, role: 'MEMBER', status: 'ACTIVE' });
    expect(s.accepts).toEqual([{ uid: 'uid-1', inviteId: 'inv-1', email: 'rana@studio.ps' }]);
    expect(s.forgotten).toEqual([`${ORG}:uid-1`]);
  });

  it('asks nothing of the Team service without a session, a linked account or a verified address', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    expect((await s.h.app.request('/v1/team/invites/inv-1/accept', json({}))).status).toBe(401);
    const unlinked = await accept(s, p);
    expect(unlinked.status).toBe(403);
    expect((await read(unlinked)).error.details).toEqual({ reason: 'NOT_LINKED' });
    await s.link(p, 'uid-1');
    const unverified = await accept(s, p);
    expect(unverified.status).toBe(403);
    expect((await read(unverified)).error.details).toEqual({ reason: 'EMAIL_NOT_VERIFIED' });
    expect(s.accepts).toEqual([]);
  });

  it.each([
    [404, 'INVITE_NOT_FOUND', 404],
    [403, 'INVITE_EMAIL_MISMATCH', 403],
    [403, 'EMAIL_NOT_VERIFIED', 403],
    [410, 'INVITE_EXPIRED', 409],
    [409, 'INVITE_NOT_PENDING', 409],
    [409, 'NOT_AUTHORITATIVE', 409],
    [429, 'RATE_LIMITED', 429],
    [401, 'BAD_SERVICE_KEY', 503],
    [404, 'UNKNOWN', 503],
    [500, 'INTERNAL', 503],
  ])('the Team service\'s %i %s answers %i', async (status, code, expected) => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    s.emails.set(p.userId, 'rana@studio.ps');
    s.team.inviteError.value = new TeamClientError(status, code);
    const res = await accept(s, p);
    expect(res.status).toBe(expected);
    if (expected !== 503) expect((await read(res)).error.details).toEqual({ reason: code });
    expect(s.forgotten).toEqual([]);
  });

  it('no answer at all is a 503', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    await s.link(p, 'uid-1');
    s.emails.set(p.userId, 'rana@studio.ps');
    s.team.inviteError.value = new TypeError('fetch failed');
    expect((await accept(s, p)).status).toBe(503);
  });
});
