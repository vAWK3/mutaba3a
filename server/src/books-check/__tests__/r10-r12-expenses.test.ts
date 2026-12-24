import { describe, expect, it } from 'vitest';
import { bill, expense, snapshot } from '../__fixtures__/build.js';
import { countsOf, runBooksCheck } from '../engine.js';
import { expenseBackingOf, isProofKind } from '../../expenses/backing.js';
import { RECEIPT_DOCUMENT_KINDS } from '../../repositories/ports.js';
import { snapshotFromRows } from '../snapshot.js';
import { r10Findings } from '../rules/r10-paid-with.js';
import { r11Findings } from '../rules/r11-bill-past-due.js';
import { R12_GRACE_DAYS, r12Findings } from '../rules/r12-bill-no-receipt.js';
import { r13Findings } from '../rules/r13-cheque-no-image.js';

/** MUT-1422 (epic MUT-1402): the books check covers expenses: skipped answers, bills past due, paid bills with no קבלה. */

const SINCE = '2026-12-01';
const E = (over: Parameters<typeof expense>[0]) => expense({ ...over, createdAt: over.createdAt ?? '2026-12-02T10:00:00.000Z' });

describe('R10 How was it paid? left open', () => {
  it('finds an expense with no answer, entered on or after the cutoff, on a business profile', () => {
    const open = E({ id: 'e-open', occurredOn: '2026-12-01', amountMinor: 4200n, paidWith: null });
    const { findings } = runBooksCheck(snapshot({ expenses: [open], paidWithSince: SINCE }));
    expect(findings.filter((f) => f.rule === 'R10')).toEqual([expect.objectContaining({ subjectKey: 'R10:e:e-open', confidence: 'SUGGESTED', action: 'ANSWER_PAID_WITH', actionArgs: { expenseId: 'e-open' }, refs: expect.objectContaining({ expenseIds: ['e-open'] }) })]);
  });

  it.each([
    ['answered', E({ occurredOn: '2026-12-01', amountMinor: 1n, paidWith: 'CARD' })],
    ['posted by a bill payment', E({ occurredOn: '2026-12-01', amountMinor: 1n, paidWith: null, billPosted: true })],
    ['entered before the cutoff', E({ occurredOn: '2026-11-01', amountMinor: 1n, paidWith: null, createdAt: '2026-11-20T10:00:00.000Z' })],
  ])('skips an expense that is %s', (_name, e) => {
    expect(r10Findings([e], true, SINCE)).toEqual([]);
  });

  it('is off without a cutoff and on a personal profile', () => {
    const e = E({ occurredOn: '2026-12-01', amountMinor: 1n, paidWith: null });
    expect(r10Findings([e], true, null)).toEqual([]);
    expect(r10Findings([e], false, SINCE)).toEqual([]);
  });

  it('holds a dismissal, and leaves when answered (the next run has no finding)', () => {
    const open = E({ id: 'e-1', occurredOn: '2026-12-01', amountMinor: 1n, paidWith: null });
    const first = runBooksCheck(snapshot({ expenses: [open], paidWithSince: SINCE })).findings.find((f) => f.rule === 'R10')!;
    const held = runBooksCheck(snapshot({ expenses: [open], paidWithSince: SINCE, dismissals: new Map([[first.subjectKey, first.dataFingerprint]]) }));
    expect(held.findings.filter((f) => f.rule === 'R10')).toEqual([]);
    expect(held.suppressed).toBe(1);
    expect(runBooksCheck(snapshot({ expenses: [{ ...open, paidWith: 'CASH', version: 2 }], paidWithSince: SINCE })).findings.filter((f) => f.rule === 'R10')).toEqual([]);
  });
});

describe('R11 bill past due', () => {
  it('finds an OPEN bill whose due day has passed, one finding per bill, carrying what the row draws', () => {
    const late = bill({ id: 'b-late', dueOn: '2026-11-20', status: 'OPEN' });
    const found = r11Findings([late], true, '2026-12-03');
    expect(found).toEqual([expect.objectContaining({ rule: 'R11', subjectKey: 'R11:b:b-late', action: 'PAY_BILL', subjectOn: '2026-11-20', actionArgs: expect.objectContaining({ billId: 'b-late', vendor: 'Ramallah Print House', amountMinor: '58500', currency: 'ILS', dueOn: '2026-11-20' }) })]);
  });

  it.each([
    ['due today', bill({ dueOn: '2026-12-03', status: 'OPEN' })],
    ['due later', bill({ dueOn: '2026-12-20', status: 'OPEN' })],
    ['paid', bill({ dueOn: '2026-11-01', status: 'SETTLED', paidOn: '2026-11-02' })],
  ])('skips a bill that is %s', (_name, b) => {
    expect(r11Findings([b], true, '2026-12-03')).toEqual([]);
  });

  it('finds nothing on a personal profile', () => {
    expect(r11Findings([bill({ dueOn: '2026-11-01' })], false, '2026-12-03')).toEqual([]);
  });
});

describe('R12 paid bill with no קבלה', () => {
  const paid = (over: Parameters<typeof bill>[0] = {}) => bill({ status: 'SETTLED', paidOn: '2026-11-25', hasProof: false, ...over });

  it(`finds a paid bill with no proof ${R12_GRACE_DAYS} or more days after its last payment`, () => {
    expect(r12Findings([paid({ id: 'b-1' })], true, '2026-12-03')).toEqual([expect.objectContaining({ rule: 'R12', subjectKey: 'R12:b:b-1', action: 'ADD_BILL_RECEIPT', subjectOn: '2026-11-25' })]);
    expect(r12Findings([paid({ paidOn: '2026-11-30' })], true, '2026-12-03')).toHaveLength(1);
  });

  it('waits out the grace days, and skips a bill with proof or still open', () => {
    expect(r12Findings([paid({ paidOn: '2026-12-01' })], true, '2026-12-03')).toEqual([]);
    expect(r12Findings([paid({ hasProof: true })], true, '2026-12-03')).toEqual([]);
    expect(r12Findings([bill({ status: 'OPEN' })], true, '2026-12-03')).toEqual([]);
    expect(r12Findings([paid()], false, '2026-12-03')).toEqual([]);
  });

  // MUT-2040: one definition of proof of payment (expenses/backing.ts). Books check must agree with it for every kind.
  it.each([...RECEIPT_DOCUMENT_KINDS, null])('a paid bill with a %s document on it has proof exactly when isProofKind says so, never a second list (rows)', (kind) => {
    const org = { id: 'o', profileType: 'BUSINESS', personalOwnerUserId: null } as never;
    const row = { id: 'b-1', vendor: 'V', currency: 'ILS', grossMinor: 100n, dueDate: '2026-11-01', status: 'SETTLED', lastPaidOn: '2026-11-02' } as const;
    const receipt = { id: 'r', billId: 'b-1', documentKind: kind, filingStatus: 'FILED', version: 1, createdAt: new Date(), receivedOn: '2026-11-02', status: 'READY' } as never;
    const hasProof = snapshotFromRows(org, { receipts: [receipt], expenses: [], conversions: [], vendors: [], bills: [row], writtenOff: [] }, '2026-12-03', []).bills[0]!.hasProof;
    expect(hasProof).toBe(isProofKind(kind));
    expect(hasProof).toBe(expenseBackingOf({}, [{ id: 'r', kind }]).proof);
  });
});

describe('R13 cheque with no image', () => {
  it('finds nothing without cheques (MUT-1804 gives it the cheques; reconcile.test.ts covers it)', () => {
    expect(r13Findings([])).toEqual([]);
  });
});

describe('the run counts the new rules', () => {
  it('names each in byRule', () => {
    const { findings } = runBooksCheck(snapshot({ bills: [bill({ id: 'b', dueOn: '2026-11-01' })], expenses: [E({ occurredOn: '2026-12-01', amountMinor: 1n, paidWith: null })], paidWithSince: SINCE }));
    const counts = countsOf(findings).byRule;
    expect([counts.R10, counts.R11, counts.R12, counts.R13]).toEqual([1, 1, 0, 0]);
  });
});
