import { describe, expect, it } from 'vitest';
import type { ExpenseListItem, VatAtRisk } from '../../api/client';
import { figureText, lineEventFacts, periodLabel, shareRowsOf, shareTextOf, vatLineOf } from '../vatAtRiskRules';

const PERIOD = { key: '2026-11', start: '2026-11-01', end: '2026-12-31' };
const risk = (over: Partial<VatAtRisk> = {}): VatAtRisk => ({ state: 'OK', period: PERIOD, count: 7, vatMinor: '77900', recordedMinor: '40000', estimatedMinor: '37900', unknownCount: 0, fx: [], later: false, ...over });

describe('vatLineOf (MUT-1796, ux.md S1-S14)', () => {
  it('S1: a figure in whole shekels with the count and the period', () => {
    expect(vatLineOf(risk())).toEqual({ kind: 'full', figure: '779', count: 7, period: PERIOD });
  });
  it('rounds agorot to the nearest shekel', () => {
    expect(vatLineOf(risk({ vatMinor: '77950' }))?.figure).toBe('780');
    expect(vatLineOf(risk({ vatMinor: '77949' }))?.figure).toBe('779');
  });
  it('S2: one expense', () => {
    expect(vatLineOf(risk({ count: 1 }))?.count).toBe(1);
  });
  it('S4: no expense, no line', () => {
    expect(vatLineOf(risk({ count: 0 }))).toBeNull();
  });
  it('S5: a missing rate says the count only, never ₪0', () => {
    expect(vatLineOf(risk({ state: 'RATE_MISSING', vatMinor: null, recordedMinor: null, estimatedMinor: null }))).toMatchObject({ kind: 'count', count: 7 });
  });
  it('S5: a figure that is zero or rounds to nothing says the count only', () => {
    expect(vatLineOf(risk({ vatMinor: '0' }))?.kind).toBe('count');
    expect(vatLineOf(risk({ vatMinor: '40' }))?.kind).toBe('count');
  });
  it('S6: not registered and no period show nothing', () => {
    expect(vatLineOf(risk({ state: 'NOT_REGISTERED', period: null, count: 0 }))).toBeNull();
    expect(vatLineOf(risk({ state: 'NO_PERIOD', period: null, count: 0 }))).toBeNull();
  });
  it('S7: Later hides the line', () => {
    expect(vatLineOf(risk({ later: true }))).toBeNull();
  });
  it('S13/S14: nothing read, nothing shown', () => {
    expect(vatLineOf(undefined)).toBeNull();
  });
});

describe('lineEventFacts', () => {
  it('names the state, a count bucket and the rhythm; never an amount', () => {
    const line = vatLineOf(risk())!;
    expect(lineEventFacts(line)).toEqual({ state: 'ok', count_bucket: 'six_to_twenty', period_kind: 'bimonthly' });
    expect(lineEventFacts({ ...line, kind: 'count', count: 1, period: { key: '2026-12', start: '2026-12-01', end: '2026-12-31' } })).toEqual({ state: 'count_only', count_bucket: 'one', period_kind: 'monthly' });
  });
});

describe('periodLabel', () => {
  it('writes a two-month period and a one-month period', () => {
    expect(periodLabel(PERIOD, 'en')).toBe('Nov–Dec');
    expect(periodLabel({ start: '2026-12-01', end: '2026-12-31' }, 'en')).toBe('Dec');
  });
  it('spells the Levantine months out in Arabic', () => {
    expect(periodLabel(PERIOD, 'ar')).toBe('تشرين الثاني–كانون الأول');
    expect(periodLabel({ start: '2026-12-01', end: '2026-12-31' }, 'ar')).toBe('كانون الأول');
  });
  it('adds the year in its long form', () => {
    expect(periodLabel({ start: '2026-12-01', end: '2026-12-31' }, 'en', true)).toBe('December 2026');
  });
});

describe('figureText', () => {
  it('has no fraction digits', () => {
    expect(figureText('779', 'en')).toBe('₪779');
  });
});

describe('Share list', () => {
  const row = (id: string, occurredOn: string, title: string, amount: string): ExpenseListItem => ({ id, occurredOn, title, vendor: null, amount, currency: 'ILS' }) as ExpenseListItem;
  it('keeps the period’s rows oldest first, with supplier, day and the row’s own amount only', () => {
    const rows = shareRowsOf([row('a', '2026-12-05', 'Nazareth Paper', '2360.00'), row('b', '2026-10-18', 'HOT', '249.00'), row('c', '2026-11-02', 'Cellcom', '99.00')], PERIOD, 'en');
    expect(rows.map((r) => r.supplier)).toEqual(['Cellcom', 'Nazareth Paper']);
    expect(shareTextOf('Receipts needed · Nov–Dec', rows)).toBe(['Receipts needed · Nov–Dec', 'Cellcom · Nov 2, 2026 · ₪99.00', 'Nazareth Paper · Dec 5, 2026 · ₪2,360.00'].join('\n'));
  });
});
