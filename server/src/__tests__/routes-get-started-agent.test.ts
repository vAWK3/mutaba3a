import { describe, expect, it } from 'vitest';
import { connect, harness, person, read } from './helpers/oauth-agent.js';

/**
 * MUT-675: the Claude step is derived from a live OAuth grant, and only for an account with `agent_access`. An agent's
 * own token is not a person: it cannot read or dismiss the card.
 */

const GET = '/v1/me/get-started';
const DISMISS = '/v1/me/get-started/dismiss';
const steps = async (h: ReturnType<typeof harness>, p: Awaited<ReturnType<typeof person>>) => Object.fromEntries(((await read(await h.app.request(GET, { headers: p.cookie }))).steps as { id: string; done: boolean }[]).map((s) => [s.id, s.done]));

describe('the Claude step (MUT-675)', () => {
  it('shows only with agent_access, is done while a live grant exists, and un-completes when it is revoked', async () => {
    const h = harness();
    const without = await person(h, { flag: false });
    expect(await steps(h, without)).not.toHaveProperty('claude');

    const p = await person(h);
    expect((await steps(h, p)).claude).toBe(false);
    await connect(h, p);
    expect((await steps(h, p)).claude).toBe(true);

    const grants = await read(await h.app.request('/v1/oauth/grants', { headers: p.cookie }));
    const grantId = grants.items[0].id as string;
    expect((await h.app.request(`/v1/oauth/grants/${grantId}`, { method: 'DELETE', headers: p.cookie })).status).toBe(204);
    expect((await steps(h, p)).claude).toBe(false);
  });

  it('an agent token cannot read or dismiss the card', async () => {
    const h = harness();
    const p = await person(h);
    const agent = await connect(h, p);
    expect([401, 403]).toContain((await h.app.request(GET, { headers: agent.bearer })).status);
    expect([401, 403]).toContain((await h.app.request(DISMISS, { method: 'POST', headers: agent.bearer })).status);
  });
});
