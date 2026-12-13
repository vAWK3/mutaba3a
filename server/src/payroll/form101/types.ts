/**
 * MUT-1901 (epic MUT-1884, story MUT-1887): the shape of one electronic Form 101 (טופס 101), the Tax Authority's
 * Appendix A to its rules for 2026 (12 Jan 2026, ref 2026-000058). Pure types, no imports: the portal shares this file,
 * `fields.ts`, `rules.ts` and `carry-over.ts` (eslint.config.js allowlist), so none of them may reach Node.
 *
 * Parts follow the form's own letters: א employer (filled from the profile), ב employee, ג children, ד income from this
 * employer, ה other income, ו spouse, ח reliefs, ט tax coordination, י declaration. Every field is optional in the type:
 * a draft is partial, and `rules.ts` says what is missing, forbidden or invalid. Dates are `YYYY-MM-DD`.
 */

/** The Tax Authority's rules reference every version row carries (a later rules update is visible per row). */
export const FORM_101_RULES_VERSION = '2026-000058';

export const FORM_101_PARTS = ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'J'] as const;
/** A = א, B = ב, C = ג, D = ד, E = ה, F = ו, H = ח, I = ט, J = י (Latin keys for URLs and JSON; the form's letters in `PART_LETTER`). */
export type Form101Part = (typeof FORM_101_PARTS)[number];
export const PART_LETTER: Readonly<Record<Form101Part, string>> = { A: 'א', B: 'ב', C: 'ג', D: 'ד', E: 'ה', F: 'ו', H: 'ח', I: 'ט', J: 'י' };
/** The parts the rules let a new form carry over from the last accepted one, each confirmed actively (rule ב.2.ב). */
export const CARRY_OVER_PARTS = ['B', 'C', 'F'] as const satisfies readonly Form101Part[];
export type CarryOverPart = (typeof CARRY_OVER_PARTS)[number];

export const MARITAL_STATUSES = ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED'] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];
export const SEXES = ['M', 'F'] as const;
export const KIBBUTZ_MEMBERSHIP = ['NO', 'YES_INCOME_TO_KIBBUTZ', 'YES_INCOME_NOT_TO_KIBBUTZ'] as const;
export const SALARY_TYPES = ['MONTHLY', 'ADDITIONAL_POSITION', 'PARTIAL', 'DAILY'] as const;
export const OTHER_INCOME_TYPES = ['MONTHLY', 'ADDITIONAL_POSITION', 'PARTIAL', 'DAILY', 'PENSION', 'SCHOLARSHIP'] as const;
export const CREDIT_POINTS_WHERE = ['HERE', 'OTHER_INCOME'] as const;
export const SPOUSE_INCOME_TYPES = ['WORK_PENSION_BUSINESS', 'OTHER'] as const;
export const TAX_COORDINATION_KINDS = ['NO_INCOME_UNTIL_START', 'OTHER_SALARY', 'ASSESSOR_APPROVED'] as const;
export const COORDINATION_INCOME_TYPES = ['WORK', 'PENSION', 'SCHOLARSHIP', 'OTHER'] as const;
export const YES_NO = ['YES', 'NO'] as const;

/** Part א: copied from the business profile when the draft is made; never typed by the employee. */
export interface Form101Employer {
  name?: string;
  address?: string;
  phone?: string;
  deductionsFileNumber?: string;
}

/** Part ב. */
export interface Form101Employee {
  hasIlId?: boolean;
  idNumber?: string;
  passportNumber?: string;
  lastName?: string;
  firstName?: string;
  birthDate?: string;
  aliyahDate?: string;
  street?: string;
  houseNumber?: string;
  city?: string;
  postcode?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  sex?: (typeof SEXES)[number];
  maritalStatus?: MaritalStatus;
  ilResident?: boolean;
  kibbutzMember?: (typeof KIBBUTZ_MEMBERSHIP)[number];
  healthFundMember?: boolean;
  healthFundName?: string;
}

/** Part ג: one row per child under 19 in the tax year. */
export interface Form101Child {
  name?: string;
  idNumber?: string;
  birthDate?: string;
  inCustody?: boolean;
  childAllowance?: boolean;
}

/** Part ד. */
export interface Form101Income {
  startDate?: string;
  salaryType?: (typeof SALARY_TYPES)[number];
  pension?: boolean;
  scholarship?: boolean;
}

/** Part ה. */
export interface Form101OtherIncome {
  has?: (typeof YES_NO)[number];
  types?: Array<(typeof OTHER_INCOME_TYPES)[number]>;
  creditPoints?: (typeof CREDIT_POINTS_WHERE)[number];
  noProvidentFundFromOther?: boolean;
  noPensionInsuranceFromOther?: boolean;
}

/** Part ו. */
export interface Form101Spouse {
  hasIlId?: boolean;
  idNumber?: string;
  passportNumber?: string;
  lastName?: string;
  firstName?: string;
  birthDate?: string;
  aliyahDate?: string;
  incomeNone?: boolean;
  incomeTypes?: Array<(typeof SPOUSE_INCOME_TYPES)[number]>;
}

/** Part ח item 7/8: the children counted by age in the tax year. */
export interface Form101ChildCounts {
  bornInYear?: number;
  age1to5?: number;
  age6to17?: number;
  age18?: number;
}

/** Part ח: the 16 reliefs (items 2b, 3–4 and 14, 16 carry their own details). */
export interface Form101Reliefs {
  r1Resident?: boolean;
  r2Disabled?: boolean;
  r2bDisabilityCompensation?: boolean;
  r3Locality?: boolean;
  r3LocalityName?: string;
  r3From?: string;
  r4Immigrant?: boolean;
  r4From?: string;
  r4NoIncomeUntil?: string;
  r5SpouseNoIncome?: boolean;
  r5SpouseDisabled?: boolean;
  r6SingleParentHousehold?: boolean;
  r7ChildrenInCustody?: boolean;
  r8Children?: boolean;
  r9SingleParent?: boolean;
  r10ChildrenNotInCustody?: boolean;
  r11DisabledChildren?: boolean;
  r12Alimony?: boolean;
  r13Age16to18?: boolean;
  r14Soldier?: boolean;
  r14ServiceStart?: string;
  r14ServiceEnd?: string;
  r15Degree?: boolean;
  r16Reserve?: boolean;
  r16ReserveDays?: number;
  childCounts?: Form101ChildCounts;
}

/** Part ט: one line per other payer when the coordination is "other salary income". */
export interface Form101CoordinationLine {
  payerName?: string;
  payerAddress?: string;
  deductionsFileNumber?: string;
  incomeType?: (typeof COORDINATION_INCOME_TYPES)[number];
  monthlyIncome?: number;
  taxWithheld?: number;
}

export interface Form101TaxCoordination {
  kind?: (typeof TAX_COORDINATION_KINDS)[number];
  lines?: Form101CoordinationLine[];
}

/** Part י: the employee's tick beside the declaration (the text itself is the Tax Authority's, stored on the row). */
export interface Form101Declaration {
  accepted?: boolean;
}

export interface Form101Data {
  employer?: Form101Employer;
  employee?: Form101Employee;
  children?: Form101Child[];
  income?: Form101Income;
  otherIncome?: Form101OtherIncome;
  spouse?: Form101Spouse;
  reliefs?: Form101Reliefs;
  taxCoordination?: Form101TaxCoordination;
  declaration?: Form101Declaration;
}

/**
 * The documents Appendix A asks for. `reusable`: a file already on the employee may stand in when the employee says it
 * is unchanged (rule: "only if details changed since last attached"); passport and stay permit are attached at every fill.
 * `perRow`: one file per row of a repeated part (a payslip per part-ט line), keyed `KIND:<row>`.
 */
export const FORM_101_ATTACHMENT_KINDS = {
  ID_CARD: { reusable: true, perRow: false },
  PASSPORT: { reusable: false, perRow: false },
  STAY_PERMIT: { reusable: false, perRow: false },
  SEPARATION_APPROVAL: { reusable: true, perRow: false },
  DISABILITY_CERTIFICATE: { reusable: true, perRow: false },
  DISABILITY_COMPENSATION: { reusable: true, perRow: false },
  LOCALITY_FORM_1312A: { reusable: false, perRow: false },
  IMMIGRANT_CERTIFICATE: { reusable: true, perRow: false },
  SPOUSE_DISABILITY_CERTIFICATE: { reusable: true, perRow: false },
  CUSTODY_JUDGMENT: { reusable: true, perRow: false },
  MAINTENANCE_JUDGMENT: { reusable: true, perRow: false },
  CHILD_DISABILITY_ALLOWANCE: { reusable: false, perRow: false },
  ALIMONY_JUDGMENT: { reusable: true, perRow: false },
  DISCHARGE_CERTIFICATE: { reusable: true, perRow: false },
  FORM_119: { reusable: true, perRow: false },
  RESERVE_ELIGIBILITY: { reusable: false, perRow: false },
  NO_INCOME_PROOF: { reusable: false, perRow: false },
  PAYSLIP: { reusable: false, perRow: true },
  COORDINATION_APPROVAL: { reusable: false, perRow: false },
} as const satisfies Record<string, { reusable: boolean; perRow: boolean }>;
export type Form101AttachmentKind = keyof typeof FORM_101_ATTACHMENT_KINDS;
export const FORM_101_ATTACHMENT_KIND_LIST = Object.keys(FORM_101_ATTACHMENT_KINDS) as Form101AttachmentKind[];

/** Stored statuses. SUPERSEDED is derived (a newer ACCEPTED exists), never stored. */
export const FORM_101_STATUSES = ['DRAFT', 'EMPLOYEE_SIGNED', 'ACCEPTED', 'REJECTED'] as const;
export type Form101Status = (typeof FORM_101_STATUSES)[number];
/** No update path on these (rule ב.2.ו–י): a change is a new version. */
export const LOCKED_STATUSES: ReadonlySet<Form101Status> = new Set(['EMPLOYEE_SIGNED', 'ACCEPTED', 'REJECTED']);
