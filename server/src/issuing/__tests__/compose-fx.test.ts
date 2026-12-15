import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { composeDocument, type ComposeInput } from '../compose.js';
import { withIssuingCurrencies } from '../foreign-currency.js';
import { canonicalRate, convertMinor, farFromProposed, parseOverrideRate, type FxRateChoice } from '../fx.js';
import { legalAmountsOf, legalAmountsOfComposed } from '../legal-amounts.js';

/** MUT-667 (ADR-544, plan T5): a foreign-currency document's shekel figures, in integer arithmetic. */

const PACK = withIssuingCurrencies(IL_PACK, true);
const rate = (r: string): FxRateChoice => ({ baseCurrency: 'ILS', rate: canonicalRate(r), rateDate: '2026-11-20', source: 'BOI', proposed: null });

const doc = (over: Partial<Omit<ComposeInput, 'pack'>> = {}): ComposeInput => ({
  pack: PACK,
  docType: 'TAX_INVOICE',
  currency: 'USD',
  documentDate: '2026-11-22',
  dealerType: 'COMPANY',
  documentDiscountMinor: 0n,
  pricesIncludeVat: false,
  lines: [{ description: 'Sprint 3', kind: 'SERVICE', quantityMilli: 40_000n, unitPriceMinor: 45_000n, discountMinor: 0n }],
  fx: rate('3.65'),
  ...over,
});

const reasonOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return ((err as ApiError).details as { reason?: unknown } | undefined)?.reason;
  }
  throw new Error('expected an ApiError');
};

describe('convertMinor', () => {
  it('converts between exponents, half up', () => {
    expect(convertMinor(100n, '3.125', 'USD', 'ILS')).toBe(313n); // 312.5 agorot → 313
    expect(convertMinor(100n, '3.12345', 'USD', 'ILS')).toBe(312n); // 312.345 → 312
    expect(convertMinor(1_000_500n, '5.1234', 'JOD', 'ILS')).toBe(512_596n); // 1000.500 JOD × 5.1234 = 5125.9617 ₪
    expect(convertMinor(1_005n, '5', 'JOD', 'ILS')).toBe(503n); // 1.005 JOD = 5.025 ₪ → 5.03
  });
});

describe('composeDocument in a foreign currency', () => {
  it('USD: net at the rate, VAT in shekels from the shekel net, gross = net + VAT', () => {
    const c = composeDocument(doc());
    expect(c.netMinor).toBe(1_800_000n); // $18,000.00 stays in dollars
    expect(c.vatMinor).toBe(324_000n);
    expect(c.fx).toMatchObject({ baseCurrency: 'ILS', rate: '3.65000000', rateDate: '2026-11-20', source: 'BOI', netBaseMinor: 6_570_000n, vatBaseMinor: 1_182_600n, grossBaseMinor: 7_752_600n });
    expect(c.fx!.lines).toEqual([{ netBaseMinor: 6_570_000n, vatBaseMinor: 1_182_600n }]);
  });

  it('EUR and JOD (three decimals)', () => {
    expect(composeDocument(doc({ currency: 'EUR', fx: rate('3.9012') })).fx!.netBaseMinor).toBe(7_022_160n);
    const jod = composeDocument(doc({ currency: 'JOD', fx: rate('5.1234'), lines: [{ description: 'Design', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 1_000_500n, discountMinor: 0n }] }));
    expect(jod.netMinor).toBe(1_000_500n);
    expect(jod.fx!.netBaseMinor).toBe(512_596n);
    expect(jod.fx!.vatBaseMinor).toBe(92_267n); // 5125.96 × 18% = 922.6728 → 922.67
    expect(jod.fx!.grossBaseMinor).toBe(604_863n);
  });

  it('inclusive prices: the document VAT is taken out in dollars, the shekel VAT computed from the shekel net', () => {
    const c = composeDocument(doc({ pricesIncludeVat: true, lines: [{ description: 'Fee', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 11_800n, discountMinor: 0n }], fx: rate('3.5') }));
    expect(c.netMinor).toBe(10_000n);
    expect(c.vatMinor).toBe(1_800n);
    expect(c.fx).toMatchObject({ netBaseMinor: 35_000n, vatBaseMinor: 6_300n, grossBaseMinor: 41_300n });
  });

  it('a document discount: the lines add up to the shekel subtotal, the discount is subtotal less net', () => {
    const c = composeDocument(
      doc({
        documentDiscountMinor: 333n,
        fx: rate('3.7777'),
        lines: [
          { description: 'A', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 1_001n, discountMinor: 0n },
          { description: 'B', kind: 'SERVICE', quantityMilli: 3_000n, unitPriceMinor: 667n, discountMinor: 0n },
          { description: 'C', kind: 'GOODS', quantityMilli: 1_000n, unitPriceMinor: 999n, discountMinor: 0n },
        ],
      }),
    );
    const fx = c.fx!;
    expect(fx.lines.reduce((s, l) => s + l.netBaseMinor, 0n)).toBe(fx.subtotalBaseMinor);
    expect(fx.lines.reduce((s, l) => s + l.vatBaseMinor, 0n)).toBe(fx.vatBaseMinor);
    expect(fx.subtotalBaseMinor).toBe(convertMinor(c.subtotalMinor, '3.7777', 'USD', 'ILS'));
    expect(fx.netBaseMinor).toBe(convertMinor(c.netMinor, '3.7777', 'USD', 'ILS'));
    expect(fx.discountBaseMinor).toBe(fx.subtotalBaseMinor - fx.netBaseMinor);
    expect(fx.grossBaseMinor).toBe(fx.netBaseMinor + fx.vatBaseMinor);
  });

  it('an exempt line carries no shekel VAT', () => {
    const c = composeDocument(
      doc({
        fx: rate('4'),
        lines: [
          { description: 'Work', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 10_000n, discountMinor: 0n },
          { description: 'Fee', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 5_000n, discountMinor: 0n, vatExempt: true },
        ],
      }),
    );
    expect(c.fx).toMatchObject({ netBaseMinor: 60_000n, vatBaseMinor: 7_200n });
    expect(c.fx!.lines[1]!.vatBaseMinor).toBe(0n);
  });

  it('a credit note at its original\'s VAT rate keeps the rate it was given', () => {
    const c = composeDocument(doc({ docType: 'CREDIT_NOTE', vatRateBasisPoints: 1700, fx: rate('3.65') }));
    expect(c.fx!.vatBaseMinor).toBe(1_116_900n); // 65,700 × 17%
  });

  it('an ILS document has no fx and its figures are unchanged', () => {
    const ils = { ...doc({ currency: 'ILS' }), fx: null };
    const before = composeDocument({ ...ils, pack: IL_PACK });
    expect(before.fx).toBeUndefined();
    expect(composeDocument(ils)).toEqual(before);
  });

  it('a foreign currency is refused while the gate is off', () => {
    expect(reasonOf(() => composeDocument({ ...doc(), pack: IL_PACK }))).toBe('CURRENCY_NOT_SUPPORTED');
  });
});

describe('the person\'s own rate (T3b)', () => {
  it('accepts up to 6 integer digits and 4 decimals, canonical', () => {
    expect(parseOverrideRate('3.6512')).toBe('3.65120000');
    expect(parseOverrideRate(' 999999.9999 ')).toBe('999999.99990000');
  });

  it.each(['0', '0.0000', '-1', '1.23456', '1234567', 'abc', '', '1e3'])('refuses %j as FX_RATE_INVALID', (raw) => {
    expect(reasonOf(() => parseOverrideRate(raw))).toBe('FX_RATE_INVALID');
  });

  it('flags a rate more than 10% from the proposed one', () => {
    expect(farFromProposed('4.0151', '3.65')).toBe(true);
    expect(farFromProposed('4.015', '3.65')).toBe(false);
    expect(farFromProposed('3.2849', '3.65')).toBe(true);
  });
});

describe('legalAmountsOf', () => {
  it('reads the shekel figures of a foreign-currency document and the own ones otherwise', () => {
    const c = composeDocument(doc());
    expect(legalAmountsOfComposed('USD', c)).toMatchObject({ currency: 'ILS', netMinor: 6_570_000n, vatMinor: 1_182_600n, grossMinor: 7_752_600n });
    expect(legalAmountsOf({ currency: 'USD', subtotalMinor: 1n, discountMinor: 0n, netMinor: 1n, vatMinor: 0n, grossMinor: 1n, baseCurrency: 'ILS', netBaseMinor: 400n, vatBaseMinor: 72n, grossBaseMinor: 472n, lines: [{ netBaseMinor: 500n }] })).toEqual({
      currency: 'ILS',
      subtotalMinor: 500n,
      discountMinor: 100n,
      netMinor: 400n,
      vatMinor: 72n,
      grossMinor: 472n,
    });
    expect(legalAmountsOf({ currency: 'ILS', subtotalMinor: 10n, discountMinor: 0n, netMinor: 10n, vatMinor: 2n, grossMinor: 12n, baseCurrency: null, netBaseMinor: null, vatBaseMinor: null, grossBaseMinor: null })).toMatchObject({ currency: 'ILS', netMinor: 10n });
  });
});

describe('MUT-1975: a quote', () => {
  it('composes like a tax invoice but freezes no shekel figures, even in dollars', () => {
    const invoice = composeDocument(doc());
    const quote = composeDocument(doc({ docType: 'QUOTE' }));
    expect(quote.fx).toBeUndefined();
    expect(invoice.fx).toBeDefined();
    expect({ ...quote, fx: invoice.fx }).toEqual(invoice);
  });

  it("an exempt dealer's quote carries no VAT", () => {
    const quote = composeDocument({ ...doc({ docType: 'QUOTE', dealerType: 'EXEMPT', currency: 'ILS', fx: null }), pack: IL_PACK });
    expect(quote.vatMinor).toBe(0n);
    expect(quote.grossMinor).toBe(quote.netMinor);
  });
});
