import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../../dates.js';
import { defaultPack } from '../../jurisdictions/index.js';
import { fxKey, periodDue, vatAtRisk, type VatAtRiskExpense, type VatAtRiskInput } from '../vat-at-risk.js';

/** MUT-1795 (ADR-635): the VAT that might be lost on expenses still needing a receipt, per VAT period. */

const pack = defaultPack();
const rules = pack.vat.periods;
const NOV = rules.fromKey('2026-M11')!;
const B6 = rules.fromKey('2026-B6')!;

let n = 0;
const exp = (over: Partial<VatAtRiskExpense> & { amountMinor: bigint }): VatAtRiskExpense => ({ id: over.id ?? `e-${String(++n).padStart(3, '0')}`, occurredOn: '2026-11-10', currency: 'ILS', vatTreatment: null, vatMinor: null, salary: false, ...over });

const input = (expenses: VatAtRiskExpense[], over: Partial<VatAtRiskInput> = {}): VatAtRiskInput => ({
  registered: true,
  period: NOV,
  baseCurrency: 'ILS',
  expenses,
  standardRateOn: (d) => pack.vat.rateOn(d),
  rates: new Map(),
  ...over,
});

describe('vatAtRisk', () => {
  it('recorded VAT counts as recorded; an ILS expense with none is estimated at 18% inside the gross', () => {
    const r = vatAtRisk(input([exp({ id: 'a', amountMinor: 11800n, vatTreatment: 'STANDARD_RATED', vatMinor: 1800n }), exp({ id: 'b', amountMinor: 59000n })]));
    expect(r).toMatchObject({ state: 'OK', period: { key: '2026-M11', start: '2026-11-01', end: '2026-11-30' }, count: 2, expenseIds: ['a', 'b'], recordedMinor: 1800n, estimatedMinor: 9000n, vatMinor: 10800n, unknownCount: 0, fx: [] });
  });

  it('estimates at the rate of the expense\'s own day (17% before 2025)', () => {
    const r = vatAtRisk(input([exp({ id: 'old', occurredOn: '2024-12-31', amountMinor: 11700n })], { period: rules.fromKey('2024-B6')! }));
    expect(r.estimatedMinor).toBe(1700n);
  });

  it('is OK and zero with nothing on Needs receipt in the period', () => {
    expect(vatAtRisk(input([]))).toMatchObject({ state: 'OK', count: 0, expenseIds: [], vatMinor: 0n, recordedMinor: 0n, estimatedMinor: 0n, unknownCount: 0 });
  });

  it('a profile that is not VAT-registered (personal, exempt, non-profit) counts nothing', () => {
    expect(vatAtRisk(input([exp({ amountMinor: 11800n })], { registered: false }))).toEqual({ state: 'NOT_REGISTERED', period: null, count: 0, expenseIds: [], vatMinor: null, recordedMinor: null, estimatedMinor: null, unknownCount: 0, fx: [] });
  });

  it('a profile with no VAT period (NONE) counts nothing', () => {
    expect(vatAtRisk(input([exp({ amountMinor: 11800n })], { period: null }))).toMatchObject({ state: 'NO_PERIOD', period: null, count: 0, vatMinor: null });
  });

  it('foreign recorded VAT is converted at the official rate of its day, and the rate is named', () => {
    const rates = new Map([[fxKey('2026-11-10', 'USD'), { rate: '3.75000000', source: 'BOI', publishedOn: '2026-11-10' }]]);
    const r = vatAtRisk(input([exp({ id: 'usd', currency: 'USD', amountMinor: 11800n, vatTreatment: 'STANDARD_RATED', vatMinor: 1800n })], { rates }));
    expect(r).toMatchObject({ state: 'OK', count: 1, recordedMinor: 6750n, estimatedMinor: 0n, vatMinor: 6750n, unknownCount: 0 });
    expect(r.fx).toEqual([{ currency: 'USD', date: '2026-11-10', rate: '3.75000000', source: 'BOI', publishedOn: '2026-11-10' }]);
  });

  it('JOD (three decimals) converts to agorot', () => {
    const rates = new Map([[fxKey('2026-11-10', 'JOD'), { rate: '5.20000000', source: 'BOI', publishedOn: '2026-11-09' }]]);
    const r = vatAtRisk(input([exp({ currency: 'JOD', amountMinor: 118000n, vatTreatment: 'STANDARD_RATED', vatMinor: 18000n })], { rates }));
    expect(r.recordedMinor).toBe(9360n);
  });

  it('a foreign expense with no VAT recorded is unknown, never estimated', () => {
    const r = vatAtRisk(input([exp({ id: 'eur', currency: 'EUR', amountMinor: 10000n }), exp({ id: 'ils', amountMinor: 11800n })]));
    expect(r).toMatchObject({ state: 'OK', count: 2, unknownCount: 1, estimatedMinor: 1800n, recordedMinor: 0n, vatMinor: 1800n });
  });

  it('a missing official rate makes that expense unknown, never 0', () => {
    const r = vatAtRisk(input([exp({ currency: 'USD', amountMinor: 11800n, vatTreatment: 'STANDARD_RATED', vatMinor: 1800n })]));
    expect(r).toMatchObject({ state: 'OK', count: 1, unknownCount: 1, recordedMinor: 0n, fx: [] });
  });

  it('a missing standard rate where an estimate is needed: RATE_MISSING, count given, amounts null', () => {
    const r = vatAtRisk(input([exp({ amountMinor: 11800n }), exp({ amountMinor: 11800n, vatTreatment: 'STANDARD_RATED', vatMinor: 1800n })], { standardRateOn: () => null }));
    expect(r).toMatchObject({ state: 'RATE_MISSING', period: { key: '2026-M11' }, count: 2, vatMinor: null, recordedMinor: null, estimatedMinor: null });
  });

  it('zero-rated, exempt and out-of-scope expenses, and a recorded VAT of 0, are not counted', () => {
    const r = vatAtRisk(
      input([
        exp({ amountMinor: 5000n, vatTreatment: 'ZERO_RATED', vatMinor: 0n }),
        exp({ amountMinor: 5000n, vatTreatment: 'EXEMPT', vatMinor: 0n }),
        exp({ amountMinor: 5000n, vatTreatment: 'OUT_OF_SCOPE', vatMinor: 0n }),
        exp({ amountMinor: 5000n, vatTreatment: 'STANDARD_RATED', vatMinor: 0n }),
      ]),
    );
    expect(r).toMatchObject({ state: 'OK', count: 0, vatMinor: 0n });
  });

  it('a Salaries expense with no VAT recorded is not counted (salaries carry no VAT)', () => {
    const r = vatAtRisk(input([exp({ amountMinor: 725000n, salary: true }), exp({ id: 'z', amountMinor: 11800n })]));
    expect(r).toMatchObject({ count: 1, expenseIds: ['z'], estimatedMinor: 1800n });
  });

  it('only expenses dated inside the period count, both edges included (bimonthly)', () => {
    const r = vatAtRisk(
      input(
        [exp({ id: 'before', occurredOn: '2026-10-31', amountMinor: 11800n }), exp({ id: 'first', occurredOn: '2026-11-01', amountMinor: 11800n }), exp({ id: 'last', occurredOn: '2026-12-31', amountMinor: 11800n }), exp({ id: 'after', occurredOn: '2027-01-01', amountMinor: 11800n })],
        { period: B6 },
      ),
    );
    expect(r).toMatchObject({ period: { key: '2026-B6', start: '2026-11-01', end: '2026-12-31' }, count: 2, expenseIds: ['first', 'last'], estimatedMinor: 3600n });
  });

  it('Without receipt is never counted: the input is Needs receipt\'s own rows (the loader reads nothing else)', () => {
    // The calculator counts what it is given; the loader reads `expenses.needsReceipt`, which leaves marked rows out
    // (covered by the route test). Here: an empty Needs receipt is nothing at risk.
    expect(vatAtRisk(input([])).count).toBe(0);
  });
});

describe('periodDue: the period whose return is next due', () => {
  const due = (kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY' | 'NONE', today: string) => periodDue(kind, today as IsoDate, rules)?.key ?? null;

  it('from a period\'s end to its filing day (the 15th) it is the period that just ended; after that, the current one', () => {
    expect(due('MONTHLY', '2026-12-01')).toBe('2026-M11');
    expect(due('MONTHLY', '2026-12-15')).toBe('2026-M11');
    expect(due('MONTHLY', '2026-12-16')).toBe('2026-M12');
    expect(due('MONTHLY', '2026-11-30')).toBe('2026-M11');
  });

  it('bimonthly: the 1st–15th after a period still counts the ended one; inside a period, that period', () => {
    expect(due('BIMONTHLY', '2027-01-01')).toBe('2026-B6');
    expect(due('BIMONTHLY', '2027-01-15')).toBe('2026-B6');
    expect(due('BIMONTHLY', '2027-01-16')).toBe('2027-B1');
    expect(due('BIMONTHLY', '2026-12-10')).toBe('2026-B6');
    expect(due('BIMONTHLY', '2026-11-10')).toBe('2026-B5');
  });

  it('yearly: last year until its return is due (31 March), then this year', () => {
    expect(due('YEARLY', '2027-03-31')).toBe('2026-Y');
    expect(due('YEARLY', '2027-04-01')).toBe('2027-Y');
  });

  it('NONE has no period', () => {
    expect(due('NONE', '2026-12-01')).toBeNull();
  });
});
