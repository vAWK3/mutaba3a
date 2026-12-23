import { describe, expect, it } from 'vitest';
import { MCP_TOOL_CALLED } from '../mcp/audit.js';
import { SESSION_ONLY_ACTIONS } from '../routes/audit.js';
import { CLAUDE_CB, RESOURCE, VERIFIER, authorize, connect, form, harness, json, person, read, register, requestIdFrom, rpc, tool, toolError, type Harness, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-2235: every /mcp tool call writes one audit row (user, grant, OAuth client, tool, profile, outcome, request id),
 * refused calls included, and no row carries a record's content.
 */
const WRITE_ARGS = (profileId: string) => ({ destination: { kind: 'profile', profileId }, idempotencyKey: 'mut2235-audit-key-1', amount: '45.90', currency: 'ILS', occurredOn: '2026-10-20', vendor: 'Audit Vendor' });

async function setup() {
  const h = harness();
  const p = await person(h);
  const agent = await connect(h, p);
  return { h, p, bearer: agent.bearer, clientId: agent.clientId };
}

async function callRows(h: Harness, p: Person) {
  const page = await h.store.audit.list(p.personalId, { action: MCP_TOOL_CALLED }, { limit: 50, cursor: null });
  return page.items;
}

describe('MCP tool calls are audited (MUT-2235)', () => {
  it('writes a row for a read call with the person, grant, client, tool, profile and outcome', async () => {
    const { h, p, bearer, clientId } = await setup();
    await tool(h, bearer, 'list_categories', { profileId: p.personalId });
    const [row] = await callRows(h, p);
    expect(row).toMatchObject({
      action: MCP_TOOL_CALLED,
      actorType: 'USER',
      actorId: p.userId,
      entityType: 'oauth_grant',
      entityId: expect.any(String),
      requestId: expect.any(String),
      metadata: { tool: 'list_categories', outcome: 'ok', oauthClientId: clientId, profileId: p.personalId },
    });
  });

  it('writes a row for a call that names no profile, on the person’s first profile', async () => {
    const { h, p, bearer } = await setup();
    await tool(h, bearer, 'list_profiles');
    const rows = await callRows(h, p);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.metadata).toEqual({ tool: 'list_profiles', outcome: 'ok', oauthClientId: expect.any(String) });
  });

  it('writes a row for a write call beside its expense row, with no amount, vendor or title', async () => {
    const { h, p, bearer } = await setup();
    await tool(h, bearer, 'add_expense', WRITE_ARGS(p.personalId));
    const rows = await callRows(h, p);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.metadata).toMatchObject({ tool: 'add_expense', outcome: 'ok', profileId: p.personalId });
    expect(JSON.stringify(rows[0])).not.toMatch(/45\.90|Audit Vendor/);
  });

  it('writes a rejected row when the profile is not the agent’s, without the foreign id', async () => {
    const { h, p, bearer } = await setup();
    const stranger = await person(h);
    expect(await toolError(h, bearer, 'list_categories', { profileId: stranger.personalId })).toContain('Profile not found');
    const [row] = await callRows(h, p);
    expect(row?.metadata).toEqual({ tool: 'list_categories', outcome: 'rejected', oauthClientId: expect.any(String) });
    expect(JSON.stringify(row)).not.toContain(stranger.personalId);
    expect(await callRows(h, stranger)).toEqual([]);
  });

  it('writes a rejected row for a call the grant’s scope does not allow', async () => {
    const h = harness();
    const p = await person(h);
    const clientId = await register(h);
    const requestId = await requestIdFrom(await authorize(h, clientId, { scope: 'write' }));
    const decided = await read(await h.app.request(`/v1/oauth/requests/${requestId}/decision`, json({ decision: 'approve' }, p.cookie)));
    const code = new URL(decided.redirectTo).searchParams.get('code') ?? '';
    const tokens = await read(await h.app.request('/oauth/token', form({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: VERIFIER, redirect_uri: CLAUDE_CB, resource: RESOURCE })));
    const bearer = { authorization: `Bearer ${tokens.access_token}` };
    await rpc(h, bearer, 'tools/call', { name: 'list_profiles', arguments: {} });
    const [row] = await callRows(h, p);
    expect(row?.metadata).toMatchObject({ tool: 'list_profiles', outcome: 'rejected' });
  });

  it('writes nothing for protocol calls that are not tool calls', async () => {
    const { h, p, bearer } = await setup();
    await rpc(h, bearer, 'tools/list');
    expect(await callRows(h, p)).toEqual([]);
  });

  it('keeps the rows off an API key’s audit view', () => {
    expect(SESSION_ONLY_ACTIONS).toContain(MCP_TOOL_CALLED);
  });
});
