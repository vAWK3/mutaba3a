import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { connect, harness, json, person, read, rpc, tool, type Harness, type Loose, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-2236 (epic MUT-2232, ADR-708, decisions D5/D6/D9, wireframe A): an expense an agent adds to a profile waits in To
 * review as TO_REVIEW until the person confirms it. It counts nowhere before that (lists, totals, Needs receipt), only a
 * person's session confirms it (never MCP), Delete removes it with its receipt, and nothing expires.
 */
let seq = 0;
const key = () => `mut2236-key-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const as = (p: Person, profileId?: string) => ({ ...p.cookie, ...(profileId ? { 'x-mutaba3a-profile': profileId } : {}), 'idempotency-key': `mut2236-rest-${++seq}` });
const expenseArgs = (profileId: string, extra: Record<string, unknown> = {}) => ({ destination: { kind: 'profile', profileId }, amount: '86.00', currency: 'ILS', occurredOn: '2026-10-20', vendor: 'مقهى الروضة', idempotencyKey: key(), ...extra });

async function setup(options: { mcpInboxWrites?: boolean } = {}) {
  const h = harness({ attachments: new MemoryAttachmentStorage(), app: { reviewInbox: true }, ...options });
  const p = await person(h);
  const agent = await connect(h, p);
  return { h, p, bearer: agent.bearer };
}

const expensesOf = async (h: Harness, p: Person, profileId: string): Promise<Loose[]> => (await read(await h.app.request('/v1/expenses', { headers: as(p, profileId) }))).items;
const reviewOf = async (h: Harness, p: Person, profileId: string): Promise<Loose[]> => (await read(await h.app.request('/v1/review', { headers: as(p, profileId) }))).items;
const countsOf = async (h: Harness, p: Person, profileId: string): Promise<Loose> => read(await h.app.request('/v1/review/counts', { headers: as(p, profileId) }));
const confirm = (h: Harness, p: Person, profileId: string, items: Array<{ id: string; version: number }>, headers: Record<string, string> = {}) =>
  h.app.request('/v1/review/confirm', json({ items }, { ...as(p, profileId), ...headers }));

describe('an agent’s expense waits To review (D5)', () => {
  it('is stored TO_REVIEW and listed nowhere in the books: not in Expenses, its count or its totals', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    expect(out).toMatchObject({ outcome: 'created', expense: { where: 'profile', profileId: p.personalId, toReview: true } });
    expect(await h.store.expenses.getById(p.personalId, out.expense.id)).toMatchObject({ approval: 'TO_REVIEW', captureSource: 'mcp' });
    expect(await expensesOf(h, p, p.personalId)).toEqual([]);
    expect((await read(await h.app.request('/v1/expenses?count=only', { headers: as(p, p.personalId) }))).count).toBe(0);
    expect(await h.store.expenses.totalsByCurrency(p.personalId, {})).toEqual([]);
  });

  it('shows in To review as an expense from Claude, with what it holds, and in the counts', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    const items = await reviewOf(h, p, p.personalId);
    expect(items).toEqual([
      expect.objectContaining({
        id: `expense:${out.expense.id}`,
        source: 'CLAUDE',
        kind: 'ENTRY',
        direction: 'OUT',
        profileId: p.personalId,
        read: { party: 'مقهى الروضة', amountMinor: '8600', currency: 'ILS', date: '2026-10-20' },
        readState: 'READ',
        missing: [],
        opens: { kind: 'EXPENSE', id: out.expense.id },
        categoryId: null,
        version: 1,
      }),
    ]);
    expect(await countsOf(h, p, p.personalId)).toMatchObject({ total: 1, byDirection: { IN: 0, OUT: 1 }, fromAgent: 1 });
  });

  it('waits with no end date: still there ten months later', async () => {
    const { h, p, bearer } = await setup();
    await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    h.setNow(new Date(h.now().getTime() + 300 * 86_400_000));
    expect(await reviewOf(h, p, p.personalId)).toHaveLength(1);
  });

  it('an expense the person adds in the app does not wait', async () => {
    const { h, p } = await setup();
    const res = await h.app.request('/v1/expenses', json({ amount: '12.00', currency: 'ILS', occurredOn: '2026-10-20' }, as(p, p.personalId)));
    expect(res.status).toBe(201);
    expect(await expensesOf(h, p, p.personalId)).toHaveLength(1);
    expect(await reviewOf(h, p, p.personalId)).toEqual([]);
    expect((await countsOf(h, p, p.personalId)).fromAgent).toBe(0);
  });

  it('an inbox entry Claude files into a profile waits too', async () => {
    const { h, p, bearer } = await setup({ mcpInboxWrites: true });
    const entry = await tool(h, bearer, 'add_expense', { ...expenseArgs(p.personalId), destination: { kind: 'inbox' }, vendor: undefined });
    const filed = await tool(h, bearer, 'file_inbox_entry', { inboxEntryId: entry.expense.id, profileId: p.personalId, idempotencyKey: key() });
    expect(await h.store.expenses.getById(p.personalId, filed.expense.id)).toMatchObject({ approval: 'TO_REVIEW' });
    expect(await expensesOf(h, p, p.personalId)).toEqual([]);
  });
});

describe('Confirm, Confirm all and Delete (D5)', () => {
  it('Confirm puts it in the books as it is, keeps the mcp mark, and audits who confirmed', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    const res = await confirm(h, p, p.personalId, [{ id: `expense:${out.expense.id}`, version: 1 }]);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ confirmed: 1, results: [{ id: `expense:${out.expense.id}`, status: 'confirmed', entry: { kind: 'EXPENSE', id: out.expense.id } }] });
    expect(await expensesOf(h, p, p.personalId)).toEqual([expect.objectContaining({ id: out.expense.id, captureSource: 'mcp', approval: 'APPROVED', vendor: 'مقهى الروضة', occurredOn: '2026-10-20' })]);
    expect(await reviewOf(h, p, p.personalId)).toEqual([]);
    expect((await countsOf(h, p, p.personalId)).fromAgent).toBe(0);
    const audit = await h.store.audit.list(p.personalId, { entityId: out.expense.id }, { limit: 10, cursor: null });
    expect(audit.items).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'expense.review_confirmed', actorType: 'USER', actorId: p.userId })]));
  });

  it('Confirm all takes every row in one request', async () => {
    const { h, p, bearer } = await setup();
    const a = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    const b = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId, { amount: '142.90', vendor: 'Super-Pharm' }));
    const items = await reviewOf(h, p, p.personalId);
    const res = await confirm(h, p, p.personalId, items.map((i: Loose) => ({ id: i.id, version: i.version })));
    expect((await read(res)).confirmed).toBe(2);
    expect((await expensesOf(h, p, p.personalId)).map((e) => e.id).sort()).toEqual([a.expense.id, b.expense.id].sort());
  });

  it('refuses a stale version and an expense that is no longer waiting', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    const id = `expense:${out.expense.id}`;
    expect((await read(await confirm(h, p, p.personalId, [{ id, version: 7 }]))).results[0]).toMatchObject({ status: 'refused', reason: 'REVIEW_ITEM_CHANGED' });
    await confirm(h, p, p.personalId, [{ id, version: 1 }]);
    expect((await read(await confirm(h, p, p.personalId, [{ id, version: 2 }]))).results[0]).toMatchObject({ status: 'refused', reason: 'REVIEW_ITEM_CHANGED' });
  });

  it('editing before Confirm keeps it waiting (the usual drawer)', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    const res = await h.app.request(`/v1/expenses/${out.expense.id}`, json({ amount: '90.00' }, { ...as(p, p.personalId), 'if-match': '1' }, 'PATCH'));
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ approval: 'TO_REVIEW' });
    expect(await reviewOf(h, p, p.personalId)).toEqual([expect.objectContaining({ read: expect.objectContaining({ amountMinor: '9000' }), version: 2 })]);
  });

  it('Delete removes it and its receipt; nothing was ever counted', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    expect((await h.app.request(`/v1/expenses/${out.expense.id}`, { method: 'DELETE', headers: as(p, p.personalId) })).status).toBe(204);
    expect(await reviewOf(h, p, p.personalId)).toEqual([]);
    expect(await h.store.expenses.getById(p.personalId, out.expense.id)).toBeNull();
  });
});

describe('only the person confirms (D5): never through MCP', () => {
  it('no MCP tool confirms, approves or deletes', async () => {
    const { h, bearer } = await setup();
    const names = ((await rpc(h, bearer, 'tools/list')).result.tools as Array<{ name: string }>).map((t) => t.name);
    expect(names.filter((n) => /confirm|approve|review|delete/i.test(n))).toEqual([]);
  });

  it('the agent’s bearer token cannot call the confirm route', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    const res = await h.app.request('/v1/review/confirm', json({ items: [{ id: `expense:${out.expense.id}`, version: 1 }] }, { ...bearer, 'x-mutaba3a-profile': p.personalId, 'idempotency-key': key() }));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await h.store.expenses.getById(p.personalId, out.expense.id)).toMatchObject({ approval: 'TO_REVIEW' });
  });

  it('another member of the profile neither sees nor confirms the person’s waiting expense', async () => {
    const { h, p, bearer } = await setup();
    const out = await tool(h, bearer, 'add_expense', expenseArgs(p.personalId));
    const other = await person(h);
    expect((await read(await confirm(h, other, p.personalId, [{ id: `expense:${out.expense.id}`, version: 1 }]))).results?.[0]?.status ?? 'refused').toBe('refused');
    expect(await h.store.expenses.getById(p.personalId, out.expense.id)).toMatchObject({ approval: 'TO_REVIEW' });
  });
});
