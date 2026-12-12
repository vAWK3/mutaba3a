import { describe, expect, it } from 'vitest';
import { planBillPayment, splitPlan, type PayableBill } from '../allocate.js';

/** MUT-308 (B308-4..6): a bill payment is fully allocated, to one vendor, in one currency; oldest due first when asked. */
describe('planBillPayment', () => {
  const V1 = '00000000-0000-4000-8000-0000000000a1';
  const V2 = '00000000-0000-4000-8000-0000000000b2';
  const bill = (id: string, over: Partial<PayableBill> = {}): PayableBill => ({ id, vendorId: V1, currency: 'ILS', issueDate: '2026-10-01', dueDate: '2026-11-01', grossMinor: 10000n, paidMinor: 0n, status: 'OPEN', ...over });

  it('explicit allocations that add up to the amount pass, in the order given', () => {
    const bills = [bill('b1'), bill('b2')];
    const plan = planBillPayment({ currency: 'ILS', amountMinor: 15000n, allocations: [{ billId: 'b2', amountMinor: 10000n }, { billId: 'b1', amountMinor: 5000n }] }, bills);
    expect(plan).toEqual({ ok: true, allocations: [{ billId: 'b2', amountMinor: 10000n }, { billId: 'b1', amountMinor: 5000n }], vendorId: V1 });
  });

  it('an amount left over is refused: a bill payment is fully allocated', () => {
    const plan = planBillPayment({ currency: 'ILS', amountMinor: 15000n, allocations: [{ billId: 'b1', amountMinor: 10000n }] }, [bill('b1')]);
    expect(plan).toEqual({ ok: false, error: { reason: 'PAYMENT_NOT_FULLY_ALLOCATED', excessMinor: 5000n } });
  });

  it('more than a bill still owes is refused, naming the bill and what it owes', () => {
    const plan = planBillPayment({ currency: 'ILS', amountMinor: 8000n, allocations: [{ billId: 'b1', amountMinor: 8000n }] }, [bill('b1', { paidMinor: 4000n })]);
    expect(plan).toEqual({ ok: false, error: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', billId: 'b1', outstandingMinor: 6000n, excessMinor: 2000n } });
  });

  it('allocations above the amount are refused', () => {
    const plan = planBillPayment({ currency: 'ILS', amountMinor: 5000n, allocations: [{ billId: 'b1', amountMinor: 6000n }] }, [bill('b1')]);
    expect(plan).toMatchObject({ ok: false, error: { reason: 'ALLOCATION_EXCEEDS_PAYMENT' } });
  });

  it('bill-shaped refusals: unknown, settled, another vendor, another currency, twice', () => {
    const bills = [bill('b1'), bill('b2', { status: 'SETTLED', paidMinor: 10000n }), bill('b3', { vendorId: V2 }), bill('b4', { currency: 'USD' })];
    /** b1 for 1000, then `second`; the amount is their sum. */
    const withB1 = (second: string) => planBillPayment({ currency: 'ILS', amountMinor: 2000n, allocations: [{ billId: 'b1', amountMinor: 1000n }, { billId: second, amountMinor: 1000n }] }, bills);
    const alone = (billId: string) => planBillPayment({ currency: 'ILS', amountMinor: 1000n, allocations: [{ billId, amountMinor: 1000n }] }, bills);
    expect(alone('nope')).toMatchObject({ ok: false, error: { reason: 'BILL_NOT_FOUND', billId: 'nope' } });
    expect(alone('b2')).toMatchObject({ ok: false, error: { reason: 'BILL_NOT_OPEN', billId: 'b2' } });
    expect(withB1('b3')).toMatchObject({ ok: false, error: { reason: 'BILL_VENDOR_MISMATCH', billId: 'b3' } });
    expect(alone('b4')).toMatchObject({ ok: false, error: { reason: 'CURRENCY_MISMATCH', billId: 'b4' } });
    expect(withB1('b1')).toMatchObject({ ok: false, error: { reason: 'ALLOCATION_DUPLICATE', billId: 'b1' } });
  });

  it('vendorId: oldest due first across that vendor\'s open bills in the currency', () => {
    const bills = [
      bill('late', { dueDate: '2026-12-01' }),
      bill('early', { dueDate: '2026-10-15', paidMinor: 2000n }),
      bill('other-vendor', { vendorId: V2, dueDate: '2026-09-01' }),
      bill('usd', { currency: 'USD', dueDate: '2026-09-01' }),
      bill('settled', { status: 'SETTLED', paidMinor: 10000n, dueDate: '2026-09-01' }),
    ];
    const plan = planBillPayment({ currency: 'ILS', amountMinor: 12000n, vendorId: V1 }, bills);
    expect(plan).toEqual({ ok: true, vendorId: V1, allocations: [{ billId: 'early', amountMinor: 8000n }, { billId: 'late', amountMinor: 4000n }] });
  });

  it('vendorId: more than everything the vendor is owed is refused with the total outstanding', () => {
    const plan = planBillPayment({ currency: 'ILS', amountMinor: 25000n, vendorId: V1 }, [bill('b1'), bill('b2')]);
    expect(plan).toEqual({ ok: false, error: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstandingMinor: 20000n, excessMinor: 5000n } });
  });

  it('vendorId with nothing open is the same refusal, outstanding 0', () => {
    expect(planBillPayment({ currency: 'ILS', amountMinor: 100n, vendorId: V1 }, [])).toEqual({ ok: false, error: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstandingMinor: 0n, excessMinor: 100n } });
  });

  it('a zero or negative amount is refused', () => {
    expect(planBillPayment({ currency: 'ILS', amountMinor: 0n, vendorId: V1 }, [bill('b1')])).toMatchObject({ ok: false, error: { reason: 'AMOUNT_INVALID' } });
  });
});

describe('splitPlan (MUT-1623 G2: several cheques for the same bills)', () => {
  const plan = [
    { billId: 'a', amountMinor: 300n },
    { billId: 'b', amountMinor: 500n },
  ];

  it('cuts the plan in the order sent; a bill may span two parts', () => {
    expect(splitPlan(plan, [200n, 400n, 200n])).toEqual([
      [{ billId: 'a', amountMinor: 200n }],
      [
        { billId: 'a', amountMinor: 100n },
        { billId: 'b', amountMinor: 300n },
      ],
      [{ billId: 'b', amountMinor: 200n }],
    ]);
  });

  it('one part is the plan itself', () => {
    expect(splitPlan(plan, [800n])).toEqual([plan]);
  });

  it('refuses parts that do not add up, or a part of zero', () => {
    expect(() => splitPlan(plan, [100n])).toThrow();
    expect(() => splitPlan(plan, [800n, 0n])).toThrow();
  });
});
