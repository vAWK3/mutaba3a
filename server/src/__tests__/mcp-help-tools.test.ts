import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { CLAUDE_CB, VERIFIER, authorize, connect, form, harness, json, person, read, register, requestIdFrom, rpc, tool } from './helpers/oauth-agent.js';

/** MUT-1157: how_to, through the real /mcp with an OAuth token. */
const WEBSITE = 'https://mtb3a.example';

async function setup(options: Parameters<typeof harness>[0] = {}) {
  const h = harness({ websiteOrigin: WEBSITE, ...options });
  const p = await person(h);
  const agent = await connect(h, p);
  return { h, bearer: agent.bearer };
}

describe('how_to', () => {
  it('is a read tool', async () => {
    const { h, bearer } = await setup();
    const { result } = await rpc(h, bearer, 'tools/list');
    expect((result.tools as Array<{ name: string; outputSchema?: unknown }>).find((t) => t.name === 'how_to')?.outputSchema).toBeDefined();
  });

  it('answers a how-to question with the steps, the public URL in the asked language, and no app link for a guide without a route', async () => {
    const { h, bearer } = await setup();
    const en = await tool(h, bearer, 'how_to', { question: 'how do I invite my accountant', locale: 'en' });
    expect(en.results[0]).toMatchObject({ title: 'Invite your accountant', locale: 'en', publicUrl: `${WEBSITE}/en/help/accountant-access`, appLink: null });
    expect(en.results[0].steps.length).toBeGreaterThan(0);
    const ar = await tool(h, bearer, 'how_to', { question: 'دعوة المحاسب', locale: 'ar' });
    expect(ar.results[0]).toMatchObject({ locale: 'ar', publicUrl: `${WEBSITE}/help/accountant-access` });
  });

  it('defaults to Arabic and says which language each result is in when it falls back to English', async () => {
    const { h, bearer } = await setup();
    const out = await tool(h, bearer, 'how_to', { question: 'دعوة المحاسب' });
    expect(out.results[0].locale).toBe('ar');
    const he = await tool(h, bearer, 'how_to', { question: 'invite your accountant', locale: 'he' });
    for (const r of he.results) expect(['he', 'en']).toContain(r.locale);
  });

  it('returns an empty result, not an error, for an unknown question', async () => {
    const { h, bearer } = await setup();
    expect(await tool(h, bearer, 'how_to', { question: 'zzzz qqqq xxxx', locale: 'en' })).toEqual({ results: [] });
  });

  it('has no public URL when the website origin is not configured', async () => {
    const h = harness();
    const agent = await connect(h, await person(h));
    const out = await tool(h, agent.bearer, 'how_to', { question: 'how do I invite my accountant', locale: 'en' });
    expect(out.results[0].publicUrl).toBeNull();
  });

  it('is not offered to a grant without the read scope', async () => {
    const h = harness();
    const p = await person(h);
    const clientId = await register(h);
    const requestId = await requestIdFrom(await authorize(h, clientId, { scope: 'write' }));
    const decided = await read(await h.app.request(`/v1/oauth/requests/${requestId}/decision`, json({ decision: 'approve' }, p.cookie)));
    const code = new URL(decided.redirectTo).searchParams.get('code') ?? '';
    const tokens = await read(await h.app.request('/oauth/token', form({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: VERIFIER, redirect_uri: CLAUDE_CB, resource: 'http://localhost/mcp' })));
    const bearer = { authorization: `Bearer ${tokens.access_token}` };
    const names = (((await rpc(h, bearer, 'tools/list')).result?.tools ?? []) as Array<{ name: string }>).map((x) => x.name);
    expect(names).not.toContain('how_to');
  });

  it('needs a connected agent: no token, no answer', async () => {
    const h = harness();
    const res = await h.app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'how_to', arguments: { question: 'x' } } }) });
    expect(res.status).toBe(401);
  });

  it('emits mcp_tool_called answered or empty, never the question', async () => {
    const lines: string[] = [];
    const { h, bearer } = await setup({ logger: pino({ level: 'info' }, { write: (c: string) => void lines.push(c) }) });
    await tool(h, bearer, 'how_to', { question: 'how do I invite my accountant', locale: 'en' });
    await tool(h, bearer, 'how_to', { question: 'zzzz qqqq xxxx', locale: 'en' });
    const events = lines.map((l) => JSON.parse(l)).filter((l) => l.event === 'mcp_tool_called' && l.tool === 'how_to');
    expect(events.map((e) => e.outcome)).toEqual(['answered', 'empty']);
    expect(lines.join('')).not.toContain('qqqq');
  });
});
