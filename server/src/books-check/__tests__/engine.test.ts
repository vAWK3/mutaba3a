import { describe, expect, it } from 'vitest';
import { countsOf, runBooksCheck } from '../engine.js';
import { batchSnapshot, BATCH_CONVERTED, BATCH_PAIR, BATCH_SLIP, BATCH_UNMATCHED, BATCH_USD } from '../__fixtures__/batch-2026-12-02.js';
import { expense, receipt, sha, snapshot } from '../__fixtures__/build.js';
import { BLANK_READ_VENDOR, DAY_BEFORE, EXPENSE_WITHOUT_VENDOR, NEXT_DAY, STATEMENT } from '../__fixtures__/exact-unknown-vendor.js';
import {
  BILL_POSTED,
  BLANK_VENDOR,
  BLANK_VENDOR_NOTES,
  BLANK_VENDOR_SLIP_TOO,
  BLANK_VENDOR_TWIN,
  BLANK_VENDOR_TWO,
  BLANK_VENDOR_UNDATED,
  DISMISSED,
  FX_ONLY,
  ONE_PERCENT,
  OTHER_VENDOR,
  TWO_CANDIDATES,
  TWO_SAME_DAY,
} from '../__fixtures__/hostile.js';
import type { Finding, Snapshot } from '../types.js';

const by = (findings: Finding[], rule: Finding['rule']) => findings.filter((f) => f.rule === rule);

/** A deterministic shuffle (the engine must not depend on input order). */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

describe('MUT-1060 the نال batch (synthetic mirror, plan D16)', () => {
  const { findings } = runBooksCheck(batchSnapshot());

  it('finds every expense: 17 sure receipt matches, the 153.03 one suggested, and the invoice + receipt pair as one', () => {
    const r5 = by(findings, 'R5');
    expect(r5.filter((f) => f.confidence === 'EXACT').map((f) => f.actionArgs.expenseId).sort()).toEqual([...BATCH_USD.map((x) => x.expense.id), BATCH_CONVERTED.expense.id].sort());
    const slip = r5.find((f) => f.actionArgs.receiptId === BATCH_SLIP.receipt.id);
    expect(slip).toMatchObject({ confidence: 'SUGGESTED', action: 'FILE_ONTO', actionArgs: { expenseId: BATCH_SLIP.expense.id } });
    expect(slip!.refs.candidates[0]).toMatchObject({ expenseId: BATCH_SLIP.expense.id, amountMatch: 'slip' });
    const [pair] = by(findings, 'R2');
    expect(pair).toMatchObject({ confidence: 'EXACT', action: 'FILE_TOGETHER', actionArgs: { expenseId: BATCH_PAIR.expense.id, receiptIds: [BATCH_PAIR.invoice.id, BATCH_PAIR.receipt.id].sort() } });
    const found = new Set([...r5.map((f) => f.actionArgs.expenseId), pair!.actionArgs.expenseId]);
    expect(found.size).toBe(19);
  });

  it('flags the two copies, keeps the first upload, and the one receipt nothing matches', () => {
    const r1 = by(findings, 'R1');
    expect(r1).toHaveLength(2);
    expect(r1.every((f) => f.confidence === 'EXACT' && f.action === 'DELETE_COPY')).toBe(true);
    expect(r1.map((f) => f.actionArgs.keepReceiptId).sort()).toEqual([BATCH_USD[0]!.receipt.id, BATCH_USD[3]!.receipt.id].sort());
    expect(by(findings, 'R3').map((f) => f.actionArgs.receiptId)).toEqual([BATCH_UNMATCHED.id]);
  });

  it('has nothing else to say: no expense without a receipt, no duplicates, no field to fix', () => {
    expect(countsOf(findings).byRule).toEqual({ R1: 2, R2: 1, R3: 1, R4: 0, R5: 18, R6: 0, R7: 0, R8: 0, R9: 0, R10: 0, R11: 0, R12: 0, R13: 0, R14: 0, R15: 0, R16: 0, R17: 0, R18: 0, R19: 0, R20: 0, R21: 0, R22: 0, R23: 0, R24: 0, R25: 0, R26: 0, R27: 0 });
  });

  it('is deterministic: the same findings in the same order whatever order the rows came in', () => {
    const base = batchSnapshot();
    for (const seed of [1, 7, 42]) {
      const again = runBooksCheck({ ...base, receipts: shuffled(base.receipts, seed), expenses: shuffled(base.expenses, seed + 1) });
      expect(again.findings).toEqual(findings);
    }
  });
});

describe('MUT-1060 hostile set: never confidently wrong (AC2)', () => {
  const exact = (s: Snapshot) => runBooksCheck(s).findings.filter((f) => f.confidence === 'EXACT');

  it('two same-vendor same-day receipts for one expense: nothing sure', () => {
    const { findings } = runBooksCheck(snapshot({ receipts: [TWO_SAME_DAY.a, TWO_SAME_DAY.b], expenses: [TWO_SAME_DAY.expense] }));
    expect(findings.filter((f) => f.confidence === 'EXACT')).toEqual([]);
    expect(findings.length).toBeGreaterThan(0);
  });

  it('a 1% slip, an FX-only match and a blank vendor are suggested, never applied by Fix all', () => {
    for (const [s, match] of [
      [snapshot({ receipts: [ONE_PERCENT.receipt], expenses: [ONE_PERCENT.expense] }), 'slip'],
      [snapshot({ receipts: [FX_ONLY.receipt], expenses: [FX_ONLY.expense], fxRates: FX_ONLY.rates }), 'fx'],
      [snapshot({ receipts: [BLANK_VENDOR.receipt], expenses: [BLANK_VENDOR.expense] }), 'exact'],
    ] as const) {
      const [r5] = by(runBooksCheck(s).findings, 'R5');
      expect(r5).toMatchObject({ confidence: 'SUGGESTED' });
      expect(r5!.refs.candidates[0]!.amountMatch).toBe(match);
    }
  });

  it('without the day’s rate there is no FX match at all (never a guess)', () => {
    const { findings } = runBooksCheck(snapshot({ receipts: [FX_ONLY.receipt], expenses: [FX_ONLY.expense] }));
    expect(by(findings, 'R5')).toEqual([]);
    expect(by(findings, 'R3')).toHaveLength(1);
  });

  it('a bill payment’s expense is never a candidate, never missing a receipt in Books check (R12 asks, MUT-1650 D13), never a duplicate', () => {
    const { findings } = runBooksCheck(snapshot({ receipts: [BILL_POSTED.receipt], expenses: [BILL_POSTED.expense, { ...BILL_POSTED.expense, id: 'h-bill-e2' }] }));
    expect(findings.map((f) => f.rule)).toEqual(['R3']);
  });

  it('two candidate expenses: suggested, both kept, nearest first', () => {
    const { findings } = runBooksCheck(snapshot({ receipts: [TWO_CANDIDATES.receipt], expenses: [TWO_CANDIDATES.second, TWO_CANDIDATES.first] }));
    const [r5] = by(findings, 'R5');
    expect(r5).toMatchObject({ confidence: 'SUGGESTED', actionArgs: { expenseId: TWO_CANDIDATES.first.id } });
    expect(r5!.refs.candidates.map((c) => c.expenseId)).toEqual([TWO_CANDIDATES.first.id, TWO_CANDIDATES.second.id]);
    expect(exact(snapshot({ receipts: [TWO_CANDIDATES.receipt], expenses: [TWO_CANDIDATES.first, TWO_CANDIDATES.second] }))).toEqual([]);
  });

  it('a dismissed finding stays dismissed until its data changes', () => {
    const s = snapshot({ receipts: [DISMISSED.receipt], expenses: [DISMISSED.expense] });
    const [shown] = runBooksCheck(s).findings;
    expect(shown).toMatchObject({ rule: 'R5', confidence: 'EXACT' });
    const dismissals = new Map([[shown!.subjectKey, shown!.dataFingerprint]]);
    expect(runBooksCheck({ ...s, dismissals })).toEqual({ findings: [], suppressed: 1 });
    const edited = runBooksCheck({ ...s, dismissals, expenses: [{ ...DISMISSED.expense, version: 2 }] });
    expect(edited.findings.map((f) => f.subjectKey)).toEqual([shown!.subjectKey]);
    expect(edited.suppressed).toBe(0);
  });

  it('MUT-1306: an unknown vendor is never sure two days apart, with two same-amount candidates, a filed twin, a notes or slip match, no printed date, or a vendor that differs', () => {
    for (const s of [
      snapshot({ receipts: [BLANK_VENDOR_TWO.receipt], expenses: [BLANK_VENDOR_TWO.first, BLANK_VENDOR_TWO.second] }),
      snapshot({ receipts: [BLANK_VENDOR_TWIN.receipt], expenses: [BLANK_VENDOR_TWIN.open, BLANK_VENDOR_TWIN.filed] }),
      snapshot({ receipts: [BLANK_VENDOR_NOTES.receipt], expenses: [BLANK_VENDOR_NOTES.expense] }),
      snapshot({ receipts: [BLANK_VENDOR_SLIP_TOO.receipt], expenses: [BLANK_VENDOR_SLIP_TOO.exact, BLANK_VENDOR_SLIP_TOO.slip] }),
      snapshot({ receipts: [BLANK_VENDOR_UNDATED.receipt], expenses: [BLANK_VENDOR_UNDATED.expense] }),
      snapshot({ receipts: [OTHER_VENDOR.receipt], expenses: [OTHER_VENDOR.expense] }),
    ]) {
      const r5 = by(runBooksCheck(s).findings, 'R5');
      expect(r5).toHaveLength(1);
      expect(r5[0]).toMatchObject({ confidence: 'SUGGESTED' });
    }
  });

  it('the whole hostile set together has no EXACT finding', () => {
    const all = snapshot({
      receipts: [
        TWO_SAME_DAY.a,
        TWO_SAME_DAY.b,
        ONE_PERCENT.receipt,
        FX_ONLY.receipt,
        BLANK_VENDOR.receipt,
        BILL_POSTED.receipt,
        TWO_CANDIDATES.receipt,
        BLANK_VENDOR_TWO.receipt,
        BLANK_VENDOR_TWIN.receipt,
        BLANK_VENDOR_NOTES.receipt,
        BLANK_VENDOR_SLIP_TOO.receipt,
        BLANK_VENDOR_UNDATED.receipt,
        OTHER_VENDOR.receipt,
      ],
      expenses: [
        TWO_SAME_DAY.expense,
        ONE_PERCENT.expense,
        FX_ONLY.expense,
        BLANK_VENDOR.expense,
        BILL_POSTED.expense,
        TWO_CANDIDATES.first,
        TWO_CANDIDATES.second,
        BLANK_VENDOR_TWO.first,
        BLANK_VENDOR_TWO.second,
        BLANK_VENDOR_TWIN.open,
        BLANK_VENDOR_TWIN.filed,
        BLANK_VENDOR_NOTES.expense,
        BLANK_VENDOR_SLIP_TOO.exact,
        BLANK_VENDOR_SLIP_TOO.slip,
        BLANK_VENDOR_UNDATED.expense,
        OTHER_VENDOR.expense,
      ],
      fxRates: FX_ONLY.rates,
    });
    expect(exact(all)).toEqual([]);
  });
});

describe('MUT-1306 sure without a vendor (ADR-432 Amendment 2)', () => {
  it('one open expense, the same amount and currency, the same or an adjacent day: EXACT, whichever side has no vendor', () => {
    for (const x of [BLANK_READ_VENDOR, EXPENSE_WITHOUT_VENDOR, NEXT_DAY, DAY_BEFORE]) {
      const [r5] = by(runBooksCheck(snapshot({ receipts: [x.receipt], expenses: [x.expense] })).findings, 'R5');
      expect(r5).toMatchObject({ confidence: 'EXACT', action: 'FILE_ONTO', actionArgs: { receiptId: x.receipt.id, expenseId: x.expense.id } });
    }
  });

  it('all four together stay EXACT (no receipt wants another’s expense)', () => {
    const xs = [BLANK_READ_VENDOR, EXPENSE_WITHOUT_VENDOR, NEXT_DAY, DAY_BEFORE];
    const { findings } = runBooksCheck(snapshot({ receipts: xs.map((x) => x.receipt), expenses: xs.map((x) => x.expense) }));
    expect(by(findings, 'R5').map((f) => f.confidence)).toEqual(['EXACT', 'EXACT', 'EXACT', 'EXACT']);
  });

  it('a second receipt wanting the same expense still makes neither sure', () => {
    const second = receipt({ ...BLANK_READ_VENDOR.receipt, id: 'x-blank-r2', createdAt: '2026-12-02T11:00:00.000Z' });
    const { findings } = runBooksCheck(snapshot({ receipts: [BLANK_READ_VENDOR.receipt, second], expenses: [BLANK_READ_VENDOR.expense] }));
    expect(findings.filter((f) => f.confidence === 'EXACT')).toEqual([]);
  });
});

describe('MUT-1306 R1: one document filed onto several payments is not a copy', () => {
  it('one file filed onto three different expenses: no R1 finding', () => {
    expect(by(runBooksCheck(snapshot({ receipts: STATEMENT })).findings, 'R1')).toEqual([]);
  });

  it('the same file twice on one expense is still a copy (suggested: both are filed)', () => {
    const twice = [STATEMENT[0]!, receipt({ ...STATEMENT[1]!, expenseId: STATEMENT[0]!.expenseId })];
    const [r1] = by(runBooksCheck(snapshot({ receipts: twice })).findings, 'R1');
    expect(r1).toMatchObject({ confidence: 'SUGGESTED', action: 'DELETE_COPY', actionArgs: { keepReceiptId: STATEMENT[0]!.id, deleteReceiptIds: [STATEMENT[1]!.id] } });
  });

  it('a copy still To review is still a copy, and only it is deleted: the filed ones each keep their proof', () => {
    const pending = receipt({ id: 'x-stmt-pending', contentSha256: STATEMENT[0]!.contentSha256, createdAt: '2026-11-07T10:00:00.000Z' });
    const [r1] = by(runBooksCheck(snapshot({ receipts: [...STATEMENT, pending] })).findings, 'R1');
    expect(r1).toMatchObject({ confidence: 'EXACT', action: 'DELETE_COPY', actionArgs: { keepReceiptId: STATEMENT[0]!.id, deleteReceiptIds: [pending.id] } });
  });

  it('a file on a bill and the same file on an expense are two payments’ proof, not a copy', () => {
    const onBill = receipt({ ...STATEMENT[1]!, expenseId: null, billId: 'x-bill-1' });
    expect(by(runBooksCheck(snapshot({ receipts: [STATEMENT[0]!, onBill] })).findings, 'R1')).toEqual([]);
  });
});

describe('MUT-1060 rules one by one', () => {
  it('R1: a FILED copy is kept; deleting a filed copy is only suggested', () => {
    const filed = receipt({ id: 'a', contentSha256: sha('x'), filingStatus: 'FILED', expenseId: 'e1', createdAt: '2026-11-02T00:00:00.000Z' });
    const older = receipt({ id: 'b', contentSha256: sha('x'), createdAt: '2026-11-01T00:00:00.000Z' });
    const [r1] = by(runBooksCheck(snapshot({ receipts: [older, filed] })).findings, 'R1');
    expect(r1).toMatchObject({ confidence: 'EXACT', actionArgs: { keepReceiptId: 'a', deleteReceiptIds: ['b'] } });
    const twoOnOne = by(runBooksCheck(snapshot({ receipts: [filed, { ...older, filingStatus: 'FILED', expenseId: 'e1' }] })).findings, 'R1');
    expect(twoOnOne[0]).toMatchObject({ confidence: 'SUGGESTED' });
    // MUT-1306: filed onto two different expenses, it proves two payments; not a copy.
    expect(by(runBooksCheck(snapshot({ receipts: [filed, { ...older, filingStatus: 'FILED', expenseId: 'e2' }] })).findings, 'R1')).toEqual([]);
  });

  it('R2: an invoice and its receipt with different numbers (same vendor, total, day) are one suggested payment', () => {
    const a = receipt({ id: 'p1', date: '2026-11-05', totalMinor: 900n, currency: 'USD', vendorName: 'Static Sites', documentNumber: 'INV-1' });
    const b = receipt({ id: 'p2', date: '2026-11-05', totalMinor: 900n, currency: 'USD', vendorName: 'Static Sites', documentNumber: 'RCPT-2207' });
    const [r2] = by(runBooksCheck(snapshot({ receipts: [a, b] })).findings, 'R2');
    expect(r2).toMatchObject({ confidence: 'SUGGESTED', actionArgs: { expenseId: null } });
  });

  it('MUT-2093: Namecheap receipts sharing a vendor constant (4600) with different amounts and dates are no group', () => {
    const totals = [82n, 1298n, 2866n, 1298n, 450n, 990n, 1500n, 2100n];
    const namecheap = totals.map((totalMinor, i) => receipt({ id: `nc${i}`, vendorName: 'Namecheap, Inc.', documentNumber: '4600', currency: 'USD', totalMinor, date: `2025-0${(i % 9) + 1}-1${i}` }));
    const blank = receipt({ id: 'nc-blank', vendorName: 'Namecheap, Inc.', documentNumber: '4600', date: '2026-01-04' });
    expect(by(runBooksCheck(snapshot({ receipts: [...namecheap, blank] })).findings, 'R2')).toEqual([]);
  });

  it('MUT-2093: one number links an invoice and its receipt only with the same total; a receipt with no amount never joins', () => {
    const inv = receipt({ id: 'q1', vendorName: 'Static Sites', documentNumber: 'INV-2207', currency: 'USD', totalMinor: 900n, date: '2026-11-01' });
    const rcpt = receipt({ id: 'q2', vendorName: 'Static Sites', documentNumber: 'INV-2207', currency: 'USD', totalMinor: 900n, date: '2026-11-09' });
    const noAmount = receipt({ id: 'q3', vendorName: 'Static Sites', documentNumber: 'INV-2207', date: '2026-11-09' });
    const [r2] = by(runBooksCheck(snapshot({ receipts: [inv, rcpt, noAmount] })).findings, 'R2');
    expect(r2?.refs.receiptIds.slice().sort()).toEqual(['q1', 'q2']);
    const other = receipt({ id: 'q4', vendorName: 'Static Sites', documentNumber: 'INV-2207', currency: 'USD', totalMinor: 1200n, date: '2026-11-09' });
    expect(by(runBooksCheck(snapshot({ receipts: [inv, other] })).findings, 'R2')).toEqual([]);
  });

  it('R2: one of the pair already filed: the other files onto the same expense', () => {
    const a = receipt({ id: 'f1', filingStatus: 'FILED', expenseId: 'e-filed', documentNumber: 'A-77', vendorName: 'Static Sites', totalMinor: 900n, currency: 'USD' });
    const b = receipt({ id: 'f2', documentNumber: 'A-77', vendorName: 'Static Sites', totalMinor: 900n, currency: 'USD' });
    const [r2] = by(runBooksCheck(snapshot({ receipts: [a, b], expenses: [expense({ id: 'e-filed', occurredOn: '2026-11-05', amountMinor: 900n, receiptIds: ['f1'] })] })).findings, 'R2');
    expect(r2).toMatchObject({ confidence: 'EXACT', actionArgs: { expenseId: 'e-filed' } });
  });

  it('MUT-1651 (ADR-497 D2, D13): R4 flags the ids Needs receipt answered, minus the expenses a receipt may belong to and those a bill payment posted (R12 asks for that קבלה)', () => {
    const expenses = [expense({ id: 'listed', occurredOn: '2026-11-05', amountMinor: 100n }), expense({ id: 'not-listed', occurredOn: '2026-11-06', amountMinor: 200n }), expense({ id: 'bill', occurredOn: '2026-11-07', amountMinor: 300n, billPosted: true })];
    const run = (needsReceiptIds: string[]) => by(runBooksCheck(snapshot({ expenses, needsReceiptIds: new Set(needsReceiptIds) })).findings, 'R4').map((f) => f.actionArgs.expenseId);
    expect(run(['listed', 'bill'])).toEqual(['listed']);
    expect(run([])).toEqual([]);
    expect(run(['not-listed'])).toEqual(['not-listed']);
  });

  it('R4: business profiles only, the last three full months and this one, never a marked "No receipt"', () => {
    const expenses = [
      expense({ id: 'in', occurredOn: '2026-09-01', amountMinor: 100n }),
      expense({ id: 'old', occurredOn: '2026-08-31', amountMinor: 200n }),
      expense({ id: 'waived', occurredOn: '2026-11-01', amountMinor: 300n, receiptWaived: true }),
    ];
    expect(by(runBooksCheck(snapshot({ expenses })).findings, 'R4').map((f) => f.actionArgs.expenseId)).toEqual(['in']);
    expect(by(runBooksCheck(snapshot({ expenses, business: false })).findings, 'R4')).toEqual([]);
  });

  it('R6: two look-alike expenses, keep the one with a receipt', () => {
    const a = expense({ id: 'x1', occurredOn: '2026-11-03', amountMinor: 5000n, vendor: 'Garage', receiptIds: ['rr'] });
    const b = expense({ id: 'x2', occurredOn: '2026-11-04', amountMinor: 5000n, vendor: 'Garage' });
    const [r6] = by(runBooksCheck(snapshot({ expenses: [b, a], receipts: [receipt({ id: 'rr', filingStatus: 'FILED', expenseId: 'x1', totalMinor: 5000n, currency: 'ILS' })] })).findings, 'R6');
    expect(r6).toMatchObject({ confidence: 'SUGGESTED', actionArgs: { keepExpenseId: 'x1', deleteExpenseId: 'x2' } });
  });

  it('R7: category from the vendor, vendor and VAT from the receipt, and 153.00 for a 153.03 receipt', () => {
    const r = receipt({ id: 'q', filingStatus: 'FILED', expenseId: 'qe', totalMinor: 15303n, currency: 'ILS', vendorName: 'Phone Line', vatMinor: 2334n, vatRateBasisPoints: 1800 });
    const e = expense({ id: 'qe', occurredOn: '2026-11-28', amountMinor: 15300n, categoryId: null, vendorId: 'v1', receiptIds: ['q'] });
    const r7 = by(runBooksCheck(snapshot({ receipts: [r], expenses: [e], vendors: [{ id: 'v1', registrationKey: null, nameKeys: ['phone line'], lastCategoryId: 'cat-phone' }] })).findings, 'R7');
    expect(r7.map((f) => [f.subjectKey, f.actionArgs.field, f.actionArgs.value ?? f.actionArgs.vatMinor])).toEqual([
      ['R7:amount:e:qe', 'amountMinor', '15303'],
      ['R7:category:e:qe', 'categoryId', 'cat-phone'],
      ['R7:vat:e:qe', 'vat', '2334'],
      ['R7:vendor:e:qe', 'vendor', 'Phone Line'],
    ]);
    expect(r7.every((f) => f.confidence === 'SUGGESTED')).toBe(true);
  });
});

describe('MUT-1060 performance (plan D17)', () => {
  it('5,000 expenses and 500 receipts in under 3 seconds', () => {
    const expenses = Array.from({ length: 5000 }, (_, i) =>
      expense({ id: `pe-${i}`, occurredOn: `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, amountMinor: BigInt(1000 + ((i * 7919) % 90000)), vendor: `Vendor ${i % 300}`, notes: i % 5 === 0 ? `USD ${(i % 400) + 1}.00` : null }),
    );
    const receipts = Array.from({ length: 500 }, (_, i) =>
      receipt({ id: `pr-${i}`, date: `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, totalMinor: BigInt(1000 + ((i * 104729) % 90000)), currency: i % 4 === 0 ? 'USD' : 'ILS', vendorName: `Vendor ${i % 300}`, contentSha256: sha(`f-${i % 480}`) }),
    );
    const started = performance.now();
    const { findings } = runBooksCheck(snapshot({ expenses, receipts, fxRates: new Map(receipts.map((r) => [`${r.date}|USD|ILS`, 3.7])) }));
    expect(performance.now() - started).toBeLessThan(3000);
    expect(findings.length).toBeGreaterThan(0);
  });
});

describe('MUT-1576: a salary transfer is offered its salary expense', () => {
  const transfer = receipt({ id: 't', transfer: true, currency: 'ILS', date: '2026-12-09', totalMinor: 900_000n, vendorName: 'Reem Haddad' });
  const salary = expense({ id: 's', occurredOn: '2026-11-30', amountMinor: 900_000n, vendor: null });
  const run = (expenses: (typeof salary)[], salaries: string[]) =>
    by(runBooksCheck(snapshot({ receipts: [transfer], expenses, salaryExpenseIds: new Set(salaries) })).findings, 'R5').map((f) => [f.confidence, f.actionArgs.expenseId]);

  it('asks about the one salary of that amount, never as sure', () => {
    expect(run([salary], ['s'])).toEqual([['SUGGESTED', 's']]);
  });

  it('asks nothing for two, for another category, or for a month too early', () => {
    expect(run([salary, { ...salary, id: 's2' }], ['s', 's2'])).toEqual([]);
    expect(run([salary], [])).toEqual([]);
    expect(run([{ ...salary, occurredOn: '2026-10-31' }], ['s'])).toEqual([]);
  });
});
