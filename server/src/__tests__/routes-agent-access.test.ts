import { describe, expect, it } from 'vitest';
import { ADMIN, SAME_ORIGIN, authorize, connect, harness, initialize, json, person, read, register, requestIdFrom, type Harness, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-1158: connecting your own AI is on for everyone (AGENT_ACCESS_FOR_ALL) with the person's own switch,
 * PUT /v1/me/agent-access. Off disconnects every agent in one step and refuses new consents; on needs a fresh connect.
 */
const forAll = () => harness({ app: { agentAccessForAll: true } });
const put = (h: Harness, p: Person, on: boolean) => h.app.request('/v1/me/agent-access', json({ on }, p.cookie, 'PUT'));
const me = async (h: Harness, p: Person) => read(await h.app.request('/v1/me', { headers: p.cookie }));
const audit = async (h: Harness, organizationId: string) =>
  (await read(await h.app.request(`/admin/v1/organizations/${organizationId}/audit`, { headers: ADMIN }))).events.filter((e: { action: string }) => e.action.startsWith('user.agent_'));

describe('on for everyone', () => {
  it('a new person with no operator grant connects, and /v1/me says so', async () => {
    const h = forAll();
    const p = await person(h, { flag: false });
    const body = await me(h, p);
    expect(body.agentAccess).toEqual({ on: true });
    expect(body.user.features).toContain('agent_access');
    const { bearer } = await connect(h, p);
    expect((await initialize(h, bearer)).status).toBe(200);
    expect((await read(await h.app.request('/v1/oauth/grants', { headers: p.cookie }))).items).toHaveLength(1);
  });

  it('the sign-in response carries the same flags as /v1/me, agent access included', async () => {
    const h = forAll();
    const p = await person(h, { flag: false });
    const email = (await me(h, p)).user.email as string;
    const signedIn = await read(await h.app.request('/v1/sessions', json({ email, password: p.password }, SAME_ORIGIN)));
    expect(signedIn.agentAccess).toEqual({ on: true });
    expect(signedIn.user.features).toContain('agent_access');
    expect(signedIn.user.features).toEqual((await me(h, p)).user.features);
  });

  it('without the server switch it stays the operator’s grant: off for a person without one, on with one', async () => {
    const h = harness();
    const plain = await person(h, { flag: false });
    expect((await me(h, plain)).agentAccess).toEqual({ on: false });
    expect((await me(h, plain)).user.features).not.toContain('agent_access');
    const granted = await person(h);
    expect((await me(h, granted)).agentAccess).toEqual({ on: true });
  });

  it('people who held the grant stay connected when the server switch goes on', async () => {
    const h = forAll();
    const p = await person(h);
    const { bearer } = await connect(h, p);
    expect((await initialize(h, bearer)).status).toBe(200);
    expect((await me(h, p)).agentAccess).toEqual({ on: true });
  });
});

describe('the switch', () => {
  it('off disconnects the live agent on its next call, refuses a new consent with the clear refusal, and is audited', async () => {
    const h = forAll();
    const p = await person(h, { flag: false });
    const { bearer } = await connect(h, p);
    const off = await put(h, p, false);
    expect(off.status).toBe(200);
    expect(await read(off)).toEqual({ on: false, agentGrantsRevoked: 1 });
    expect((await me(h, p)).agentAccess).toEqual({ on: false });
    expect((await me(h, p)).user.features).not.toContain('agent_access');
    const refused = await initialize(h, bearer);
    expect([401, 403]).toContain(refused.status);
    const requestId = await requestIdFrom(await authorize(h, await register(h)));
    expect((await read(await h.app.request(`/v1/oauth/requests/${requestId}`, { headers: p.cookie }))).agentAccess).toBe(false);
    const allow = await h.app.request(`/v1/oauth/requests/${requestId}/decision`, json({ decision: 'approve' }, p.cookie));
    expect(allow.status).toBe(403);
    expect((await read(allow)).error.code).toBe('FEATURE_NOT_ENABLED');
    const actions = (await audit(h, p.personalId)).map((e: { action: string; metadata?: { reason?: string } }) => `${e.action}:${e.metadata?.reason ?? ''}`);
    expect(actions).toContain('user.agent_disconnected:switch_off');
  });

  it('off is idempotent: a second off disconnects nothing more', async () => {
    const h = forAll();
    const p = await person(h, { flag: false });
    await connect(h, p);
    expect((await read(await put(h, p, false))).agentGrantsRevoked).toBe(1);
    expect(await read(await put(h, p, false))).toEqual({ on: false, agentGrantsRevoked: 0 });
  });

  it('on again allows a fresh connect, and the old connection stays gone', async () => {
    const h = forAll();
    const p = await person(h, { flag: false });
    const { bearer: old } = await connect(h, p);
    await put(h, p, false);
    expect(await read(await put(h, p, true))).toEqual({ on: true, agentGrantsRevoked: 0 });
    expect((await me(h, p)).agentAccess).toEqual({ on: true });
    expect((await initialize(h, old)).status).not.toBe(200);
    const { bearer } = await connect(h, p);
    expect((await initialize(h, bearer)).status).toBe(200);
  });

  it('is the person’s own: one person’s off leaves another’s connection working', async () => {
    const h = forAll();
    const a = await person(h, { flag: false });
    const b = await person(h, { flag: false });
    const { bearer: bearerB } = await connect(h, b);
    await connect(h, a);
    await put(h, a, false);
    expect((await me(h, b)).agentAccess).toEqual({ on: true });
    expect((await initialize(h, bearerB)).status).toBe(200);
  });

  it('turns an operator-granted person off too, and the grant does not bring it back', async () => {
    const h = harness();
    const p = await person(h);
    const { bearer } = await connect(h, p);
    await put(h, p, false);
    expect((await initialize(h, bearer)).status).not.toBe(200);
    expect((await me(h, p)).agentAccess).toEqual({ on: false });
  });

  it('needs a session', async () => {
    const h = forAll();
    const res = await h.app.request('/v1/me/agent-access', json({ on: false }, {}, 'PUT'));
    expect(res.status).toBe(401);
  });

  it('rejects a body that is not a boolean', async () => {
    const h = forAll();
    const p = await person(h, { flag: false });
    expect((await h.app.request('/v1/me/agent-access', json({ on: 'no' }, p.cookie, 'PUT'))).status).toBe(422);
  });
});
