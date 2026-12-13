import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/** MUT-1422: R10, R11 and R12 through the real stores and the report's routes. */
describe('books check: expenses (MUT-1422)', () => {
  async function setup(paidWithSince: string | null = '2026-11-01') {
    const h = issuingHarness({
      attachments: new MemoryAttachmentStorage(),
      attachmentUrlTtlSeconds: 600,
      receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
      receiptsLibrary: true,
      booksCheck: { fx: null, paidWithSince },
    });
    const owner = await person(h);
    h.setNow(new Date('2026-12-03T09:00:00Z'));
    expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'BUSINESS', reason: 'MUT-1422 test' }, ADMIN))).status).toBe(201);
    const profileId = await businessOf(h, owner);
    return { h, owner, profileId, on: owner.on(profileId) };
  }

  const addBill = async (t: Awaited<ReturnType<typeof setup>>, dueDate: string, vendor = 'Ramallah Print House') =>
    read(await t.h.app.request('/v1/bills', json({ vendor, currency: 'ILS', amount: '585.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 }, issueDate: '2026-10-01', dueDate, title: 'Cards' }, { ...t.on, ...idem() })));
  const run = async (t: Awaited<ReturnType<typeof setup>>) => {
    const res = await t.h.app.request('/v1/books-check/runs', json({}, { ...t.on, ...idem() }));
    expect([200, 201, 202], await res.clone().text()).toContain(res.status);
    return read(await t.h.app.request('/v1/books-check/latest', { headers: t.on }));
  };

  it('R11: an overdue bill is a finding that opens Pay bill, carrying what its row draws; a bill not yet due is not', async () => {
    const t = await setup();
    const late = await addBill(t, '2026-11-20');
    await addBill(t, '2026-12-20', 'Beta Paper');
    const report = await run(t);
    const found = report.findings.filter((f: { rule: string }) => f.rule === 'R11');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ confidence: 'SUGGESTED', action: 'PAY_BILL', actionArgs: { billId: late.id, vendor: 'Ramallah Print House', amountMinor: '58500', currency: 'ILS', dueOn: '2026-11-20' } });
    expect(report.run.counts.byRule).toMatchObject({ R11: 1, R12: 0, R13: 0, R14: 0, R15: 0 });
  });

  it('R12: a paid bill with no proof is a finding after the grace days, and a receipt on it clears it', async () => {
    const t = await setup();
    const bill = await addBill(t, '2026-11-20');
    const pay = await t.h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '585.00', paidOn: '2026-11-25', method: 'BANK', allocations: [{ billId: bill.id, amount: '585.00' }] }, { ...t.on, ...idem() }));
    expect(pay.status).toBe(201);
    const first = await run(t);
    expect(first.findings.filter((f: { rule: string }) => f.rule === 'R12')).toEqual([expect.objectContaining({ action: 'ADD_BILL_RECEIPT', actionArgs: expect.objectContaining({ billId: bill.id, paidOn: '2026-11-25' }) })]);
    expect(first.findings.filter((f: { rule: string }) => f.rule === 'R11')).toEqual([]);
    // A receipt of kind BILL on it is not proof; a RECEIPT is.
    const created = await t.h.store.expenseReceipts.create({ organizationId: t.profileId, expenseId: null, billId: bill.id, filename: 'k.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-26', uploadedByUserId: t.owner.userId, requestId: null } as never, new Date('2026-11-26T09:00:00Z'));
    await t.h.store.expenseReceipts.complete(t.profileId, created.id, new Date('2026-11-26T09:00:00Z'));
    const rec = (t.h.store as unknown as { expReceipts: Map<string, { billId: string | null; documentKind?: string | null; filingStatus: string }> }).expReceipts.get(created.id)!;
    Object.assign(rec, { billId: bill.id, filingStatus: 'FILED', documentKind: 'BILL' });
    expect((await run(t)).findings.filter((f: { rule: string }) => f.rule === 'R12')).toHaveLength(1);
    rec.documentKind = 'RECEIPT';
    expect((await run(t)).findings.filter((f: { rule: string }) => f.rule === 'R12')).toEqual([]);
  });

  it('R10: an expense with no answer to How was it paid? is a finding from the cutoff on; off without a cutoff', async () => {
    const t = await setup('2026-11-01');
    const made = await read(await t.h.app.request('/v1/expenses', json({ occurredOn: '2026-12-01', amount: '42.00', currency: 'ILS', vendor: 'Taxi' }, { ...t.on, ...idem() })));
    const answered = await read(await t.h.app.request('/v1/expenses', json({ occurredOn: '2026-12-01', amount: '10.00', currency: 'ILS', vendor: 'Cafe', paidWith: 'CASH' }, { ...t.on, ...idem() })));
    const report = await run(t);
    const found = report.findings.filter((f: { rule: string }) => f.rule === 'R10');
    expect(found.map((f: { actionArgs: { expenseId: string } }) => f.actionArgs.expenseId)).toEqual([made.id]);
    expect(found[0].action).toBe('ANSWER_PAID_WITH');
    expect(found.some((f: { actionArgs: { expenseId: string } }) => f.actionArgs.expenseId === answered.id)).toBe(false);

    const off = await setup(null);
    await off.h.app.request('/v1/expenses', json({ occurredOn: '2026-12-01', amount: '42.00', currency: 'ILS', vendor: 'Taxi' }, { ...off.on, ...idem() }));
    expect((await run(off)).findings.filter((f: { rule: string }) => f.rule === 'R10')).toEqual([]);
  });
});
