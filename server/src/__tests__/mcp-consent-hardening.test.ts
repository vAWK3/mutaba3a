import { describe, expect, it, vi } from 'vitest';
import { MCP_TOOL_CALLED } from '../mcp/audit.js';
import { CLAUDE_CB, MCP_HEADERS, ORIGIN, RESOURCE, VERIFIER, connect, form, harness, json, person, read, register, requestIdFrom, rpc, type Harness, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-2237 (server parts): the person narrows a grant to read-only at consent; an unverified, non-loopback app needs an
 * explicit acknowledgement before approval; /mcp refuses a foreign Origin before any lookup; bad-token floods are
 * limited per address before the database is read.
 */
const UNVERIFIED_CB = 'https://tools.example.org/callback';
const LOOPBACK_CB = 'http://127.0.0.1:8123/callback';
const expenseArgs = (profileId: string) => ({ destination: { kind: 'profile', profileId }, amount: '45.90', currency: 'ILS', occurredOn: '2026-10-20', idempotencyKey: 'mut2237-key-abcdef' });

async function request(h: Harness, redirect = CLAUDE_CB, scope?: string) {
  const clientId = await register(h, redirect);
  const res = await h.app.request(`/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: (await import('../oauth/protocol.js')).s256Challenge(VERIFIER), code_challenge_method: 'S256', state: 's', resource: RESOURCE, ...(scope ? { scope } : {}) }).toString()}`);
  return { clientId, requestId: await requestIdFrom(res) };
}
const decide = (h: Harness, p: Person, requestId: string, body: Record<string, unknown>) => h.app.request(`/v1/oauth/requests/${requestId}/decision`, json({ decision: 'approve', ...body }, p.cookie));
async function bearerFrom(h: Harness, clientId: string, redirect: string, res: Response) {
  expect(res.status).toBe(200);
  const code = new URL((await read(res)).redirectTo).searchParams.get('code') ?? '';
  const tokens = await read(await h.app.request('/oauth/token', form({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: VERIFIER, redirect_uri: redirect, resource: RESOURCE })));
  return { bearer: { authorization: `Bearer ${tokens.access_token}` }, scope: tokens.scope as string };
}
const toolNames = async (h: Harness, bearer: Record<string, string>) => ((await rpc(h, bearer, 'tools/list')).result.tools as Array<{ name: string }>).map((t) => t.name);

describe('consent: read-only choice', () => {
  it('a decision that names only read gives a read-only grant: no write tools, a write call refused and audited rejected', async () => {
    const h = harness();
    const p = await person(h);
    const { clientId, requestId } = await request(h);
    const { bearer, scope } = await bearerFrom(h, clientId, CLAUDE_CB, await decide(h, p, requestId, { scopes: ['read'] }));
    expect(scope).toBe('read');
    const names = await toolNames(h, bearer);
    expect(names).toContain('list_profiles');
    for (const name of ['add_expense', 'file_inbox_entry', 'start_receipt_upload', 'complete_receipt_upload']) expect(names).not.toContain(name);
    const called = await rpc(h, bearer, 'tools/call', { name: 'add_expense', arguments: expenseArgs(p.personalId) });
    expect(called.error ?? called.result?.isError).toBeTruthy();
    const rows = (await h.store.audit.list(p.personalId, { action: MCP_TOOL_CALLED }, { limit: 20, cursor: null })).items;
    expect(rows.at(-1)?.metadata).toMatchObject({ tool: 'add_expense', outcome: 'rejected' });
    const grants = await read(await h.app.request('/v1/oauth/grants', { headers: p.cookie }));
    expect(grants.items[0].scopes).toEqual(['read']);
  });

  it('records the narrowed scopes in the connect audit row', async () => {
    const h = harness();
    const p = await person(h);
    const { requestId } = await request(h);
    expect((await decide(h, p, requestId, { scopes: ['read'] })).status).toBe(200);
    const rows = (await h.store.audit.list(p.personalId, { action: 'user.agent_connected' }, { limit: 5, cursor: null })).items;
    expect(rows[0]?.metadata).toMatchObject({ scopes: ['read'] });
  });

  it('without scopes the grant keeps what the app asked for (read and write)', async () => {
    const h = harness();
    const p = await person(h);
    const { clientId, requestId } = await request(h);
    const { scope } = await bearerFrom(h, clientId, CLAUDE_CB, await decide(h, p, requestId, {}));
    expect(scope).toBe('read write');
  });

  it('refuses a decision that widens the request, names an unknown scope, or leaves out read', async () => {
    const h = harness();
    const p = await person(h);
    const readOnlyAsked = await request(h, CLAUDE_CB, 'read');
    expect((await decide(h, p, readOnlyAsked.requestId, { scopes: ['read', 'write'] })).status).toBe(422);
    const both = await request(h);
    expect((await decide(h, p, both.requestId, { scopes: ['admin'] })).status).toBe(422);
    expect((await decide(h, p, both.requestId, { scopes: ['write'] })).status).toBe(422);
    expect((await decide(h, p, both.requestId, { scopes: [] })).status).toBe(422);
    // None of the refusals consumed the request.
    expect((await decide(h, p, both.requestId, { scopes: ['read'] })).status).toBe(200);
  });

  it('a deny ignores scopes', async () => {
    const h = harness();
    const p = await person(h);
    const { requestId } = await request(h);
    expect((await h.app.request(`/v1/oauth/requests/${requestId}/decision`, json({ decision: 'deny', scopes: ['read'] }, p.cookie))).status).toBe(200);
  });
});

describe('consent: unverified apps need an acknowledgement', () => {
  it('refuses approval of an unverified, non-loopback app without it, and the request stays open', async () => {
    const h = harness();
    const p = await person(h);
    const { clientId, requestId } = await request(h, UNVERIFIED_CB);
    const refused = await decide(h, p, requestId, {});
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'UNVERIFIED_APP_CONFIRMATION_REQUIRED' });
    expect((await decide(h, p, requestId, { acknowledgeUnverified: false })).status).toBe(422);
    await bearerFrom(h, clientId, UNVERIFIED_CB, await decide(h, p, requestId, { acknowledgeUnverified: true }));
  });

  it('does not ask for it for a verified app, a loopback app, or a deny', async () => {
    const h = harness();
    const p = await person(h);
    expect((await decide(h, p, (await request(h, CLAUDE_CB)).requestId, {})).status).toBe(200);
    expect((await decide(h, p, (await request(h, LOOPBACK_CB)).requestId, {})).status).toBe(200);
    const unverified = await request(h, UNVERIFIED_CB);
    expect((await h.app.request(`/v1/oauth/requests/${unverified.requestId}/decision`, json({ decision: 'deny' }, p.cookie))).status).toBe(200);
  });

  it('the acknowledgement is recorded in the connect audit row', async () => {
    const h = harness();
    const p = await person(h);
    const { requestId } = await request(h, UNVERIFIED_CB);
    expect((await decide(h, p, requestId, { acknowledgeUnverified: true })).status).toBe(200);
    const rows = (await h.store.audit.list(p.personalId, { action: 'user.agent_connected' }, { limit: 5, cursor: null })).items;
    expect(rows[0]?.metadata).toMatchObject({ trust: 'UNVERIFIED', acknowledgedUnverified: 'true' });
  });
});

describe('/mcp checks Origin', () => {
  const post = (h: Harness, headers: Record<string, string>) => h.app.request('/mcp', { method: 'POST', headers: { ...MCP_HEADERS, ...headers, 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });

  it('refuses a foreign Origin with 403 before any token lookup, on every method', async () => {
    const h = harness();
    const p = await person(h);
    const agent = await connect(h, p);
    const lookup = vi.spyOn(h.store.oauth, 'findToken');
    for (const origin of ['https://evil.example', 'null', 'http://localhost.evil.example']) {
      const res = await post(h, { ...agent.bearer, origin });
      expect(res.status).toBe(403);
      expect((await read(res)).error.code).toBe('CROSS_SITE_REQUEST');
    }
    expect((await h.app.request('/mcp', { method: 'GET', headers: { origin: 'https://evil.example', ...agent.bearer } })).status).toBe(403);
    expect((await h.app.request('/mcp', { method: 'DELETE', headers: { origin: 'https://evil.example', ...agent.bearer } })).status).toBe(403);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('lets a call with no Origin (an agent) and one from the portal origin through', async () => {
    const h = harness();
    const p = await person(h);
    const agent = await connect(h, p);
    expect((await post(h, agent.bearer)).status).toBe(200);
    expect((await post(h, { ...agent.bearer, origin: ORIGIN })).status).toBe(200);
  });

  it('lets an Origin through only when it is on MCP_ALLOWED_ORIGINS', async () => {
    const h = harness({ app: { mcpAllowedOrigins: ['https://inspector.example'] } });
    const p = await person(h);
    const agent = await connect(h, p);
    expect((await post(h, { ...agent.bearer, origin: 'https://inspector.example' })).status).toBe(200);
    expect((await post(h, { ...agent.bearer, origin: 'https://inspector.example.evil.net' })).status).toBe(403);
  });
});

describe('/mcp limits bad-token floods before the database', () => {
  const callWith = (h: Harness, token: string, ip?: string) =>
    h.app.request('/mcp', { method: 'POST', headers: { ...MCP_HEADERS, authorization: `Bearer ${token}`, ...(ip ? { 'x-forwarded-for': ip } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });

  it('answers 429 once an address has used its bad-token budget, without reading the token table', async () => {
    const h = harness({ app: { mcpBadTokenLimit: 3 } });
    const lookup = vi.spyOn(h.store.oauth, 'findToken');
    for (let i = 0; i < 3; i++) expect((await callWith(h, `mat_wrong${i}`, '203.0.113.7')).status).toBe(401);
    expect(lookup).toHaveBeenCalledTimes(3);
    const blocked = await callWith(h, 'mat_wrong9', '203.0.113.7');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect(lookup).toHaveBeenCalledTimes(3);
  });

  it('blocks that address for a good token too while it is limited, but not another address', async () => {
    const h = harness({ app: { mcpBadTokenLimit: 2 } });
    const p = await person(h);
    const agent = await connect(h, p);
    const good = agent.bearer.authorization.slice('Bearer '.length);
    for (let i = 0; i < 2; i++) await callWith(h, `mat_wrong${i}`, '203.0.113.7');
    expect((await callWith(h, good, '203.0.113.7')).status).toBe(429);
    expect((await callWith(h, good, '203.0.113.8')).status).toBe(200);
  });

  it('good calls never use the bad-token budget', async () => {
    const h = harness({ app: { mcpBadTokenLimit: 2 } });
    const p = await person(h);
    const agent = await connect(h, p);
    const good = agent.bearer.authorization.slice('Bearer '.length);
    for (let i = 0; i < 6; i++) expect((await callWith(h, good, '203.0.113.7')).status).toBe(200);
  });
});
