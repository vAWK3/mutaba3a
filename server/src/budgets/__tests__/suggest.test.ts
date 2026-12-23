import { describe, expect, it } from 'vitest';
import type { ExpenseCategoryRecord } from '../../repositories/ports.js';
import { PERSONAL_PRESET } from '../../expenses/presets.js';
import { fiscalMonths } from '../months.js';
import { PERSONAL_SET_KEYS, questionSetsFor } from '../question-sets.js';
import { repeatingCosts, suggestBudget, type DatedReceived, type DatedSpent, type SuggestInput } from '../suggest.js';

const MONTHS = fiscalMonths(2027, 1);
const spent = (month: string, major: number, over: Partial<DatedSpent> = {}): DatedSpent => ({ occurredOn: `${month}-05`, amountMinor: BigInt(Math.round(major * 100)), currency: 'ILS', categoryId: 'fuel', projectId: null, vendorId: null, ...over });
const received = (month: string, major: number, over: Partial<DatedReceived> = {}): DatedReceived => ({ receivedOn: `${month}-05`, amountMinor: BigInt(major * 100), currency: 'ILS', customerId: null, projectId: null, ...over });
const suggest = (over: Partial<SuggestInput>) => suggestBudget({ currentMonth: '2026-12', budgetMonths: MONTHS, spent: [], received: [], agreed: [], presetKeyOf: () => null, ...over });
const SIX = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

describe('suggested lines (MUT-1516)', () => {
  it('says there is no history, and suggests nothing', () => {
    expect(suggest({})).toEqual({ history: 'none', monthsUsed: 0, suggestions: [] });
  });

  it('reads full months only: this month’s spending is not history', () => {
    expect(suggest({ spent: [spent('2026-12', 500)] }).history).toBe('none');
  });

  it('two months are thin, and still suggest what both had', () => {
    const r = suggest({ spent: [spent('2026-10', 1100), spent('2026-11', 1100)] });
    expect(r).toMatchObject({ history: 'thin', monthsUsed: 2, suggestions: [{ cadence: 'monthly', categoryId: 'fuel', currency: 'ILS' }] });
    expect(r.suggestions[0]!.amounts).toEqual(Object.fromEntries(MONTHS.map((m) => [m, 110000n])));
  });

  it('takes the median, so one big purchase does not inflate the month', () => {
    const r = suggest({ spent: SIX.map((m, i) => spent(m, i === 2 ? 9000 : 1003 + i)) });
    expect(r.history).toBe('rich');
    expect(r.suggestions[0]!.amounts['2027-01']).toBe(101000n);
  });

  it('keeps currencies apart, and uncategorised spending as its own line', () => {
    const r = suggest({ spent: SIX.flatMap((m) => [spent(m, 310, { currency: 'USD', categoryId: 'soft' }), spent(m, 40, { categoryId: null })]) });
    expect(r.suggestions.map((s) => [s.categoryId, s.currency, s.amounts['2027-01']])).toEqual([['soft', 'USD', 31000n], [null, 'ILS', 4000n]]);
  });

  it('finds a cost every two months and puts it in its own months', () => {
    const r = suggest({ spent: [spent('2026-07', 1240), spent('2026-09', 1240), spent('2026-11', 1240), ...SIX.map((m) => spent(m, 5, { categoryId: 'x' }))] });
    const line = r.suggestions.find((s) => s.categoryId === 'fuel')!;
    expect(line).toMatchObject({ cadence: 'everyMonths', intervalMonths: 2 });
    expect(Object.keys(line.amounts)).toEqual(['2027-01', '2027-03', '2027-05', '2027-07', '2027-09', '2027-11']);
  });

  it('finds a yearly cost from last year’s and this year’s, and insurance from one payment', () => {
    const twice = suggest({ spent: [spent('2025-10', 950), spent('2026-10', 1000)] });
    expect(twice.suggestions).toMatchObject([{ cadence: 'yearly', amounts: { '2027-10': 98000n } }]);
    const once = suggest({ spent: [spent('2026-01', 3600, { categoryId: 'ins' })], presetKeyOf: (id) => (id === 'ins' ? 'insurance' : null) });
    expect(once.suggestions).toMatchObject([{ cadence: 'yearly', amounts: { '2027-01': 360000n } }]);
  });

  it('never suggests a one-off, nor a rhythm that stopped', () => {
    expect(suggest({ spent: [spent('2026-02', 8000)] }).suggestions).toEqual([]);
    expect(suggest({ spent: [spent('2025-06', 100), spent('2025-08', 100), spent('2025-10', 100)] }).suggestions).toEqual([]);
  });

  it('income is what was received, never counting an agreement’s customer twice', () => {
    const agreed = [{ customerId: 'diwan', currency: 'ILS', amounts: Object.fromEntries(MONTHS.map((m) => [m, 350000n])) }];
    const r = suggest({ received: SIX.flatMap((m) => [received(m, 3500, { customerId: 'diwan' }), received(m, 12000)]), agreed });
    expect(r.suggestions.map((s) => [s.customerId, s.source, s.amounts['2027-01']])).toEqual([[null, 'SUGGESTED', 1200000n], ['diwan', 'FROM_AGREEMENT', 350000n]]);
  });

  it('marks the same supplier at about the same amount three months running', () => {
    const rows = ['2026-09', '2026-10', '2026-11'].map((m, i) => spent(m, 100 + i * 4, { vendorId: 'v' }));
    expect(repeatingCosts(rows, '2026-12')).toEqual([{ vendorId: 'v', categoryId: 'fuel', currency: 'ILS', minor: 10400n, lastMonth: '2026-11' }]);
    expect(suggest({ spent: rows }).suggestions[0]!.repeating).toBe(true);
    expect(repeatingCosts([...rows.slice(0, 2), spent('2026-11', 150, { vendorId: 'v' })], '2026-12')).toEqual([]);
  });
});

const category = (id: string, name: string, over: Partial<ExpenseCategoryRecord> = {}): ExpenseCategoryRecord => ({ id, organizationId: 'o', name, color: null, archivedAt: null, groupKey: null, version: 1, createdAt: new Date(0), updatedAt: new Date(0), ...over });

describe('question sets (MUT-1516)', () => {
  it('every personal question names a personal preset', () => {
    const known = new Set(PERSONAL_PRESET.map((t) => t.key));
    expect(PERSONAL_SET_KEYS.filter((k) => !known.has(k))).toEqual([]);
  });

  it('a business is asked about its own live categories, by group, with income last', () => {
    const sets = questionSetsFor({ personal: false, categories: [category('1', 'إيجار المكتب'), category('2', 'رواتب وأجور'), category('3', 'خيول', { groupKey: 'workers' }), category('4', 'Bank Fees', { archivedAt: new Date() })] }, 'ar');
    expect(sets.map((s) => [s.key, s.questions.map((q) => q.name)])).toEqual([['workplace', ['إيجار المكتب']], ['workers', ['رواتب وأجور', 'خيول']], ['income', ['الدخل الشهري']]]);
  });

  it('a person gets the personal sets in every language, no business words', () => {
    const categories = PERSONAL_PRESET.map((t, i) => category(String(i), t.nameHe));
    for (const lang of ['ar', 'en', 'he'] as const) {
      const sets = questionSetsFor({ personal: true, categories }, lang);
      expect(sets.map((s) => s.key)).toEqual(['home', 'transport', 'family', 'income']);
      expect(sets.every((s) => s.name.trim() !== '')).toBe(true);
    }
  });
});
