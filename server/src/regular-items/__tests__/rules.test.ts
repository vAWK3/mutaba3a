import { describe, expect, it } from 'vitest';
import type { DatedReceived, DatedSpent } from '../../budgets/suggest.js';
import { dueIn, loggedFor, nextDue, suggestRegular, type RegularFacts, type RegularInput } from '../rules.js';
import { yearlyCostsFor } from '../yearly-costs.js';

const cents = (major: number) => BigInt(Math.round(major * 100));
const spent = (month: string, major: number, over: Partial<DatedSpent> = {}): DatedSpent => ({ id: `${month}:${major}:${over.vendorId ?? ''}:${over.categoryId ?? ''}`, occurredOn: `${month}-05`, amountMinor: cents(major), currency: 'ILS', categoryId: null, projectId: null, vendorId: null, ...over });
const received = (month: string, major: number, over: Partial<DatedReceived> = {}): DatedReceived => ({ receivedOn: `${month}-05`, amountMinor: cents(major), currency: 'ILS', customerId: null, projectId: null, ...over });
const paid = (month: string, major: number) => ({ month, currency: 'ILS', amountMinor: cents(major) });
const suggest = (over: Partial<RegularInput>) => suggestRegular({ currentMonth: '2026-12', spent: [], received: [], paidToYou: [], presetKeyOf: () => null, ...over });
const THREE = ['2026-09', '2026-10', '2026-11'];
const item = (over: Partial<RegularFacts> = {}): RegularFacts => ({ kind: 'COST', currency: 'ILS', amountMinor: 420_000n, upToMinor: null, intervalMonths: 1, startMonth: '2026-01', endMonth: null, categoryId: null, vendorId: null, customerId: null, ...over });

describe('what to suggest (MUT-2462)', () => {
  it('suggests nothing from nothing, or from two months', () => {
    expect(suggest({})).toEqual([]);
    expect(suggest({ spent: THREE.slice(1).map((m) => spent(m, 4200, { vendorId: 'landlord' })), received: THREE.slice(1).map((m) => received(m, 9000)) })).toEqual([]);
  });

  it('a supplier paid about the same for three months, and what it is based on', () => {
    expect(suggest({ spent: THREE.map((m, i) => spent(m, 4200 + i * 10, { vendorId: 'landlord', categoryId: 'home' })) })).toEqual([
      { key: 'cost:supplier:landlord:ILS', kind: 'COST', currency: 'ILS', amountMinor: 421_000n, upToMinor: null, intervalMonths: 1, startMonth: '2026-12', endMonth: null, categoryId: 'home', vendorId: 'landlord', customerId: null, basedOn: { kind: 'SUPPLIER', months: THREE } },
    ]);
  });

  it('a category with one steady payment a month, never everyday spending or one that stopped', () => {
    expect(suggest({ spent: THREE.map((m) => spent(m, 300, { categoryId: 'phone' })) }).map((s) => [s.key, s.basedOn.kind])).toEqual([['cost:category:phone:ILS', 'CATEGORY']]);
    expect(suggest({ spent: THREE.flatMap((m) => [spent(m, 100, { categoryId: 'food' }), spent(m, 200, { categoryId: 'food' })]) })).toEqual([]);
    expect(suggest({ spent: THREE.map((m, i) => spent(m, 100 * (i + 1), { categoryId: 'food' })) })).toEqual([]);
    expect(suggest({ spent: ['2026-08', '2026-09', '2026-10'].map((m) => spent(m, 300, { categoryId: 'gym' })) })).toEqual([]);
  });

  it('a cost every two months, and one that comes once a year, in their own months', () => {
    const everyTwo = ['2026-05', '2026-07', '2026-09', '2026-11'].map((m) => spent(m, 640, { categoryId: 'arnona' }));
    expect(suggest({ spent: everyTwo })).toMatchObject([{ key: 'cost:category:arnona:ILS', intervalMonths: 2, startMonth: '2027-01', amountMinor: 64_000n, basedOn: { months: ['2026-05', '2026-07', '2026-09', '2026-11'] } }]);
    const yearly = ['2025-03', '2026-03'].map((m) => spent(m, 3800, { categoryId: 'car' }));
    expect(suggest({ spent: yearly })).toMatchObject([{ key: 'cost:category:car:ILS', intervalMonths: 12, startMonth: '2027-03', amountMinor: 380_000n }]);
  });

  it('income: what they pay themselves, each regular payer, and the rest', () => {
    const r = suggest({ paidToYou: THREE.map((m) => paid(m, 8000)), received: THREE.flatMap((m) => [received(m, 5000, { customerId: 'employer' }), received(m, 700)]) });
    expect(r.map((s) => [s.key, s.kind, s.amountMinor, s.upToMinor, s.basedOn.kind])).toEqual([
      ['pay:ILS', 'PAY_YOURSELF', 800_000n, null, 'PAY_YOURSELF'],
      ['income:customer:employer:ILS', 'INCOME', 500_000n, null, 'CUSTOMER'],
      ['income:other:ILS', 'INCOME', 70_000n, null, 'RECEIVED'],
    ]);
  });

  it('income that changes is a range, from 0 when a month had none', () => {
    expect(suggest({ received: THREE.map((m, i) => received(m, [6000, 9500, 7000][i]!)) })).toMatchObject([{ amountMinor: 600_000n, upToMinor: 950_000n }]);
    expect(suggest({ received: ['2026-07', '2026-09', '2026-10', '2026-11'].map((m) => received(m, 6000)) })).toMatchObject([{ amountMinor: 0n, upToMinor: 600_000n }]);
    expect(suggest({ received: ['2026-07', '2026-08', '2026-09'].map((m) => received(m, 6000)) })).toEqual([]);
  });

  it('keeps currencies apart', () => {
    expect(suggest({ received: THREE.flatMap((m) => [received(m, 100), received(m, 50, { currency: 'USD' })]) }).map((s) => [s.currency, s.amountMinor])).toEqual([['ILS', 10_000n], ['USD', 5_000n]]);
  });
});

describe('when it falls (MUT-2462)', () => {
  it('monthly, every two months, once a year, and never after its end', () => {
    expect(['2026-12', '2027-01', '2027-02'].map((m) => dueIn(item({ startMonth: '2026-12', intervalMonths: 2 }), m))).toEqual([true, false, true]);
    expect(['2026-11', '2027-12'].map((m) => dueIn(item({ startMonth: '2026-12', intervalMonths: 12 }), m))).toEqual([false, true]);
    expect(nextDue(item({ startMonth: '2026-03', intervalMonths: 12 }), '2026-12')).toBe('2027-03');
    expect(nextDue(item({ startMonth: '2027-05' }), '2026-12')).toBe('2027-05');
    expect(nextDue(item({ startMonth: '2026-03', intervalMonths: 12, endMonth: '2027-02' }), '2026-12')).toBeNull();
  });
});

describe('what was logged for it (MUT-2462)', () => {
  const logged = (items: RegularFacts[], money: Partial<Parameters<typeof loggedFor>[1]>, month = '2026-12') => [...loggedFor(items, { spent: [], received: [], paidToYou: [], ...money }, month)].map(([at, v]) => [at, v?.minor ?? null]);

  it('one expense answers one item: the supplier’s first, then the nearest in the category', () => {
    const items = [item({ categoryId: 'home' }), item({ vendorId: 'landlord', categoryId: 'home' })];
    expect(logged(items, { spent: [spent('2026-12', 4200, { vendorId: 'landlord', categoryId: 'home' })] })).toEqual([[0, null], [1, 420_000n]]);
    expect(logged([item({ categoryId: 'home' })], { spent: [spent('2026-12', 4300, { categoryId: 'home' }), spent('2026-12', 4000, { categoryId: 'home' }), spent('2026-12', 90, { categoryId: 'home' })] })).toEqual([[0, 430_000n]]);
    expect(logged([item({ categoryId: 'home' })], { spent: [spent('2026-12', 90, { categoryId: 'home' })] })).toEqual([[0, null]]);
  });

  it('a yearly cost may be paid a month early; a two-monthly one is not answered twice by one expense', () => {
    const car = item({ categoryId: 'car', intervalMonths: 12, startMonth: '2027-01' });
    expect(logged([car], { spent: [spent('2026-12', 4200, { categoryId: 'car' })] }, '2027-01')).toEqual([[0, 420_000n]]);
    const water = item({ categoryId: 'water', intervalMonths: 2, startMonth: '2026-11' });
    const bill = { spent: [spent('2026-12', 4200, { categoryId: 'water' })] };
    expect([logged([water], bill, '2026-11'), logged([water], bill, '2027-01')]).toEqual([[[0, null]], [[0, null]]]);
  });

  it('a cost with neither supplier nor category takes exactly its amount', () => {
    expect(logged([item()], { spent: [spent('2026-12', 4199)] })).toEqual([[0, null]]);
    expect(logged([item()], { spent: [spent('2026-12', 4200)] })).toEqual([[0, 420_000n]]);
    expect(logged([item({ amountMinor: null })], { spent: [spent('2026-12', 4200)] })).toEqual([[0, null]]);
  });

  it('income: a payer’s own item, the rest, and what they paid themselves, each once', () => {
    const items = [item({ kind: 'INCOME' }), item({ kind: 'INCOME', customerId: 'employer' }), item({ kind: 'PAY_YOURSELF' }), item({ kind: 'INCOME' })];
    expect(logged(items, { received: [received('2026-12', 5000, { customerId: 'employer' }), received('2026-12', 300), received('2026-11', 999)], paidToYou: [paid('2026-12', 8000)] })).toEqual([[0, 30_000n], [1, 500_000n], [2, 800_000n], [3, null]]);
  });
});

describe('costs once a year, to tick (MUT-2462)', () => {
  it('follow the person’s time zone, with every language and never an amount', () => {
    const keys = (tz: string) => yearlyCostsFor(tz).map((c) => c.key);
    expect(keys('Asia/Jerusalem')).toEqual(['arnona', 'car', 'holidays', 'school']);
    expect(keys('Asia/Hebron')).toEqual(['property_tax', 'car', 'holidays', 'school']);
    expect(keys('Europe/Paris')).toEqual(['car', 'holidays', 'school']);
    for (const c of yearlyCostsFor('Asia/Jerusalem')) expect(Object.values(c.name).every((n) => n.length > 0)).toBe(true);
  });
});
