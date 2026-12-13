import type { CarryOverPart, Form101AttachmentKind, Form101Data, Form101Part } from './types.js';
import { COORDINATION_INCOME_TYPES, CREDIT_POINTS_WHERE, KIBBUTZ_MEMBERSHIP, MARITAL_STATUSES, OTHER_INCOME_TYPES, SALARY_TYPES, SEXES, SPOUSE_INCOME_TYPES, TAX_COORDINATION_KINDS, YES_NO } from './types.js';

/**
 * MUT-1901 (ADR "Electronic Form 101"): Appendix A of the Tax Authority's 2026 rules (ref 2026-000058) as one data table.
 * `rules.ts` reads it and nothing else; the system spec document (MUT-1887's last criterion) is generated from it; a
 * rules update is a diff here plus a new FORM_101_RULES_VERSION. No scattered ifs: every condition is a named predicate
 * below, used by the rows that need it.
 *
 * Keys are paths into `Form101Data`; `[]` marks a repeated part (children, part-ט lines), checked row by row.
 * `verify: 'Q4'` marks what was read from a flattened table (brief §7, Q4): the F101-TABLE check compares those rows
 * with the printed Appendix A first.
 */

export interface RuleContext {
  /** The form's tax year (children's ages, the year a form is for). */
  taxYear: number;
  /** The attachment kinds present on this version (a per-row kind as `KIND:<row>`), reused files included. */
  attachments: ReadonlySet<string>;
  /** `lock`: the employee is sending; the declaration tick (part י) counts. `fill` (default) leaves it out. */
  stage?: 'fill' | 'lock';
}

export type Predicate = ((data: Form101Data, ctx: RuleContext, row: number) => boolean) & {
  /** Hebrew wording of a built condition, for the generated spec document (MUT-1906). */
  desc?: string;
};

export type FieldType = 'boolean' | 'text' | 'date' | 'il-id' | 'passport' | 'email' | 'phone' | 'count' | 'amount' | 'enum' | 'enum[]' | 'rows';

export interface FieldSpec {
  part: Form101Part;
  key: string;
  /** The form's own label (Hebrew), for the generated spec document. */
  he: string;
  type: FieldType;
  /** `mandatory`: always; `conditional`: when `mandatoryWhen`; `optional`: never required. */
  presence: 'mandatory' | 'conditional' | 'optional';
  mandatoryWhen?: Predicate;
  /** "אין לאפשר": the field may not be filled (the client hides it; the server refuses it). */
  forbiddenWhen?: Predicate;
  values?: readonly string[];
  /** The one value allowed while `when` holds (part ה for an employee without an ID, the declaration tick). */
  only?: { when: Predicate; value: string | boolean };
  /** Filled by the system from another field or the profile, never typed by the employee. */
  derivedFrom?: string;
  /** Checked only when the employee sends (part י). */
  atLock?: boolean;
  /** Carried into next year's draft (rule ב.2.ב), confirmed per part. */
  carry?: CarryOverPart;
  /** Personal data: sealed field by field at rest (ADR-396), never logged. */
  sensitive?: boolean;
  verify?: 'Q4';
  /** A child's birth date: under 19 in the tax year (taxYear − birth year ≤ 18) and not after the year's end. */
  under19InYear?: boolean;
}

/** "At least one of" (part ד's income type, part ו's spouse income, part ח's child counts). */
export interface GroupSpec {
  part: Form101Part;
  key: string;
  he: string;
  anyOf: readonly string[];
  when?: Predicate;
  verify?: 'Q4';
}

export interface AttachmentSpec {
  part: Form101Part;
  kind: Form101AttachmentKind;
  he: string;
  when: Predicate;
  /** Per row of this repeated part (`KIND:<row>`). */
  perRowOf?: 'taxCoordination.lines';
  verify?: 'Q4';
}

// ---- named predicates -----------------------------------------------------------------------------------------------

const hasIlId: Predicate = (d) => d.employee?.hasIlId === true;
const noIlId: Predicate = (d) => d.employee?.hasIlId === false;
const married: Predicate = (d) => d.employee?.maritalStatus === 'MARRIED';
const notMarried: Predicate = (d) => d.employee?.maritalStatus !== 'MARRIED';
const separated: Predicate = (d) => d.employee?.maritalStatus === 'SEPARATED';
const healthFund: Predicate = (d) => d.employee?.healthFundMember === true;
const notHealthFund: Predicate = (d) => d.employee?.healthFundMember !== true;

const child = (d: Form101Data, row: number) => d.children?.[row] ?? {};
const filled = (v: unknown) => v !== undefined && v !== null && v !== '';
const childRowStarted: Predicate = (d, _c, row) => Object.values(child(d, row)).some(filled);
const childCoreMissing: Predicate = (d, _c, row) => {
  const c = child(d, row);
  return !(filled(c.name) && filled(c.idNumber) && filled(c.birthDate));
};
const childCustodyUnset: Predicate = (d, c, row) => childCoreMissing(d, c, row) || child(d, row).inCustody === undefined;

const otherIncomeYes: Predicate = (d) => d.otherIncome?.has === 'YES';
const otherIncomeNotYes: Predicate = (d) => d.otherIncome?.has !== 'YES';

const spouseHasIlId: Predicate = (d) => married(d, {} as RuleContext, 0) && d.spouse?.hasIlId === true;
const spouseNoIlId: Predicate = (d) => married(d, {} as RuleContext, 0) && d.spouse?.hasIlId === false;
const spouseIdForbidden: Predicate = (d) => notMarried(d, {} as RuleContext, 0) || d.spouse?.hasIlId === false;
const spousePassportForbidden: Predicate = (d) => notMarried(d, {} as RuleContext, 0) || d.spouse?.hasIlId === true;
const spouseIncomeTypesForbidden: Predicate = (d) => notMarried(d, {} as RuleContext, 0) || d.spouse?.incomeNone === true;

const described = (desc: string, fn: (...a: Parameters<Predicate>) => boolean): Predicate => Object.assign(fn, { desc });
const relief = (key: keyof NonNullable<Form101Data['reliefs']>): Predicate => described(`סעיף ${key} מסומן`, (d) => d.reliefs?.[key] === true);
const noRelief = (key: keyof NonNullable<Form101Data['reliefs']>): Predicate => described(`אין תעודת זהות ישראלית או שסעיף ${key} אינו מסומן`, (d) => noIlId(d, {} as RuleContext, 0) || d.reliefs?.[key] !== true);
const notResident: Predicate = (d) => noIlId(d, {} as RuleContext, 0) || d.employee?.ilResident === false;
const childReliefs: Predicate = (d) => d.reliefs?.r7ChildrenInCustody === true || d.reliefs?.r8Children === true;
const noChildReliefs: Predicate = (d) => noIlId(d, {} as RuleContext, 0) || !childReliefs(d, {} as RuleContext, 0);
const r5Forbidden: Predicate = (d) => noIlId(d, {} as RuleContext, 0) || notMarried(d, {} as RuleContext, 0);
const spouseDisabled: Predicate = (d) => d.reliefs?.r5SpouseNoIncome === true && d.reliefs?.r5SpouseDisabled === true;

const coordination = (kind: (typeof TAX_COORDINATION_KINDS)[number]): Predicate => described(`תיאום מס: ${kind}`, (d) => d.taxCoordination?.kind === kind);
const notCoordination = (kind: (typeof TAX_COORDINATION_KINDS)[number]): Predicate => described(`תיאום מס אינו ${kind}`, (d) => d.taxCoordination?.kind !== kind);
const both = (a: Predicate, b: Predicate): Predicate => described(`${a.desc ?? a.name} וגם ${b.desc ?? b.name}`, (d, c, r) => a(d, c, r) && b(d, c, r));

const always: Predicate = () => true;

// ---- the table ------------------------------------------------------------------------------------------------------

const B = (key: string, he: string, type: FieldType, more: Partial<FieldSpec> = {}): FieldSpec => ({ part: 'B', key: `employee.${key}`, he, type, presence: 'mandatory', carry: 'B', ...more });
const C = (key: string, he: string, type: FieldType, more: Partial<FieldSpec>): FieldSpec => ({ part: 'C', key: `children[].${key}`, he, type, presence: 'optional', forbiddenWhen: noIlId, ...more });
const F = (key: string, he: string, type: FieldType, more: Partial<FieldSpec> = {}): FieldSpec => ({ part: 'F', key: `spouse.${key}`, he, type, presence: 'conditional', mandatoryWhen: married, forbiddenWhen: notMarried, ...more });
const H = (key: string, he: string, type: FieldType, more: Partial<FieldSpec> = {}): FieldSpec => ({ part: 'H', key: `reliefs.${key}`, he, type, presence: 'optional', forbiddenWhen: noIlId, ...more });
const I = (key: string, he: string, type: FieldType): FieldSpec => ({ part: 'I', key: `taxCoordination.lines[].${key}`, he, type, presence: 'conditional', mandatoryWhen: coordination('OTHER_SALARY'), forbiddenWhen: notCoordination('OTHER_SALARY') });

export const FORM_101_FIELDS: readonly FieldSpec[] = [
  // Part א: the employer, filled from the business profile.
  { part: 'A', key: 'employer.name', he: 'שם המעסיק', type: 'text', presence: 'mandatory', derivedFrom: 'profile' },
  { part: 'A', key: 'employer.address', he: 'כתובת המעסיק', type: 'text', presence: 'mandatory', derivedFrom: 'profile' },
  { part: 'A', key: 'employer.phone', he: 'טלפון המעסיק', type: 'phone', presence: 'mandatory', derivedFrom: 'profile' },
  { part: 'A', key: 'employer.deductionsFileNumber', he: 'מספר תיק ניכויים', type: 'text', presence: 'mandatory', derivedFrom: 'profile' },

  // Part ב: the employee.
  B('hasIlId', 'בעל/ת תעודת זהות ישראלית', 'boolean'),
  B('idNumber', 'מספר זהות', 'il-id', { presence: 'conditional', mandatoryWhen: hasIlId, forbiddenWhen: noIlId, sensitive: true }),
  B('passportNumber', 'מספר דרכון', 'passport', { presence: 'conditional', mandatoryWhen: noIlId, forbiddenWhen: hasIlId, sensitive: true }),
  B('lastName', 'שם משפחה', 'text', { sensitive: true }),
  B('firstName', 'שם פרטי', 'text', { sensitive: true }),
  B('birthDate', 'תאריך לידה', 'date', { sensitive: true }),
  B('aliyahDate', 'תאריך עלייה', 'date', { presence: 'optional', sensitive: true }),
  B('street', 'רחוב', 'text', { sensitive: true }),
  B('houseNumber', 'מספר בית', 'text', { sensitive: true }),
  B('city', 'עיר/ישוב', 'text', { sensitive: true }),
  B('postcode', 'מיקוד', 'text', { presence: 'optional', sensitive: true }),
  B('phone', 'טלפון', 'phone', { sensitive: true, verify: 'Q4' }),
  B('mobile', 'טלפון נייד', 'phone', { sensitive: true, verify: 'Q4' }),
  B('email', 'דואר אלקטרוני', 'email', { presence: 'optional', sensitive: true }),
  B('sex', 'מין', 'enum', { values: SEXES }),
  B('maritalStatus', 'מצב משפחתי', 'enum', { values: MARITAL_STATUSES }),
  B('ilResident', 'תושב/ת ישראל', 'boolean', { presence: 'conditional', mandatoryWhen: hasIlId }),
  B('kibbutzMember', 'חבר/ת קיבוץ או מושב שיתופי', 'enum', { values: KIBBUTZ_MEMBERSHIP }),
  B('healthFundMember', 'חבר/ה בקופת חולים', 'boolean', { presence: 'optional' }),
  B('healthFundName', 'שם קופת החולים', 'text', { presence: 'conditional', mandatoryWhen: healthFund, forbiddenWhen: notHealthFund }),

  // Part ג: children under 19 in the tax year (holders of an Israeli ID only).
  { part: 'C', key: 'children', he: 'פרטים על ילדיי שטרם מלאו להם 19 שנה בשנת המס', type: 'rows', presence: 'optional', forbiddenWhen: noIlId },
  C('name', 'שם הילד/ה', 'text', { presence: 'conditional', mandatoryWhen: childRowStarted, carry: 'C', sensitive: true }),
  C('idNumber', 'מספר זהות הילד/ה', 'il-id', { presence: 'conditional', mandatoryWhen: childRowStarted, carry: 'C', sensitive: true }),
  C('birthDate', 'תאריך לידה', 'date', { presence: 'conditional', mandatoryWhen: childRowStarted, carry: 'C', sensitive: true, under19InYear: true }),
  C('inCustody', 'הילד/ה בחזקתי', 'boolean', { forbiddenWhen: described('אין תעודת זהות ישראלית או שחסרים שם, מספר זהות או תאריך לידה של הילד/ה', (d, c, r) => noIlId(d, c, r) || childCoreMissing(d, c, r)) }),
  C('childAllowance', 'מקבל/ת קצבת ילדים מביטוח לאומי', 'boolean', { forbiddenWhen: described('אין תעודת זהות ישראלית או שלא נקבע אם הילד/ה בחזקתו', (d, c, r) => noIlId(d, c, r) || childCustodyUnset(d, c, r)) }),

  // Part ד: income from this employer.
  { part: 'D', key: 'income.startDate', he: 'תאריך תחילת העבודה בשנת המס', type: 'date', presence: 'mandatory' },
  { part: 'D', key: 'income.salaryType', he: 'משכורת חודש / נוספת / חלקית / שכר עבודה (עובד יומי)', type: 'enum', presence: 'optional', values: SALARY_TYPES },
  { part: 'D', key: 'income.pension', he: 'קצבה', type: 'boolean', presence: 'optional' },
  { part: 'D', key: 'income.scholarship', he: 'מלגה', type: 'boolean', presence: 'optional' },

  // Part ה: other income.
  { part: 'E', key: 'otherIncome.has', he: 'יש לי / אין לי הכנסות אחרות', type: 'enum', presence: 'mandatory', values: YES_NO, only: { when: noIlId, value: 'YES' } },
  { part: 'E', key: 'otherIncome.types', he: 'סוגי ההכנסות האחרות', type: 'enum[]', presence: 'conditional', mandatoryWhen: otherIncomeYes, forbiddenWhen: otherIncomeNotYes, values: OTHER_INCOME_TYPES },
  { part: 'E', key: 'otherIncome.creditPoints', he: 'נקודות זיכוי ומדרגות מס כנגד הכנסה זו / בהכנסה אחרת', type: 'enum', presence: 'conditional', mandatoryWhen: otherIncomeYes, forbiddenWhen: otherIncomeNotYes, values: CREDIT_POINTS_WHERE },
  { part: 'E', key: 'otherIncome.noProvidentFundFromOther', he: 'אין מפרישים לקרן השתלמות בהכנסה האחרת', type: 'boolean', presence: 'optional', forbiddenWhen: otherIncomeNotYes },
  { part: 'E', key: 'otherIncome.noPensionInsuranceFromOther', he: 'אין מפרישים לקצבה/ביטוח אובדן כושר בהכנסה האחרת', type: 'boolean', presence: 'optional', forbiddenWhen: otherIncomeNotYes },

  // Part ו: the spouse (married only).
  F('hasIlId', 'לבן/בת הזוג תעודת זהות ישראלית', 'boolean', { carry: 'F' }),
  F('idNumber', 'מספר זהות בן/בת הזוג', 'il-id', { mandatoryWhen: spouseHasIlId, forbiddenWhen: spouseIdForbidden, carry: 'F', sensitive: true }),
  F('passportNumber', 'מספר דרכון בן/בת הזוג', 'passport', { mandatoryWhen: spouseNoIlId, forbiddenWhen: spousePassportForbidden, carry: 'F', sensitive: true }),
  F('lastName', 'שם משפחה', 'text', { carry: 'F', sensitive: true }),
  F('firstName', 'שם פרטי', 'text', { carry: 'F', sensitive: true }),
  F('birthDate', 'תאריך לידה', 'date', { carry: 'F', sensitive: true }),
  F('aliyahDate', 'תאריך עלייה', 'date', { presence: 'optional', carry: 'F', sensitive: true }),
  F('incomeNone', 'אין לבן/בת הזוג הכנסה', 'boolean', { presence: 'optional' }),
  F('incomeTypes', 'לבן/בת הזוג הכנסה מ…', 'enum[]', { presence: 'optional', forbiddenWhen: spouseIncomeTypesForbidden, values: SPOUSE_INCOME_TYPES }),

  // Part ח: reliefs (holders of an Israeli ID only).
  H('r1Resident', '1. תושב/ת ישראל', 'boolean', { derivedFrom: 'employee.ilResident', forbiddenWhen: notResident }),
  H('r2Disabled', '2. נכה 100% / עיוור/ת לצמיתות', 'boolean'),
  H('r2bDisabilityCompensation', '2א. מקבל/ת קצבה חודשית לפי חוק הנכים', 'boolean', { forbiddenWhen: noRelief('r2Disabled') }),
  H('r3Locality', '3. תושב/ת קבע ביישוב מזכה', 'boolean'),
  H('r3LocalityName', '3. שם היישוב', 'text', { presence: 'conditional', mandatoryWhen: relief('r3Locality'), forbiddenWhen: noRelief('r3Locality') }),
  H('r3From', '3. מתאריך', 'date', { presence: 'conditional', mandatoryWhen: relief('r3Locality'), forbiddenWhen: noRelief('r3Locality') }),
  H('r4Immigrant', '4. עולה חדש/ה או תושב/ת חוזר/ת', 'boolean'),
  H('r4From', '4. מתאריך', 'date', { presence: 'conditional', mandatoryWhen: relief('r4Immigrant'), forbiddenWhen: noRelief('r4Immigrant') }),
  H('r4NoIncomeUntil', '4. לא הייתה לי הכנסה בישראל מתחילת שנת המס עד', 'date', { forbiddenWhen: noRelief('r4Immigrant') }),
  H('r5SpouseNoIncome', '5. בן/בת זוגי המתגורר/ת עימי ואין לו/ה הכנסות', 'boolean', { forbiddenWhen: r5Forbidden }),
  H('r5SpouseDisabled', '5. בן/בת הזוג נכה או עיוור/ת', 'boolean', { forbiddenWhen: noRelief('r5SpouseNoIncome') }),
  H('r6SingleParentHousehold', '6. הורה במשפחה חד הורית', 'boolean', { verify: 'Q4' }),
  H('r7ChildrenInCustody', '7. בגין ילדיי שבחזקתי', 'boolean', { verify: 'Q4' }),
  H('r8Children', '8. בגין ילדיי', 'boolean', { verify: 'Q4' }),
  H('r9SingleParent', '9. הורה יחיד לילדים שבחזקתי', 'boolean', { forbiddenWhen: noChildReliefs, verify: 'Q4' }),
  H('r10ChildrenNotInCustody', '10. בגין ילדיי שאינם בחזקתי ואני משתתף/ת בכלכלתם', 'boolean'),
  H('r11DisabledChildren', '11. בגין ילדיי עם מוגבלות שטרם מלאו להם 19', 'boolean'),
  H('r12Alimony', '12. בגין תשלום מזונות לבן/בת זוג לשעבר', 'boolean', { verify: 'Q4' }),
  H('r13Age16to18', '13. אני או בן/בת זוגי מלאו 16 וטרם מלאו 18 בשנת המס', 'boolean', { verify: 'Q4' }),
  H('r14Soldier', '14. חייל/ת משוחרר/ת או שירות לאומי', 'boolean', { verify: 'Q4' }),
  H('r14ServiceStart', '14. תאריך תחילת השירות', 'date', { presence: 'conditional', mandatoryWhen: relief('r14Soldier'), forbiddenWhen: noRelief('r14Soldier'), verify: 'Q4' }),
  H('r14ServiceEnd', '14. תאריך סיום השירות', 'date', { presence: 'conditional', mandatoryWhen: relief('r14Soldier'), forbiddenWhen: noRelief('r14Soldier'), verify: 'Q4' }),
  H('r15Degree', '15. סיום תואר אקדמי / התמחות / לימודי מקצוע', 'boolean'),
  H('r16Reserve', '16. שירות מילואים פעיל', 'boolean'),
  H('r16ReserveDays', '16. סה"כ ימי מילואים', 'count', { presence: 'conditional', mandatoryWhen: relief('r16Reserve'), forbiddenWhen: noRelief('r16Reserve') }),
  H('childCounts.bornInYear', '7/8. ילדים שנולדו בשנת המס', 'count', { forbiddenWhen: noChildReliefs, verify: 'Q4' }),
  H('childCounts.age1to5', '7/8. ילדים בגילאי 1–5', 'count', { forbiddenWhen: noChildReliefs, verify: 'Q4' }),
  H('childCounts.age6to17', '7/8. ילדים בגילאי 6–17', 'count', { forbiddenWhen: noChildReliefs, verify: 'Q4' }),
  H('childCounts.age18', '7/8. ילדים בני 18', 'count', { forbiddenWhen: noChildReliefs, verify: 'Q4' }),

  // Part ט: tax coordination (at most one kind; a single value holds that).
  { part: 'I', key: 'taxCoordination.kind', he: 'תיאום מס', type: 'enum', presence: 'conditional', mandatoryWhen: otherIncomeYes, values: TAX_COORDINATION_KINDS, verify: 'Q4' },
  { part: 'I', key: 'taxCoordination.lines', he: 'פירוט הכנסות אחרות', type: 'rows', presence: 'conditional', mandatoryWhen: coordination('OTHER_SALARY'), forbiddenWhen: notCoordination('OTHER_SALARY') },
  I('payerName', 'שם המעסיק/משלם', 'text'),
  I('payerAddress', 'כתובת', 'text'),
  I('deductionsFileNumber', 'מספר תיק ניכויים', 'text'),
  { ...I('incomeType', 'סוג ההכנסה', 'enum'), values: COORDINATION_INCOME_TYPES },
  I('monthlyIncome', 'הכנסה חודשית', 'amount'),
  I('taxWithheld', 'המס שנוכה', 'amount'),

  // Part י: the declaration tick, when sending.
  { part: 'J', key: 'declaration.accepted', he: 'הצהרה', type: 'boolean', presence: 'mandatory', atLock: true, only: { when: always, value: true } },
];

export const FORM_101_GROUPS: readonly GroupSpec[] = [
  { part: 'D', key: 'income.kind', he: 'סוג ההכנסה ממעסיק זה (לפחות אחד)', anyOf: ['income.salaryType', 'income.pension', 'income.scholarship'] },
  { part: 'F', key: 'spouse.income', he: 'הכנסת בן/בת הזוג (אין, או לפחות סוג אחד)', anyOf: ['spouse.incomeNone', 'spouse.incomeTypes'], when: married },
  { part: 'H', key: 'reliefs.childCounts', he: 'מספר הילדים לפי גיל (סעיפים 7, 8)', anyOf: ['reliefs.childCounts.bornInYear', 'reliefs.childCounts.age1to5', 'reliefs.childCounts.age6to17', 'reliefs.childCounts.age18'], when: both(hasIlId, childReliefs), verify: 'Q4' },
];

export const FORM_101_ATTACHMENTS: readonly AttachmentSpec[] = [
  { part: 'B', kind: 'ID_CARD', he: 'צילום תעודת זהות כולל ספח', when: hasIlId },
  { part: 'B', kind: 'PASSPORT', he: 'צילום דרכון', when: noIlId },
  { part: 'B', kind: 'STAY_PERMIT', he: 'צילום אשרת שהייה מרשות האוכלוסין וההגירה', when: noIlId },
  { part: 'B', kind: 'SEPARATION_APPROVAL', he: 'אישור פקיד השומה (פרוד/ה)', when: separated },
  { part: 'H', kind: 'DISABILITY_CERTIFICATE', he: 'תעודת נכה / עיוור', when: both(hasIlId, relief('r2Disabled')) },
  { part: 'H', kind: 'DISABILITY_COMPENSATION', he: 'אישור על קצבה חודשית לפי חוק הנכים', when: both(hasIlId, relief('r2bDisabilityCompensation')) },
  { part: 'H', kind: 'LOCALITY_FORM_1312A', he: 'טופס 1312א מהרשות המקומית', when: both(hasIlId, relief('r3Locality')) },
  { part: 'H', kind: 'IMMIGRANT_CERTIFICATE', he: 'תעודת עולה / תושב חוזר', when: both(hasIlId, relief('r4Immigrant')) },
  { part: 'H', kind: 'SPOUSE_DISABILITY_CERTIFICATE', he: 'תעודת נכה / עיוור של בן/בת הזוג', when: both(hasIlId, spouseDisabled) },
  { part: 'H', kind: 'CUSTODY_JUDGMENT', he: 'פסק דין גירושין או אישור פקיד השומה', when: both(hasIlId, relief('r10ChildrenNotInCustody')) },
  { part: 'H', kind: 'MAINTENANCE_JUDGMENT', he: 'פסק דין למזונות', when: both(hasIlId, relief('r10ChildrenNotInCustody')) },
  { part: 'H', kind: 'CHILD_DISABILITY_ALLOWANCE', he: 'אישור קצבת ילד נכה מביטוח לאומי לשנה השוטפת', when: both(hasIlId, relief('r11DisabledChildren')) },
  { part: 'H', kind: 'ALIMONY_JUDGMENT', he: 'פסק דין למזונות לבן/בת הזוג לשעבר', when: both(hasIlId, relief('r12Alimony')), verify: 'Q4' },
  { part: 'H', kind: 'DISCHARGE_CERTIFICATE', he: 'תעודת שחרור / סיום שירות', when: both(hasIlId, relief('r14Soldier')), verify: 'Q4' },
  { part: 'H', kind: 'FORM_119', he: 'טופס 119', when: both(hasIlId, relief('r15Degree')) },
  { part: 'H', kind: 'RESERVE_ELIGIBILITY', he: 'אישור זכאות ממערך המילואים', when: both(hasIlId, relief('r16Reserve')) },
  { part: 'I', kind: 'NO_INCOME_PROOF', he: 'אישור על היעדר הכנסה', when: coordination('NO_INCOME_UNTIL_START') },
  { part: 'I', kind: 'PAYSLIP', he: 'תלוש שכר לכל הכנסה', when: coordination('OTHER_SALARY'), perRowOf: 'taxCoordination.lines' },
  { part: 'I', kind: 'COORDINATION_APPROVAL', he: 'אישור פקיד השומה לתיאום מס', when: coordination('ASSESSOR_APPROVED') },
];

/** The personal fields sealed one by one at rest (row paths with `[]`). */
export const SENSITIVE_KEYS: readonly string[] = FORM_101_FIELDS.filter((f) => f.sensitive).map((f) => f.key);
