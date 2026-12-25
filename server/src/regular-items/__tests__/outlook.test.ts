import { describe, expect, it } from 'vitest';
import type { DatedSpent } from '../../budgets/suggest.js';
import { yearOutlook, type YearInput } from '../outlook.js';
import { suggestRegular, type RegularFacts } from '../rules.js';

/** MUT-2463: the sample year of `.claude/designs/mut-2445/tests.md`, read in December 2026 with December set aside. */
const cents = (major: number) => BigInt(Math.round(major * 100));
const flat = (major: number) => ({ from: cents(major), to: cents(major) });
const spent = (month: string, major: number, over: Partial<DatedSpent> = {}): DatedSpent => ({ id: `${month}:${major}:${over.categoryId ?? ''}`, occurredOn: `${month}-05`, amountMinor: cents(major), currency: 'ILS', categoryId: null, projectId: null, vendorId: null, ...over });
const item = (id: string, major: number | null, over: Partial<RegularFacts> = {}) => ({ id, kind: 'COST' as const, currency: 'ILS', amountMinor: major === null ? null : cents(major), upToMinor: null, intervalMonths: 12, startMonth: '2027-03', endMonth: null, categoryId: null, vendorId: null, customerId: null, ...over });
const PAY = (major: number, over: Partial<RegularFacts> = {}) => item('pay', major, { kind: 'PAY_YOURSELF', intervalMonths: 1, startMonth: '2026-01', ...over });
const THREE = ['2026-09', '2026-10', '2026-11'];
const YEARLY = [item('arnona', 1000, { intervalMonths: 2, startMonth: '2027-01' }), item('car', 3800), item('school', 4000, { startMonth: '2026-09' })];
const TRIP = { id: 'trip', currency: 'ILS' as const, targetDate: '2027-08-15', monthlyMinor: null, remainingMinor: cents(3150) };
const CUSHION = { id: 'cushion', currency: 'ILS' as const, targetDate: null, monthlyMinor: cents(1000), remainingMinor: cents(50_000) };
const outlook = (over: Partial<YearInput> & { spent?: DatedSpent[] } = {}) => {
  const { spent: s = THREE.map((m) => spent(m, 8200)), ...rest } = over;
  return yearOutlook({ month: '2026-12', base: 'ILS', items: [], suggestions: [], logged: { spent: s, received: [], paidToYou: [] }, covered: [], goals: [], owner: false, perBase: (c) => (c === 'USD' ? 0.25 : null), ...rest });
};
const at = (o: ReturnType<typeof outlook>, month: string) => o.months.find((m) => m.month === month)!;

describe('the year (MUT-2463)', () => {
  it('the sample: 98,400 + 13,800 + 15,150 = 127,350, and what to take from the business', () => {
    const o = outlook({ items: [...YEARLY, PAY(10_000)], goals: [TRIP, CUSHION], owner: true });
    expect(o.reasons).toEqual([]);
    expect(o.needed.base).toMatchObject({ everyday: flat(98_400), yearly: flat(13_800), goals: flat(15_150), total: flat(127_350) });
    expect(o.needed.month).toEqual(flat(10_620));
    expect(o.payYourself).toEqual({ needed: flat(10_620), usual: flat(10_000) });
    expect(o.needed.currencies).toEqual([o.needed.base]);
  });

  it('runs over two calendar years, and a goal saves nothing in the month it is due', () => {
    const o = outlook({ month: '2026-12', items: [PAY(10_000)], goals: [TRIP] });
    expect(o.months.map((m) => m.month)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09', '2027-10', '2027-11', '2027-12']);
    expect(o.months.map((m) => m.base!.goals.from)).toEqual([...Array<bigint>(7).fill(cents(450)), 0n, 0n, 0n, 0n, 0n]);
    expect([at(o, '2027-08').goalsDue, at(o, '2027-07').goalsDue]).toEqual([['trip'], []]);
    expect(outlook({ month: '2026-09', spent: ['2026-06', '2026-07', '2026-08'].map((m) => spent(m, 100)) }).months.at(-1)!.month).toBe('2027-09');
  });

  it('a tight month, and what makes it tight', () => {
    const o = outlook({ items: [...YEARLY, PAY(10_000)] });
    expect(o.months.filter((m) => m.tight).map((m) => m.month)).toEqual(['2027-03', '2027-09']);
    expect(at(o, '2027-03').base!.left).toEqual({ from: cents(-3000), to: cents(-3000) });
    expect(at(o, '2027-03').costs.map((c) => c.itemId)).toEqual(['arnona', 'car']);
  });
});

describe('what is not known (MUT-2463)', () => {
  it('nothing logged: at least what is planned, and no income to compare with', () => {
    const o = outlook({ spent: [], items: YEARLY });
    expect(o.reasons).toEqual(['NO_HISTORY', 'NO_INCOME']);
    expect(o.needed.base!.total).toEqual({ from: cents(13_800), to: null });
    expect(at(o, '2027-01').base).toMatchObject({ comesIn: null, left: null });
    expect(o.months.some((m) => m.tight)).toBe(false);
    expect(outlook({ spent: [spent('2026-11', 8200)] }).reasons).toContain('THIN_HISTORY');
  });

  it('two months, or months far apart, give a range and say why', () => {
    const thin = outlook({ spent: [spent('2026-10', 7000), spent('2026-11', 8000)], items: [PAY(9000)] });
    expect(thin).toMatchObject({ reasons: ['THIN_HISTORY'], monthsUsed: 2, needed: { base: { everyday: { from: cents(84_000), to: cents(96_000) } } } });
    const patchy = outlook({ spent: ['2026-06', '2026-07', '2026-08', ...THREE].map((m, i) => spent(m, [4000, 5000, 6000, 7000, 8000, 30_000][i]!)), items: [PAY(9000)] });
    expect(patchy.reasons).toEqual(['IRREGULAR_SPENDING']);
    expect(patchy.months[0]!.base!.everyday).toEqual({ from: cents(5000), to: cents(8000) });
  });

  it('income that changes is a range, so what is left is one too, and the least decides a tight month', () => {
    const o = outlook({ items: [item('work', 6000, { kind: 'INCOME', upToMinor: cents(10_000), intervalMonths: 1, startMonth: '2026-01' })] });
    expect(o.reasons).toEqual(['IRREGULAR_INCOME']);
    expect(o.months[0]).toMatchObject({ tight: true, base: { left: { from: cents(-2200), to: cents(1800) } } });
  });

  it('a cost without an amount is named, not guessed', () => {
    const o = outlook({ items: [item('car', null), PAY(9000)] });
    expect(o.reasons).toEqual(['NO_AMOUNT']);
    expect(at(o, '2027-03').costs).toEqual([{ itemId: 'car', suggestionKey: null, currency: 'ILS', amountMinor: null, paid: false }]);
  });
});

describe('nothing counted twice (MUT-2463)', () => {
  const water = ['2026-05', '2026-07', '2026-09', '2026-11'].map((m) => spent(m, 640, { categoryId: 'water' }));
  const history = ['2026-06', '2026-07', '2026-08', ...THREE].map((m) => spent(m, 8200));

  it('what an item stands for is not everyday spending, also when it was added today or has ended', () => {
    const rent = THREE.map((m) => spent(m, 4200, { categoryId: 'home' }));
    const with_ = (over: Partial<RegularFacts>) => outlook({ spent: [...THREE.map((m) => spent(m, 1000)), ...rent], items: [item('rent', 4200, { categoryId: 'home', intervalMonths: 1, startMonth: '2026-12', ...over }), PAY(9000)] });
    expect(with_({}).months[0]!.base!.everyday).toEqual(flat(5200));
    expect(with_({ endMonth: '2026-12' }).months[0]!.base!.everyday).toEqual(flat(1000));
  });

  it('a suggested cost is the top of the range until it is confirmed', () => {
    const all = [...history, ...water];
    const suggestions = suggestRegular({ currentMonth: '2026-12', spent: water, received: [], paidToYou: [], presetKeyOf: () => null });
    const before = outlook({ spent: all, suggestions, items: [PAY(9000)] });
    expect(before.reasons).toEqual(['UNCONFIRMED']);
    expect(before.needed.base).toMatchObject({ everyday: flat(98_400), yearly: { from: 0n, to: cents(3840) } });
    const after = outlook({ spent: all, items: [item('water', 640, { categoryId: 'water', intervalMonths: 2, startMonth: '2027-01' }), PAY(9000)] });
    expect(after).toMatchObject({ reasons: [], needed: { base: { everyday: flat(98_400), yearly: flat(3840) } } });
  });

  it('a yearly cost paid a month early is not in next month', () => {
    const car = item('car', 3800, { categoryId: 'car', startMonth: '2027-01' });
    const o = outlook({ spent: [...THREE.map((m) => spent(m, 8200)), spent('2026-12', 3750, { categoryId: 'car' })], items: [car, PAY(9000)] });
    expect(o.months[0]).toMatchObject({ costs: [{ itemId: 'car', paid: true }], base: { yearly: flat(0) } });
  });

  it('a purchase its goal paid for is not usual spending', () => {
    const o = outlook({ spent: [...THREE.map((m) => spent(m, 8200)), spent('2026-11', 7000)], covered: [{ month: '2026-11', currency: 'ILS', amountMinor: cents(7000) }], items: [PAY(9000)] });
    expect(o.months[0]!.base!.everyday).toEqual(flat(8200));
  });
});

describe('several currencies (MUT-2463)', () => {
  const dollars = [item('school', 1000, { currency: 'USD' }), PAY(9000)];
  it('each keeps its own, then one total at the rate', () => {
    const o = outlook({ items: dollars });
    expect(o.needed.currencies.map((p) => [p.currency, p.total.from])).toEqual([['ILS', cents(98_400)], ['USD', cents(1000)]]);
    expect(o.needed.base!.total).toEqual(flat(102_400));
  });
  it('without a rate there is no total, and each currency still shows', () => {
    const o = outlook({ items: dollars, perBase: () => null, owner: true });
    expect(o).toMatchObject({ reasons: ['NO_RATE'], needed: { base: null, month: null }, payYourself: null });
    expect(o.needed.currencies).toHaveLength(2);
    expect([at(o, '2027-03').base, at(o, '2027-01').base === null]).toEqual([null, false]);
  });
});
