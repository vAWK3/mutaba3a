import { describe, expect, it } from 'vitest';
import { billVatShare } from '../vat-share.js';

/** MUT-308 (B308-8, firm-books D9): a bill's VAT split across its payments, rounded against the running total. */
describe('billVatShare', () => {
  const bill = { grossMinor: 117000n, vatMinor: 17000n };

  it('a full payment carries the whole VAT', () => {
    expect(billVatShare({ ...bill, paidBeforeMinor: 0n, vatPostedBeforeMinor: 0n, amountMinor: 117000n })).toBe(17000n);
  });

  it('two parts add up to the bill VAT exactly, the settling part takes the remainder', () => {
    const first = billVatShare({ ...bill, paidBeforeMinor: 0n, vatPostedBeforeMinor: 0n, amountMinor: 50000n });
    // 17000 × 50000 / 117000 = 7264.957… → 7265
    expect(first).toBe(7265n);
    const second = billVatShare({ ...bill, paidBeforeMinor: 50000n, vatPostedBeforeMinor: first, amountMinor: 67000n });
    expect(first + second).toBe(17000n);
  });

  it('many small parts never drift: the running total is rounded, not each part', () => {
    const odd = { grossMinor: 1000n, vatMinor: 145n };
    let paid = 0n;
    let posted = 0n;
    const shares: bigint[] = [];
    for (const amount of [3n, 3n, 3n, 333n, 333n, 325n]) {
      const share = billVatShare({ ...odd, paidBeforeMinor: paid, vatPostedBeforeMinor: posted, amountMinor: amount });
      expect(share).toBeGreaterThanOrEqual(0n);
      expect(share).toBeLessThanOrEqual(amount);
      shares.push(share);
      paid += amount;
      posted += share;
    }
    expect(paid).toBe(1000n);
    expect(posted).toBe(145n);
  });

  it('a share never exceeds the payment amount, nor what VAT is left', () => {
    const half = { grossMinor: 3n, vatMinor: 2n };
    const share = billVatShare({ ...half, paidBeforeMinor: 0n, vatPostedBeforeMinor: 0n, amountMinor: 1n });
    expect(share).toBeLessThanOrEqual(1n);
    const rest = billVatShare({ ...half, paidBeforeMinor: 1n, vatPostedBeforeMinor: share, amountMinor: 2n });
    expect(share + rest).toBe(2n);
  });

  it('after a reversal the next payments still land on the exact VAT', () => {
    // 500 paid (share 7265), reversed: nothing posted remains. The bill is paid again in one go.
    expect(billVatShare({ ...bill, paidBeforeMinor: 0n, vatPostedBeforeMinor: 0n, amountMinor: 117000n })).toBe(17000n);
  });

  it('a bill with no VAT (or zero VAT) posts a zero share', () => {
    expect(billVatShare({ grossMinor: 5000n, vatMinor: 0n, paidBeforeMinor: 0n, vatPostedBeforeMinor: 0n, amountMinor: 2000n })).toBe(0n);
  });

  it('refuses nonsense input rather than guessing', () => {
    expect(() => billVatShare({ ...bill, paidBeforeMinor: 100000n, vatPostedBeforeMinor: 0n, amountMinor: 20000n })).toThrow(RangeError);
    expect(() => billVatShare({ ...bill, paidBeforeMinor: 0n, vatPostedBeforeMinor: 0n, amountMinor: 0n })).toThrow(RangeError);
  });
});
