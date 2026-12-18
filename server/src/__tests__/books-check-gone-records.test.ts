import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { planConfirm } from '../bank-statements/confirm.js';
import { assertExpensePatchWritable, assertExpenseRowWritable } from '../expenses/row-guard.js';
import { liveFindings, type Subjects } from '../books-check/subjects.js';
import { ApiError } from '../errors.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { STATEMENT_CAPTURE_SOURCE, type BooksCheckFindingRecord, type CreateExpenseInput } from '../repositories/ports.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/** MUT-2089: a finding whose record went never draws a row, and no write path makes an empty expense. */
describe('books check: records deleted since the run (MUT-2089)', () => {
  async function setup() {
    const h = issuingHarness({ attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600, receiptUploadLimiter: new SlidingWindowRateLimiter(1_000), receiptsLibrary: true, booksCheck: { fx: null, paidWithSince: null } });
    const owner = await person(h);
    h.setNow(new Date('2026-12-03T09:00:00Z'));
    expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'BUSINESS', reason: 'MUT-2089 test' }, ADMIN))).status).toBe(201);
    const profileId = await businessOf(h, owner);
    return { h, owner, profileId, on: owner.on(profileId) };
  }
  type T = Awaited<ReturnType<typeof setup>>;
  const run = async (t: T) => {
    const res = await t.h.app.request('/v1/books-check/runs', json({}, { ...t.on, ...idem() }));
    expect([200, 201, 202], await res.clone().text()).toContain(res.status);
  };
  const latest = async (t: T) => read(await t.h.app.request('/v1/books-check/latest', { headers: t.on }));
  const addExpense = async (t: T, vendor: string, amount = '42.00') =>
    t.h.app.request('/v1/expenses', json({ occurredOn: '2026-12-01', amount, currency: 'ILS', vendor }, { ...t.on, ...idem() }));

  it('an expense deleted after the run leaves its R4 row out of the report, and the count follows', async () => {
    const t = await setup();
    const gone = await read(await addExpense(t, 'Bezeq'));
    const kept = await read(await addExpense(t, 'Paz', '10.00'));
    await run(t);
    const before = await latest(t);
    const r4 = (r: { findings: Array<{ rule: string; expenseIds: string[] }> }) => r.findings.filter((f) => f.rule === 'R4').flatMap((f) => f.expenseIds);
    expect(r4(before).sort()).toEqual([gone.id, kept.id].sort());
    expect(before.run.counts.byRule.R4).toBe(2);

    expect((await t.h.app.request(`/v1/expenses/${gone.id}`, { method: 'DELETE', headers: { ...t.on, 'if-match': '1' } })).status).toBe(204);
    const after = await latest(t);
    expect(r4(after)).toEqual([kept.id]);
    expect(after.run.counts.byRule.R4).toBe(1);
    // Every row the report draws has its record.
    for (const f of after.findings as Array<{ expenseIds: string[]; receiptIds: string[] }>) {
      for (const id of f.expenseIds) expect(after.subjects.expenses[id]).toBeDefined();
      for (const id of f.receiptIds) expect(after.subjects.receipts[id]).toBeDefined();
    }
  });

  it('refuses an empty expense through the API: no amount, zero and negative are 422', async () => {
    const t = await setup();
    for (const amount of ['0', '0.00', '-5.00']) {
      const res = await addExpense(t, 'Zero', amount);
      expect(res.status, amount).toBe(422);
    }
    const missing = await t.h.app.request('/v1/expenses', json({ occurredOn: '2026-12-01', currency: 'ILS', vendor: 'None' }, { ...t.on, ...idem() }));
    expect(missing.status).toBe(422);
  });

  it('the store refuses an empty expense on every path that reaches it (inbox, receipt approval, MCP, statements, local mode)', async () => {
    const t = await setup();
    const base: CreateExpenseInput = { organizationId: t.profileId, occurredOn: '2026-12-01', amountMinor: 100n, currency: 'ILS', title: null, vendor: 'X', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: t.owner.userId, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null };
    const at = new Date('2026-12-03T09:00:00Z');
    for (const bad of [{ amountMinor: 0n }, { amountMinor: -100n }, { amountMinor: null as unknown as bigint }, { currency: '' }, { currency: 'x' }, { occurredOn: '' }]) {
      await expect(t.h.store.expenses.create({ ...base, ...bad }, at), JSON.stringify(bad, (_, v) => (typeof v === 'bigint' ? `${v}` : v))).rejects.toBeInstanceOf(ApiError);
    }
    // A statement's money back is the one negative expense.
    await expect(t.h.store.expenses.create({ ...base, amountMinor: -100n, captureSource: STATEMENT_CAPTURE_SOURCE }, at)).resolves.toMatchObject({ amountMinor: -100n });
    const made = await t.h.store.expenses.create(base, at);
    await expect(t.h.store.expenses.update(t.profileId, made.id, made.version, { amountMinor: 0n }, at)).rejects.toBeInstanceOf(ApiError);
  });

  it('the guard: 422 AMOUNT_INVALID, CURRENCY_INVALID, DATE_INVALID; a patch never sets a zero amount', () => {
    const reason = (fn: () => void) => {
      try {
        fn();
        return null;
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        expect((err as ApiError).status).toBe(422);
        return ((err as ApiError).details as { reason: string }).reason;
      }
    };
    expect(reason(() => assertExpenseRowWritable({ amountMinor: 0n, currency: 'ILS', occurredOn: '2026-12-01' }))).toBe('AMOUNT_INVALID');
    expect(reason(() => assertExpenseRowWritable({ amountMinor: -1n, currency: 'ILS', occurredOn: '2026-12-01' }))).toBe('AMOUNT_INVALID');
    expect(reason(() => assertExpenseRowWritable({ amountMinor: -1n, currency: 'ILS', occurredOn: '2026-12-01' }, { allowNegative: true }))).toBeNull();
    expect(reason(() => assertExpenseRowWritable({ amountMinor: 1n, currency: null, occurredOn: '2026-12-01' }))).toBe('CURRENCY_INVALID');
    expect(reason(() => assertExpenseRowWritable({ amountMinor: 1n, currency: 'ILS', occurredOn: '2026-13-01' }))).toBe('DATE_INVALID');
    expect(reason(() => assertExpensePatchWritable({ amountMinor: 0n }))).toBe('AMOUNT_INVALID');
    expect(reason(() => assertExpensePatchWritable({ notes: 'x' } as never))).toBeNull();
  });

  it('a statement row of zero written as an expense is refused, not written', () => {
    const planned = planConfirm(
      { transactions: [{ rowKey: 'r1', date: '2026-12-01', description: 'Fee', amountMinor: '0', currency: 'ILS', original: null, installment: null }], undecided: [] } as never,
      new Map() as never,
      new Map([['r1', { choice: 'EXPENSE' }]]) as never,
      { profileId: null, account: undefined, malafat: false, requestId: 'r' } as never,
    );
    expect(planned).toMatchObject({ kind: 'refused', refusal: { rowKey: 'r1', reason: 'AMOUNT_INVALID' } });
  });
});

describe('liveFindings (MUT-2089)', () => {
  const finding = (over: Partial<BooksCheckFindingRecord['refs']>, rule = 'R4'): BooksCheckFindingRecord =>
    ({ id: `f-${rule}-${JSON.stringify(over).length}`, rule, refs: { receiptIds: [], expenseIds: [], candidates: [], ...over } }) as unknown as BooksCheckFindingRecord;
  const subjects = { receipts: { r1: {} }, expenses: { e1: {}, e2: {} } } as unknown as Subjects;

  it('keeps a finding whose records are there, leaves out one that names a gone record, and drops gone candidates', () => {
    const kept = finding({ expenseIds: ['e1'] });
    const goneExpense = finding({ expenseIds: ['e9'] });
    const goneReceipt = finding({ receiptIds: ['r9'] }, 'R3');
    const trimmed = finding({ receiptIds: ['r1'], candidates: [{ expenseId: 'e2' }, { expenseId: 'e9' }] as never }, 'R2');
    const out = liveFindings([kept, goneExpense, goneReceipt, trimmed], subjects);
    expect(out.map((f) => f.rule)).toEqual(['R4', 'R2']);
    expect(out[0]).toBe(kept);
    expect(out[1]!.refs.candidates).toEqual([{ expenseId: 'e2' }]);
  });
});
