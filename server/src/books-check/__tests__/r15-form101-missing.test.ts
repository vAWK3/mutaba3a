import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../../dates.js';
import { form101MissingOf, r15Findings } from '../rules/r15-form101-missing.js';

/** MUT-1903 AC 7 (R15): an employee working this tax year with no accepted Form 101; from the year's start or their start day. */
const TODAY = '2027-03-10' as IsoDate;
const e = (id: string, startOn: string, endOn: string | null = null) => ({ id, firstName: 'Lina', lastName: id, startOn, endOn });

describe('R15: missing Form 101', () => {
  it('names employees working this year with no accepted form, from the later of the year’s start and their start day', () => {
    const missing = form101MissingOf([e('a', '2020-01-01'), e('b', '2027-02-15'), e('c', '2027-04-01'), e('d', '2018-01-01', '2026-12-31'), e('f', '2018-01-01', '2027-01-31'), e('g', '2019-01-01')], [{ employeeId: 'g', taxYear: 2027 }, { employeeId: 'a', taxYear: 2026 }], TODAY);
    expect(missing.map((m) => [m.employeeId, m.from, m.taxYear])).toEqual([['a', '2027-01-01', 2027], ['b', '2027-02-15', 2027], ['f', '2027-01-01', 2027]]);
  });

  it('one SUGGESTED finding per employee and year that opens their Form 101', () => {
    expect(r15Findings([{ employeeId: 'a', firstName: 'Lina', lastName: 'K', taxYear: 2027, from: '2027-01-01' as IsoDate }])).toEqual([
      { rule: 'R15', confidence: 'SUGGESTED', subjectKey: 'R15:e:a:2027', subjectOn: '2027-01-01', refs: { receiptIds: [], expenseIds: [], candidates: [] }, action: 'OPEN_FORM_101', actionArgs: { employeeId: 'a', taxYear: 2027, firstName: 'Lina', lastName: 'K' } },
    ]);
  });
});
