import { describe, expect, it } from 'vitest';
import { FORM_101_ATTACHMENTS, FORM_101_FIELDS, FORM_101_GROUPS, SENSITIVE_KEYS, type RuleContext } from '../fields.js';
import { applyDerived, isComplete, validate } from '../rules.js';
import type { Form101Data } from '../types.js';

/**
 * MUT-1901 AC 3: one case per mandatory-when, forbidden-when and attachment-required rule of Appendix A (brief §7),
 * table-driven from a complete form that each case changes.
 */
const IL_ID = '123456782';
const CHILD_ID = '000000018';
const YEAR = 2027;

const complete = (): Form101Data => ({
  employer: { name: 'Studio', address: 'Haifa', phone: '048000000', deductionsFileNumber: '912345678' },
  employee: { hasIlId: true, idNumber: IL_ID, lastName: 'Haddad', firstName: 'Samer', birthDate: '1990-04-01', street: 'Herzl', houseNumber: '5', city: 'Haifa', phone: '048123456', mobile: '0521234567', sex: 'M', maritalStatus: 'SINGLE', ilResident: true, kibbutzMember: 'NO' },
  income: { startDate: '2027-01-01', salaryType: 'MONTHLY' },
  otherIncome: { has: 'NO' },
  declaration: { accepted: true },
});
const ctx = (over: Partial<RuleContext> = {}): RuleContext => ({ taxYear: YEAR, attachments: new Set(['ID_CARD']), stage: 'lock', ...over });
const merge = (patch: (d: Form101Data) => void): Form101Data => {
  const d = complete();
  patch(d);
  return d;
};

describe('Form 101 rules: a complete form', () => {
  it('passes with nothing missing, forbidden, invalid or unattached', () => {
    const r = validate(complete(), ctx());
    expect(r).toEqual({ missing: [], forbidden: [], invalid: [], attachmentsMissing: [] });
    expect(isComplete(r)).toBe(true);
  });

  it('every mandatory field of an empty form is missing (part א filled from the profile counts too)', () => {
    const r = validate({}, ctx({ attachments: new Set() }));
    for (const key of ['employer.name', 'employer.deductionsFileNumber', 'employee.hasIlId', 'employee.lastName', 'employee.firstName', 'employee.birthDate', 'employee.street', 'employee.houseNumber', 'employee.city', 'employee.phone', 'employee.mobile', 'employee.sex', 'employee.maritalStatus', 'employee.kibbutzMember', 'income.startDate', 'income.kind', 'otherIncome.has', 'declaration.accepted']) expect(r.missing).toContain(key);
  });

  it('the declaration counts only when sending', () => {
    const d = merge((x) => delete x.declaration);
    expect(validate(d, ctx({ stage: 'fill' })).missing).not.toContain('declaration.accepted');
    expect(validate(d, ctx({ stage: 'lock' })).missing).toContain('declaration.accepted');
    expect(validate(merge((x) => (x.declaration = { accepted: false })), ctx()).invalid).toContain('declaration.accepted');
  });

  it('a field the table does not know is refused', () => {
    const d = merge((x) => Object.assign(x.employee!, { salary: 1 }));
    (d as Record<string, unknown>).extra = { a: 1 };
    expect(validate(d, ctx()).forbidden).toEqual(expect.arrayContaining(['employee.salary', 'extra']));
  });
});

type Case = { name: string; data: (d: Form101Data) => void; attachments?: string[]; expect: Partial<Record<'missing' | 'forbidden' | 'invalid' | 'attachmentsMissing', string[]>>; absent?: Partial<Record<'missing' | 'forbidden' | 'invalid' | 'attachmentsMissing', string[]>> };

const noId = (d: Form101Data) => Object.assign(d.employee!, { hasIlId: false, idNumber: undefined, passportNumber: 'AB12345', ilResident: undefined });
const married = (d: Form101Data) => {
  d.employee!.maritalStatus = 'MARRIED';
  d.spouse = { hasIlId: true, idNumber: CHILD_ID, lastName: 'Haddad', firstName: 'Rana', birthDate: '1991-02-02', incomeNone: true };
};

const CASES: Case[] = [
  // Part ב: ID versus passport.
  { name: 'ב: an ID holder needs the ID number', data: (d) => delete d.employee!.idNumber, expect: { missing: ['employee.idNumber'] } },
  { name: 'ב: an ID holder may not give a passport number', data: (d) => (d.employee!.passportNumber = 'AB12345'), expect: { forbidden: ['employee.passportNumber'] } },
  { name: 'ב: no ID → the passport number is mandatory', data: (d) => Object.assign(d.employee!, { hasIlId: false, idNumber: undefined, ilResident: undefined }), attachments: ['PASSPORT', 'STAY_PERMIT'], expect: { missing: ['employee.passportNumber'] } },
  { name: 'ב: no ID → the ID number is forbidden', data: (d) => Object.assign(d.employee!, { hasIlId: false, passportNumber: 'AB12345', ilResident: undefined }), attachments: ['PASSPORT', 'STAY_PERMIT'], expect: { forbidden: ['employee.idNumber'] } },
  { name: 'ב: the ID check digit', data: (d) => (d.employee!.idNumber = '123456789'), expect: { invalid: ['employee.idNumber'] } },
  { name: 'ב: an ID holder states residency', data: (d) => delete d.employee!.ilResident, expect: { missing: ['employee.ilResident'] } },
  { name: 'ב: a health fund member names the fund', data: (d) => (d.employee!.healthFundMember = true), expect: { missing: ['employee.healthFundName'] } },
  { name: 'ב: a non-member may not name a fund', data: (d) => Object.assign(d.employee!, { healthFundMember: false, healthFundName: 'Clalit' }), expect: { forbidden: ['employee.healthFundName'] } },
  { name: 'ב: marital status is one of five', data: (d) => ((d.employee as Record<string, unknown>).maritalStatus = 'ENGAGED'), expect: { invalid: ['employee.maritalStatus'] } },
  { name: 'ב: a date must be a calendar day', data: (d) => (d.employee!.birthDate = '1990-02-30'), expect: { invalid: ['employee.birthDate'] } },
  // Part ב attachments.
  { name: 'ב: an ID holder attaches the ID card with its supplement', data: () => {}, attachments: [], expect: { attachmentsMissing: ['ID_CARD'] } },
  { name: 'ב: no ID → passport and stay permit at every fill', data: (d) => noId(d), attachments: [], expect: { attachmentsMissing: ['PASSPORT', 'STAY_PERMIT'] }, absent: { attachmentsMissing: ['ID_CARD'] } },
  { name: 'ב: separated needs the assessor’s approval', data: (d) => (d.employee!.maritalStatus = 'SEPARATED'), expect: { attachmentsMissing: ['SEPARATION_APPROVAL'] } },
  { name: 'ב: separated with the approval passes', data: (d) => (d.employee!.maritalStatus = 'SEPARATED'), attachments: ['ID_CARD', 'SEPARATION_APPROVAL'], expect: {}, absent: { attachmentsMissing: ['SEPARATION_APPROVAL'] } },
  // Part ג: ID holders only; a started row needs name, ID and birth date.
  { name: 'ג: no ID → no children rows', data: (d) => (noId(d), (d.children = [{ name: 'Lina' }])), attachments: ['PASSPORT', 'STAY_PERMIT'], expect: { forbidden: ['children', 'children[0].name'] } },
  { name: 'ג: a started row needs name, ID and birth date', data: (d) => (d.children = [{ name: 'Lina' }]), expect: { missing: ['children[0].idNumber', 'children[0].birthDate'] } },
  { name: 'ג: custody only once name, ID and birth date are in', data: (d) => (d.children = [{ name: 'Lina', inCustody: true }]), expect: { forbidden: ['children[0].inCustody'] } },
  { name: 'ג: child allowance only once custody is answered', data: (d) => (d.children = [{ name: 'Lina', idNumber: CHILD_ID, birthDate: '2015-05-05', childAllowance: true }]), expect: { forbidden: ['children[0].childAllowance'] } },
  { name: 'ג: a child 19 or older in the tax year is not a part-ג child', data: (d) => (d.children = [{ name: 'Old', idNumber: CHILD_ID, birthDate: `${YEAR - 19}-12-31` }]), expect: { invalid: ['children[0].birthDate'] } },
  { name: 'ג: a child turning 18 in the tax year is', data: (d) => (d.children = [{ name: 'Teen', idNumber: CHILD_ID, birthDate: `${YEAR - 18}-01-01`, inCustody: true, childAllowance: false }]), expect: {}, absent: { invalid: ['children[0].birthDate'] } },
  // Part ד.
  { name: 'ד: at least one income type', data: (d) => delete d.income!.salaryType, expect: { missing: ['income.kind'] } },
  { name: 'ד: pension alone is an income type', data: (d) => Object.assign(d.income!, { salaryType: undefined, pension: true }), expect: {}, absent: { missing: ['income.kind'] } },
  { name: 'ד: a pension left unticked does not count', data: (d) => Object.assign(d.income!, { salaryType: undefined, pension: false }), expect: { missing: ['income.kind'] } },
  // Part ה.
  { name: 'ה: other income named needs its types and where the credit points go', data: (d) => (d.otherIncome = { has: 'YES' }), expect: { missing: ['otherIncome.types', 'otherIncome.creditPoints'] } },
  { name: 'ה: "no other income" forbids every other-income tick', data: (d) => (d.otherIncome = { has: 'NO', types: ['PENSION'], creditPoints: 'HERE', noProvidentFundFromOther: true }), expect: { forbidden: ['otherIncome.types', 'otherIncome.creditPoints', 'otherIncome.noProvidentFundFromOther'] } },
  { name: 'ה: an employee with no ID has other income, forced', data: (d) => noId(d), attachments: ['PASSPORT', 'STAY_PERMIT'], expect: { invalid: ['otherIncome.has'] } },
  { name: 'ה: other income sends the employee to tax coordination', data: (d) => (d.otherIncome = { has: 'YES', types: ['MONTHLY'], creditPoints: 'OTHER_INCOME' }), expect: { missing: ['taxCoordination.kind'] } },
  // Part ו: married only.
  { name: 'ו: married → the spouse’s details', data: (d) => (d.employee!.maritalStatus = 'MARRIED'), expect: { missing: ['spouse.hasIlId', 'spouse.lastName', 'spouse.firstName', 'spouse.birthDate', 'spouse.income'] } },
  { name: 'ו: not married → no spouse', data: (d) => (d.spouse = { lastName: 'X' }), expect: { forbidden: ['spouse.lastName'] } },
  { name: 'ו: a spouse with an ID gives it, not a passport', data: (d) => (married(d), (d.spouse!.passportNumber = 'AB12345')), expect: { forbidden: ['spouse.passportNumber'] } },
  { name: 'ו: a spouse without an ID gives a passport', data: (d) => (married(d), Object.assign(d.spouse!, { hasIlId: false, idNumber: undefined })), expect: { missing: ['spouse.passportNumber'] } },
  { name: 'ו: "no income" forbids the income types', data: (d) => (married(d), (d.spouse!.incomeTypes = ['OTHER'])), expect: { forbidden: ['spouse.incomeTypes'] } },
  // Part ח: ID holders only, and each item's own details and documents.
  { name: 'ח: no ID → no reliefs', data: (d) => (noId(d), (d.otherIncome = { has: 'YES', types: ['MONTHLY'], creditPoints: 'HERE' }), (d.taxCoordination = { kind: 'ASSESSOR_APPROVED' }), (d.reliefs = { r2Disabled: true })), attachments: ['PASSPORT', 'STAY_PERMIT', 'COORDINATION_APPROVAL'], expect: { forbidden: ['reliefs.r2Disabled'] }, absent: { attachmentsMissing: ['DISABILITY_CERTIFICATE'] } },
  { name: 'ח 1: not a resident → item 1 forbidden', data: (d) => ((d.employee!.ilResident = false), (d.reliefs = { r1Resident: true })), expect: { forbidden: ['reliefs.r1Resident'] } },
  { name: 'ח 2: disabled → the certificate', data: (d) => (d.reliefs = { r2Disabled: true }), expect: { attachmentsMissing: ['DISABILITY_CERTIFICATE'] } },
  { name: 'ח 2א: only with item 2', data: (d) => (d.reliefs = { r2bDisabilityCompensation: true }), expect: { forbidden: ['reliefs.r2bDisabilityCompensation'] } },
  { name: 'ח 2א: with item 2 → its proof', data: (d) => (d.reliefs = { r2Disabled: true, r2bDisabilityCompensation: true }), attachments: ['ID_CARD', 'DISABILITY_CERTIFICATE'], expect: { attachmentsMissing: ['DISABILITY_COMPENSATION'] } },
  { name: 'ח 3: a qualifying locality needs its name, date and form 1312א', data: (d) => (d.reliefs = { r3Locality: true }), expect: { missing: ['reliefs.r3LocalityName', 'reliefs.r3From'], attachmentsMissing: ['LOCALITY_FORM_1312A'] } },
  { name: 'ח 3: locality details without the tick are forbidden', data: (d) => (d.reliefs = { r3LocalityName: 'Sderot' }), expect: { forbidden: ['reliefs.r3LocalityName'] } },
  { name: 'ח 4: a new immigrant needs the date and the certificate', data: (d) => (d.reliefs = { r4Immigrant: true }), expect: { missing: ['reliefs.r4From'], attachmentsMissing: ['IMMIGRANT_CERTIFICATE'] } },
  { name: 'ח 4: "no income until" only for an immigrant', data: (d) => (d.reliefs = { r4NoIncomeUntil: '2027-03-01' }), expect: { forbidden: ['reliefs.r4NoIncomeUntil'] } },
  { name: 'ח 5: only for a married employee', data: (d) => (d.reliefs = { r5SpouseNoIncome: true }), expect: { forbidden: ['reliefs.r5SpouseNoIncome'] } },
  { name: 'ח 5: a disabled spouse → the certificate', data: (d) => (married(d), (d.reliefs = { r5SpouseNoIncome: true, r5SpouseDisabled: true })), expect: { attachmentsMissing: ['SPOUSE_DISABILITY_CERTIFICATE'] } },
  { name: 'ח 7/8: children reliefs force the counts by age', data: (d) => (d.reliefs = { r7ChildrenInCustody: true }), expect: { missing: ['reliefs.childCounts'] } },
  { name: 'ח 7/8: counts without items 7 or 8 are forbidden', data: (d) => (d.reliefs = { childCounts: { age1to5: 1 } }), expect: { forbidden: ['reliefs.childCounts.age1to5'] } },
  { name: 'ח 9: single parent needs item 7 or 8', data: (d) => (d.reliefs = { r9SingleParent: true }), expect: { forbidden: ['reliefs.r9SingleParent'] } },
  { name: 'ח 10: children not in custody → the judgments', data: (d) => (d.reliefs = { r10ChildrenNotInCustody: true }), expect: { attachmentsMissing: ['CUSTODY_JUDGMENT', 'MAINTENANCE_JUDGMENT'] } },
  { name: 'ח 11: disabled children → this year’s allowance', data: (d) => (d.reliefs = { r11DisabledChildren: true }), expect: { attachmentsMissing: ['CHILD_DISABILITY_ALLOWANCE'] } },
  { name: 'ח 12: alimony → the judgment', data: (d) => (d.reliefs = { r12Alimony: true }), expect: { attachmentsMissing: ['ALIMONY_JUDGMENT'] } },
  { name: 'ח 14: a released soldier gives the dates and the certificate', data: (d) => (d.reliefs = { r14Soldier: true }), expect: { missing: ['reliefs.r14ServiceStart', 'reliefs.r14ServiceEnd'], attachmentsMissing: ['DISCHARGE_CERTIFICATE'] } },
  { name: 'ח 14: service dates without the tick are forbidden', data: (d) => (d.reliefs = { r14ServiceStart: '2020-01-01' }), expect: { forbidden: ['reliefs.r14ServiceStart'] } },
  { name: 'ח 15: a degree → form 119', data: (d) => (d.reliefs = { r15Degree: true }), expect: { attachmentsMissing: ['FORM_119'] } },
  { name: 'ח 16: reserve service → the days and the eligibility', data: (d) => (d.reliefs = { r16Reserve: true }), expect: { missing: ['reliefs.r16ReserveDays'], attachmentsMissing: ['RESERVE_ELIGIBILITY'] } },
  { name: 'ח 16: reserve days without the tick are forbidden', data: (d) => (d.reliefs = { r16ReserveDays: 10 }), expect: { forbidden: ['reliefs.r16ReserveDays'] } },
  // Part ט.
  { name: 'ט: no income until starting → the proof', data: (d) => (d.taxCoordination = { kind: 'NO_INCOME_UNTIL_START' }), expect: { attachmentsMissing: ['NO_INCOME_PROOF'] } },
  { name: 'ט: other salary needs lines', data: (d) => (d.taxCoordination = { kind: 'OTHER_SALARY' }), expect: { missing: ['taxCoordination.lines'] } },
  {
    name: 'ט: every other-salary line is complete and has its payslip',
    data: (d) => (d.taxCoordination = { kind: 'OTHER_SALARY', lines: [{ payerName: 'Other Ltd' }, { payerName: 'Third', payerAddress: 'Acre', deductionsFileNumber: '1', incomeType: 'WORK', monthlyIncome: 4000, taxWithheld: 0 }] }),
    attachments: ['ID_CARD', 'PAYSLIP:1'],
    expect: { missing: ['taxCoordination.lines[0].payerAddress', 'taxCoordination.lines[0].deductionsFileNumber', 'taxCoordination.lines[0].incomeType', 'taxCoordination.lines[0].monthlyIncome', 'taxCoordination.lines[0].taxWithheld'], attachmentsMissing: ['PAYSLIP:0'] },
    absent: { attachmentsMissing: ['PAYSLIP:1'], missing: ['taxCoordination.lines[1].payerAddress'] },
  },
  { name: 'ט: lines only for other salary', data: (d) => (d.taxCoordination = { kind: 'ASSESSOR_APPROVED', lines: [{ payerName: 'X' }] }), attachments: ['ID_CARD', 'COORDINATION_APPROVAL'], expect: { forbidden: ['taxCoordination.lines', 'taxCoordination.lines[0].payerName'] } },
  { name: 'ט: the assessor’s approval → attached', data: (d) => (d.taxCoordination = { kind: 'ASSESSOR_APPROVED' }), expect: { attachmentsMissing: ['COORDINATION_APPROVAL'] } },
  { name: 'ט: one kind only', data: (d) => ((d.taxCoordination as Record<string, unknown>) = { kind: ['OTHER_SALARY', 'ASSESSOR_APPROVED'] }), expect: { invalid: ['taxCoordination.kind'] } },
];

describe('Form 101 rules: Appendix A, one case per rule', () => {
  it.each(CASES)('$name', (c) => {
    const r = validate(merge(c.data), ctx(c.attachments ? { attachments: new Set(c.attachments) } : {}));
    for (const [list, keys] of Object.entries(c.expect)) expect(r[list as keyof typeof r]).toEqual(expect.arrayContaining(keys));
    for (const [list, keys] of Object.entries(c.absent ?? {})) for (const key of keys) expect(r[list as keyof typeof r]).not.toContain(key);
  });
});

describe('Form 101 rules: derived fields', () => {
  it('part ח item 1 follows part ב residency and is dropped otherwise', () => {
    expect(applyDerived(complete()).reliefs?.r1Resident).toBe(true);
    expect(applyDerived(merge((d) => ((d.employee!.ilResident = false), (d.reliefs = { r1Resident: true })))).reliefs?.r1Resident).toBeUndefined();
  });
});

describe('Form 101 field table', () => {
  it('has one row per key, only known parts, and every Q4 row marked for the F101-TABLE check', () => {
    const keys = FORM_101_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(FORM_101_FIELDS.filter((f) => f.verify === 'Q4').map((f) => f.key)).toEqual(expect.arrayContaining(['employee.phone', 'employee.mobile', 'reliefs.r12Alimony', 'reliefs.r13Age16to18', 'reliefs.r14Soldier']));
    expect(FORM_101_GROUPS.every((g) => g.anyOf.every((k) => keys.includes(k)))).toBe(true);
    expect(new Set(FORM_101_ATTACHMENTS.map((a) => a.kind)).size).toBe(FORM_101_ATTACHMENTS.length);
  });

  it('seals every ID, name, date of birth, address and contact field', () => {
    expect(SENSITIVE_KEYS).toEqual(expect.arrayContaining(['employee.idNumber', 'employee.passportNumber', 'employee.lastName', 'employee.birthDate', 'employee.street', 'employee.mobile', 'employee.email', 'children[].idNumber', 'children[].name', 'spouse.idNumber', 'spouse.firstName']));
    expect(SENSITIVE_KEYS).not.toContain('employee.maritalStatus');
  });
});
