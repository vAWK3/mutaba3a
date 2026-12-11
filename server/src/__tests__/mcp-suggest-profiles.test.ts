import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { AGENT_STORE_METHODS } from '../auth/store-guard.js';
import { ADMIN, MCP_HEADERS, connect, harness, json, person, read, rpc, tool, toolError, type Harness, type Loose, type Person } from './helpers/oauth-agent.js';

/** MUT-1390: suggest_profiles, driven through the real /mcp, so the agent guard and the profile rule apply as for Claude. */
let keySeq = 0;
const asPerson = (p: Person, profileId?: string) => ({ ...p.cookie, ...(profileId ? { 'x-mutaba3a-profile': profileId } : {}), 'idempotency-key': `mut1390-test-key-${++keySeq}` });

async function business(h: Harness, p: Person, name: string): Promise<string> {
  const res = await h.app.request('/v1/profiles', json({ name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, asPerson(p)));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function expense(h: Harness, p: Person, profileId: string, body: Record<string, unknown>): Promise<string> {
  const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-20', currency: 'ILS', ...body }, asPerson(p, profileId)));
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
  return (await read(res)).id as string;
}

async function setup(options: Parameters<typeof harness>[0] = {}) {
  const h = harness(options);
  const p = await person(h);
  const agent = await connect(h, p);
  return { h, p, bearer: agent.bearer };
}

const line = (vendor: string | undefined, over: Record<string, unknown> = {}) => ({ ...(vendor ? { vendor } : {}), amount: '12.00', currency: 'ILS', date: '2026-10-22', ...over });

describe('suggest_profiles', () => {
  it('is listed as a read tool, told to propose and ask once, and is in the agent store allow-list', async () => {
    const { h, bearer } = await setup();
    const { result } = await rpc(h, bearer, 'tools/list');
    const t = (result.tools as Array<{ name: string; description: string }>).find((x) => x.name === 'suggest_profiles');
    expect(t?.description).toContain('ask once for the whole set');
    expect(t?.description).toContain('add_expense still requires one');
    expect(AGENT_STORE_METHODS.has('expenses.vendorFilingsBy')).toBe(true);
  });

  it('suggests the profile a vendor was filed in only, and nothing for an unknown vendor', async () => {
    const { h, p, bearer } = await setup();
    const rana = await business(h, p, 'Rana Studio');
    await expense(h, p, rana, { amount: '30.00', vendor: 'Carmel Print' });
    const out = await tool(h, bearer, 'suggest_profiles', { lines: [line('Carmel Print'), line('Nobody Ltd')] });
    expect(out.lines[0]).toMatchObject({ index: 0, suggestedProfileId: rana, suggestedProfileName: 'Rana Studio', reason: 'vendor_history' });
    expect(out.lines[1]).toMatchObject({ index: 1, suggestedProfileId: null, suggestedProfileName: null, reason: 'none' });
  });

  it('suggests nothing when the vendor was filed in two profiles, or the line has no vendor', async () => {
    const { h, p, bearer } = await setup();
    const rana = await business(h, p, 'Rana Studio');
    await expense(h, p, rana, { amount: '30.00', vendor: 'Carmel Print' });
    await expense(h, p, p.personalId, { amount: '31.00', vendor: 'Carmel Print' });
    const out = await tool(h, bearer, 'suggest_profiles', { lines: [line('Carmel Print'), line(undefined)] });
    expect(out.lines.map((l: Loose) => l.suggestedProfileId)).toEqual([null, null]);
  });

  it('matches a vendor typed in Arabic with or without tashkeel, and never across spellings in another script', async () => {
    const { h, p, bearer } = await setup();
    const rana = await business(h, p, 'Rana Studio');
    await expense(h, p, rana, { amount: '30.00', vendor: 'كارفور' });
    const out = await tool(h, bearer, 'suggest_profiles', { lines: [line('كَارفور'), line('כרמל')] });
    expect(out.lines.map((l: Loose) => l.suggestedProfileId)).toEqual([rana, null]);
  });

  it('uses only this person’s own filings: a co-owner’s history in a shared profile never counts', async () => {
    const { h, p, bearer } = await setup();
    const other = await person(h);
    const shared = await business(h, other, 'Shared Co');
    expect((await h.app.request(`/admin/v1/users/${p.userId}/memberships`, json({ organizationId: shared, role: 'OWNER' }, ADMIN))).status).toBe(201);
    await expense(h, other, shared, { amount: '30.00', vendor: 'Carmel Print' });
    const before = await tool(h, bearer, 'suggest_profiles', { lines: [line('Carmel Print')] });
    expect(before.lines[0].suggestedProfileId).toBeNull();
    await expense(h, p, shared, { amount: '31.00', vendor: 'Carmel Print' });
    const after = await tool(h, bearer, 'suggest_profiles', { lines: [line('Carmel Print')] });
    expect(after.lines[0]).toMatchObject({ suggestedProfileId: shared, suggestedProfileName: 'Shared Co' });
  });

  it('never returns a profile the person cannot write: a member-only firm and an accountant’s read-only book are left out', async () => {
    const { h, p, bearer } = await setup();
    const org = await read(await h.app.request('/admin/v1/organizations', json({ name: 'Law Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const firm = (org.organization?.id ?? org.id) as string;
    expect((await h.app.request(`/admin/v1/users/${p.userId}/memberships`, json({ organizationId: firm }, ADMIN))).status).toBe(201);
    await expense(h, p, p.personalId, { amount: '30.00', vendor: 'Carmel Print' });
    await h.store.expenses.create(
      { organizationId: firm, occurredOn: '2026-10-20', amountMinor: 3000n, currency: 'ILS', title: null, vendor: 'Firm Only', categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: p.userId },
      h.now(),
    );
    const out = await tool(h, bearer, 'suggest_profiles', { lines: [line('Firm Only', { amount: '30.00', date: '2026-10-20' }), line('Carmel Print', { amount: '30.00', date: '2026-10-20' })] });
    expect(out.lines[0].suggestedProfileId).toBeNull();
    expect(out.lines[0].lookAlikes.map((l: Loose) => l.profileId)).not.toContain(firm);
    expect(out.lines[1]).toMatchObject({ suggestedProfileId: p.personalId });
  });

  it('returns look-alikes with their profile’s name, currencies never mixed', async () => {
    const { h, p, bearer } = await setup();
    const rana = await business(h, p, 'Rana Studio');
    const same = await expense(h, p, rana, { amount: '12.00', vendor: 'Carmel Print', occurredOn: '2026-10-22' });
    await expense(h, p, rana, { amount: '12.00', currency: 'USD', vendor: 'Carmel Print', occurredOn: '2026-10-22' });
    const out = await tool(h, bearer, 'suggest_profiles', { lines: [line('Carmel Print')] });
    const alikes = out.lines[0].lookAlikes as Loose[];
    expect(alikes).toHaveLength(1);
    expect(alikes[0]).toMatchObject({ id: same, profileId: rana, profileName: 'Rana Studio', currency: 'ILS' });
  });

  it('refuses more than 50 lines by naming the cap, and an empty list', async () => {
    const { h, bearer } = await setup();
    const many = Array.from({ length: 51 }, () => line('X'));
    expect(await toolError(h, bearer, 'suggest_profiles', { lines: many })).toMatch(/50/);
    expect(await toolError(h, bearer, 'suggest_profiles', { lines: [] })).toBeTruthy();
    const fifty = await tool(h, bearer, 'suggest_profiles', { lines: many.slice(0, 50) });
    expect(fifty.lines).toHaveLength(50);
  });

  it('needs the read scope and counts against the person’s agent budget', async () => {
    const { h, bearer } = await setup({ agentLimit: 100, agentPersonLimit: 3 });
    const call = () => h.app.request('/mcp', { method: 'POST', headers: { ...MCP_HEADERS, ...bearer, 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'suggest_profiles', arguments: { lines: [line('X')] } } }) });
    // connect() already used none of the /mcp budget but initialize; two calls pass, the later ones are refused.
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await call()).status);
    expect(statuses).toContain(429);
  });

  it('emits mcp_tool_called with counts and enums only, never a vendor or an amount', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (chunk: string) => void lines.push(chunk) });
    const { h, p, bearer } = await setup({ logger });
    const rana = await business(h, p, 'Rana Studio');
    await expense(h, p, rana, { amount: '30.00', vendor: 'Carmel Print' });
    await tool(h, bearer, 'suggest_profiles', { lines: [line('Carmel Print'), line('Nobody Ltd')] });
    await tool(h, bearer, 'list_profiles');
    const events = lines.map((l) => JSON.parse(l)).filter((l) => l.event === 'mcp_tool_called');
    expect(events).toContainEqual(expect.objectContaining({ tool: 'suggest_profiles', outcome: 'ok', lines: 2, suggested: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ tool: 'list_profiles', outcome: 'ok' }));
    const raw = lines.filter((l) => l.includes('mcp_tool_called')).join('');
    expect(raw).not.toContain('Carmel');
    expect(raw).not.toContain('Nobody');
    expect(raw).not.toContain('12.00');
  });
});
