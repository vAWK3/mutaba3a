import { describe, expect, it } from 'vitest';
import type { BudgetLineRecord } from '../../repositories/ports.js';
import { summarizeExpenses } from '../../expenses/summary.js';
import { formatMoney } from '../../money.js';
import { fiscalMonths } from '../months.js';
import { categoryGlimpses, monthVsActual, type ReceivedRow, type SpentRow } from '../vs-actual.js';

const MONTHS = fiscalMonths(2027, 1);
const every = (minor: bigint) => Object.fromEntries(MONTHS.map((m) => [m, minor]));
let n = 0;
function line(over: Partial<BudgetLineRecord>): BudgetLineRecord {
  n += 1;
  return { id: `l${n}`, budgetId: 'b', organizationId: 'o', direction: 'OUT', name: null, currency: 'ILS', amounts: every(100n), categoryId: null, customerId: null, projectId: null, transferProfileId: null, source: 'TYPED', createdByUserId: 'u', createdByOffice: false, changedByUserId: null, changedByOffice: false, changedAt: null, endedFrom: null, version: 1, createdAt: new Date(n), updatedAt: new Date(n), deletedAt: null, ...over };
}
const spent = (over: Partial<SpentRow>): SpentRow => ({ currency: 'ILS', amountMinor: 10n, categoryId: null, projectId: null, ...over });
const received = (over: Partial<ReceivedRow>): ReceivedRow => ({ currency: 'ILS', amountMinor: 10n, customerId: null, projectId: null, ...over });
const run = (lines: BudgetLineRecord[], s: SpentRow[] = [], r: ReceivedRow[] = [], month = '2027-03') => monthVsActual({ lines, month, months: MONTHS, spent: s, received: r });

describe('a month’s budget against what happened (MUT-1517)', () => {
  it('matches by category and currency; what has no line is listed apart', () => {
    const fuel = line({ categoryId: 'fuel' });
    const result = run([fuel], [spent({ categoryId: 'fuel', amountMinor: 64n }), spent({ categoryId: 'fuel', currency: 'USD', amountMinor: 5n }), spent({ categoryId: 'rent', amountMinor: 7n })]);
    expect(result.lines).toMatchObject([{ group: 'everyMonth', budgetedMinor: 100n, actualMinor: 64n }]);
    expect(result.notBudgeted).toEqual([
      { direction: 'OUT', currency: 'ILS', categoryId: 'rent', customerId: null, totalMinor: 7n, count: 1 },
      { direction: 'OUT', currency: 'USD', categoryId: 'fuel', customerId: null, totalMinor: 5n, count: 1 },
    ]);
  });

  it('takes a supplier credit off spend and a refund off income, without counting them', () => {
    const result = run([line({ categoryId: 'fuel' })], [spent({ categoryId: 'fuel', amountMinor: 64n }), spent({ categoryId: 'fuel', amountMinor: -4n, credit: true })], [received({ amountMinor: 50n }), received({ amountMinor: -20n, refund: true })]);
    expect(result.lines[0]!.actualMinor).toBe(60n);
    expect(result.notBudgeted).toEqual([{ direction: 'IN', currency: 'ILS', categoryId: null, customerId: null, totalMinor: 30n, count: 1 }]);
  });

  it('gives a customer’s money to the customer’s line and the rest to the general one', () => {
    const diwan = line({ direction: 'IN', customerId: 'diwan' });
    const rest = line({ direction: 'IN' });
    const result = run([rest, diwan], [], [received({ customerId: 'diwan', amountMinor: 35n }), received({ customerId: 'other', amountMinor: 12n }), received({ amountMinor: 1n })]);
    expect(result.lines.map((l) => [l.line.id, l.actualMinor])).toEqual([[diwan.id, 35n], [rest.id, 13n]]);
  });

  it('gives a project’s spending to its own line when it has one', () => {
    const general = line({ categoryId: 'fuel' });
    const project = line({ categoryId: 'fuel', projectId: 'p' });
    const result = run([general, project], [spent({ categoryId: 'fuel', projectId: 'p', amountMinor: 3n }), spent({ categoryId: 'fuel', projectId: 'q', amountMinor: 4n })]);
    expect(result.lines.map((l) => l.actualMinor)).toEqual([4n, 3n]);
  });

  it('shows a yearly line only in its month, and spending outside it as not budgeted', () => {
    const insurance = line({ categoryId: 'ins', amounts: { '2027-01': 360n } });
    expect(run([insurance], [], [], '2027-01').lines).toMatchObject([{ group: 'someMonths' }]);
    const march = run([insurance], [spent({ categoryId: 'ins' })]);
    expect(march.lines).toEqual([]);
    expect(march.notBudgeted).toHaveLength(1);
  });

  it('gives a planned transfer to the owner’s You what they paid themselves, in both budgets, and no total (MUT-2452)', () => {
    const pay = line({ direction: 'TRANSFER', organizationId: 'studio', transferProfileId: 'you', amounts: every(900n) });
    const dollars = line({ direction: 'TRANSFER', organizationId: 'studio', transferProfileId: 'you', currency: 'USD' });
    const toShop = line({ direction: 'TRANSFER', organizationId: 'studio', transferProfileId: 'shop' });
    const row = { organizationId: 'studio', toProfileId: 'you', currency: 'ILS', amountMinor: 400n };
    const paid = { rows: [row, { ...row, amountMinor: 300n }, { ...row, organizationId: 'other' }, { ...row, toProfileId: 'partner' }], yous: new Set(['you']) };
    const result = monthVsActual({ lines: [pay, dollars, toShop], month: '2027-03', months: MONTHS, spent: [], received: [], paid });
    expect(result.lines.map((l) => [l.line.id, l.actualMinor])).toEqual([[pay.id, 700n], [dollars.id, 0n], [toShop.id, null]]);
    expect(result.totals).toEqual([]);
    expect(result.notBudgeted).toEqual([]);
  });

  it('never counts a transfer as income or cost, and matches nothing to it', () => {
    const result = run([line({ direction: 'TRANSFER', transferProfileId: 'mine', amounts: every(900n) }), line({ categoryId: 'fuel' })]);
    expect(result.lines.find((l) => l.group === 'transfers')).toMatchObject({ budgetedMinor: 900n, actualMinor: null });
    expect(result.totals).toEqual([{ currency: 'ILS', incomeBudgetedMinor: 0n, incomeActualMinor: 0n, expenseBudgetedMinor: 100n, expenseActualMinor: 0n }]);
  });

  it('keeps currencies apart in the totals, and an empty month is empty', () => {
    const result = run([line({ categoryId: 'a' }), line({ categoryId: 'b', currency: 'USD', amounts: every(31n) })]);
    expect(result.totals.map((t) => [t.currency, t.expenseBudgetedMinor])).toEqual([['ILS', 100n], ['USD', 31n]]);
    expect(run([])).toEqual({ lines: [], notBudgeted: [], totals: [] });
  });

  it('shows the whole category in the glimpse, project lines and loose project spending included', () => {
    const result = run([line({ categoryId: 'fuel', projectId: 'p' })], [spent({ categoryId: 'fuel', projectId: 'p', amountMinor: 3n }), spent({ categoryId: 'fuel', amountMinor: 4n }), spent({ categoryId: 'rent' })]);
    expect(categoryGlimpses(result)).toEqual([{ categoryId: 'fuel', currency: 'ILS', budgetedMinor: 100n, actualMinor: 7n }]);
  });

  it('places every row exactly once: the sums equal the expense summary’s, whatever the lines', () => {
    let seed = 7;
    const rand = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const cats = ['a', 'b', 'c', null];
    const projects = ['p', 'q', null];
    const currencies = ['ILS', 'USD', 'JOD'];
    for (let round = 0; round < 60; round += 1) {
      const lines = Array.from({ length: rand(9) }, () => line({ direction: rand(5) === 0 ? 'IN' : 'OUT', categoryId: cats[rand(4)]!, projectId: projects[rand(3)]!, currency: currencies[rand(3)]!, amounts: rand(3) === 0 ? { '2027-05': 5n } : every(BigInt(rand(5000))) }));
      const rows = Array.from({ length: rand(40) }, () => spent({ categoryId: cats[rand(4)]!, projectId: projects[rand(3)]!, currency: currencies[rand(3)]!, amountMinor: BigInt(rand(90000) - 500) }));
      const result = run(lines, rows);
      const sums = new Map<string, bigint>();
      const add = (key: string, minor: bigint) => sums.set(key, (sums.get(key) ?? 0n) + minor);
      for (const l of result.lines) if (l.line.direction === 'OUT') add(`${l.line.categoryId}|${l.line.currency}`, l.actualMinor!);
      for (const r of result.notBudgeted) add(`${r.categoryId}|${r.currency}`, r.totalMinor);
      for (const block of summarizeExpenses(rows.map((r) => ({ ...r, customerId: null }))))
        for (const c of block.byCategory) expect(formatMoney({ minor: sums.get(`${c.categoryId}|${block.currency}`) ?? 0n, currency: block.currency })).toBe(c.total);
    }
  });
});
