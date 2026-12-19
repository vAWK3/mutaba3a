import { describe, expect, it } from 'vitest';
import { percentText, withheldOf, withholdingAllowedOn, type WithholdingChoice } from '../withholding.js';

describe('withholding (MUT-1322, ADR-705)', () => {
  const ok = (choice: WithholdingChoice, amountMinor: bigint) => withheldOf(choice, amountMinor);

  it('a percent of the gross, half up to the minor unit', () => {
    expect(ok({ percent: '5' }, 1_000_000n)).toEqual({ withheldMinor: 50_000n, rateBasisPoints: 500 });
    expect(ok({ percent: '10' }, 1_000_000n)).toEqual({ withheldMinor: 100_000n, rateBasisPoints: 1000 });
    expect(ok({ percent: '7.5' }, 333n)).toEqual({ withheldMinor: 25n, rateBasisPoints: 750 });
    expect(ok({ percent: '2.25' }, 100n)).toEqual({ withheldMinor: 2n, rateBasisPoints: 225 });
  });

  it('an amount is taken as given, with no rate', () => {
    expect(ok({ amountMinor: 50_000n }, 1_000_000n)).toEqual({ withheldMinor: 50_000n, rateBasisPoints: null });
  });

  it('refuses a percent that is not above 0 and below 100, or more than two decimals', () => {
    for (const percent of ['0', '100', '101', '-5', '5.123', 'abc', '']) expect(ok({ percent }, 1_000_000n)).toEqual({ refused: 'WITHHOLDING_INVALID' });
  });

  it('refuses an amount of nothing, or one that leaves no money received', () => {
    expect(ok({ amountMinor: 0n }, 1_000n)).toEqual({ refused: 'WITHHOLDING_INVALID' });
    expect(ok({ amountMinor: 1_000n }, 1_000n)).toEqual({ refused: 'WITHHOLDING_INVALID' });
    expect(ok({ amountMinor: -1n }, 1_000n)).toEqual({ refused: 'WITHHOLDING_INVALID' });
  });

  it('a percent that rounds to nothing on a tiny amount is refused', () => {
    expect(ok({ percent: '1' }, 10n)).toEqual({ refused: 'WITHHOLDING_INVALID' });
  });

  it('only a receipt and an invoice-receipt carry withholding', () => {
    expect(withholdingAllowedOn('RECEIPT')).toBe(true);
    expect(withholdingAllowedOn('TAX_INVOICE_RECEIPT')).toBe(true);
    for (const t of ['TAX_INVOICE', 'CREDIT_NOTE', 'PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE'] as const) expect(withholdingAllowedOn(t)).toBe(false);
  });

  it('percentText prints basis points as the person typed them', () => {
    expect(percentText(500)).toBe('5');
    expect(percentText(750)).toBe('7.5');
    expect(percentText(225)).toBe('2.25');
    expect(percentText(null)).toBeNull();
  });
});
