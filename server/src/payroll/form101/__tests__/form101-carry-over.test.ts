import { describe, expect, it } from 'vitest';
import { carryOver } from '../carry-over.js';
import type { Form101Data } from '../types.js';

/** MUT-1901 AC 4 (rule ב.2.ב): what a new year's form carries, with the 18/19 boundary by tax year. */
const previous = (): Form101Data => ({
  employer: { name: 'Studio', address: 'Haifa', phone: '048000000', deductionsFileNumber: '912345678' },
  employee: { hasIlId: true, idNumber: '123456782', lastName: 'Haddad', firstName: 'Samer', birthDate: '1990-04-01', street: 'Herzl', houseNumber: '5', city: 'Haifa', phone: '048123456', mobile: '0521234567', email: 's@studio.ps', sex: 'M', maritalStatus: 'MARRIED', ilResident: true, kibbutzMember: 'NO', healthFundMember: true, healthFundName: 'Clalit' },
  children: [
    { name: 'Eighteen', idNumber: '000000018', birthDate: '2010-12-31', inCustody: true, childAllowance: true },
    { name: 'Nineteen', idNumber: '000000026', birthDate: '2009-01-01', inCustody: true, childAllowance: false },
    { name: 'Baby', idNumber: '000000034', birthDate: '2027-06-01', inCustody: false },
  ],
  income: { startDate: '2020-01-01', salaryType: 'MONTHLY' },
  otherIncome: { has: 'NO' },
  spouse: { hasIlId: true, idNumber: '000000042', lastName: 'Haddad', firstName: 'Rana', birthDate: '1991-02-02', aliyahDate: '2000-01-01', incomeNone: false, incomeTypes: ['WORK_PENSION_BUSINESS'] },
  reliefs: { r1Resident: true, r7ChildrenInCustody: true, childCounts: { age6to17: 1 } },
  taxCoordination: { kind: 'ASSESSOR_APPROVED' },
  declaration: { accepted: true },
});

describe('Form 101 carry-over', () => {
  it('part ב: every field', () => {
    const { data, carried } = carryOver(previous(), 2028);
    expect(data.employee).toEqual(previous().employee);
    expect(carried).toEqual(['B', 'C', 'F']);
  });

  it('part ג: children under 19 in the new tax year only, name, ID and birth date only (18 kept, 19 dropped)', () => {
    const { data } = carryOver(previous(), 2028);
    expect(data.children).toEqual([
      { name: 'Eighteen', idNumber: '000000018', birthDate: '2010-12-31' },
      { name: 'Baby', idNumber: '000000034', birthDate: '2027-06-01' },
    ]);
  });

  it('part ג: the boundary moves with the tax year', () => {
    expect(carryOver(previous(), 2027).data.children?.map((c) => c.name)).toEqual(['Eighteen', 'Nineteen', 'Baby']);
    expect(carryOver(previous(), 2029).data.children?.map((c) => c.name)).toEqual(['Baby']);
    // A child born after the new year is not carried into an earlier one.
    expect(carryOver(previous(), 2026).data.children?.map((c) => c.name)).toEqual(['Eighteen', 'Nineteen']);
  });

  it('part ו: the spouse’s ID, names, birth and aliyah dates only, never the income', () => {
    const { data } = carryOver(previous(), 2028);
    expect(data.spouse).toEqual({ hasIlId: true, idNumber: '000000042', lastName: 'Haddad', firstName: 'Rana', birthDate: '1991-02-02', aliyahDate: '2000-01-01' });
  });

  it('parts א, ד, ה, ח, ט, י are never carried', () => {
    const { data } = carryOver(previous(), 2028);
    expect(Object.keys(data).sort()).toEqual(['children', 'employee', 'spouse']);
  });

  it('carries nothing from an empty form, and names only the parts that arrived', () => {
    expect(carryOver({}, 2028)).toEqual({ data: {}, carried: [] });
    expect(carryOver({ employee: { firstName: 'A' }, children: [{ name: 'Old', idNumber: '000000018', birthDate: '2000-01-01' }] }, 2028).carried).toEqual(['B']);
  });

  it('never shares objects with the previous form', () => {
    const before = previous();
    const { data } = carryOver(before, 2028);
    data.employee!.firstName = 'Changed';
    expect(before.employee!.firstName).toBe('Samer');
  });
});
