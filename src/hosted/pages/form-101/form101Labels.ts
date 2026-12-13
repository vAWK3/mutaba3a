import type { Language } from '../../../lib/i18n/types';
import { FORM_101_ATTACHMENTS, FORM_101_FIELDS, FORM_101_GROUPS } from './form101Rules';

/**
 * MUT-1904: the words of Form 101's fields, one table keyed by the rules table's own keys (so a field added there with
 * no words here fails the labels test). Hebrew is the Tax Authority's own field name, read from the table; Arabic and
 * English are drafts that go through arabic-copy-pass and /slopmonster and wait for Basel's approval (Review Desk).
 * Arabic names «زبون»/«عميل» do not appear here; the common-words rule holds (no rare formal words).
 */
type Words = readonly [ar: string, en: string];

const FIELD_WORDS: Record<string, Words> = {
  'employee.hasIlId': ['لديك هوية إسرائيلية', 'You have an Israeli ID'],
  'employee.idNumber': ['رقم الهوية', 'ID number'],
  'employee.passportNumber': ['رقم جواز السفر', 'Passport number'],
  'employee.lastName': ['اسم العائلة', 'Last name'],
  'employee.firstName': ['الاسم الأول', 'First name'],
  'employee.birthDate': ['تاريخ الميلاد', 'Date of birth'],
  'employee.aliyahDate': ['تاريخ الهجرة', 'Date of immigration'],
  'employee.street': ['الشارع', 'Street'],
  'employee.houseNumber': ['رقم البيت', 'House number'],
  'employee.city': ['البلدة', 'City'],
  'employee.postcode': ['الرمز البريدي', 'Postcode'],
  'employee.phone': ['الهاتف', 'Phone'],
  'employee.mobile': ['الجوال', 'Mobile'],
  'employee.email': ['البريد الإلكتروني', 'Email'],
  'employee.sex': ['الجنس', 'Sex'],
  'employee.maritalStatus': ['الحالة العائلية', 'Marital status'],
  'employee.ilResident': ['مقيم في إسرائيل', 'Israeli resident'],
  'employee.kibbutzMember': ['عضو في كيبوتس أو موشاف تعاوني', 'Member of a kibbutz or cooperative moshav'],
  'employee.healthFundMember': ['عضو في صندوق مرضى', 'Health fund member'],
  'employee.healthFundName': ['اسم صندوق المرضى', 'Health fund name'],
  children: ['الأولاد دون 19 سنة في سنة الضريبة', 'Children under 19 in the tax year'],
  'children[].name': ['اسم الولد', 'Child’s name'],
  'children[].idNumber': ['رقم هوية الولد', 'Child’s ID number'],
  'children[].birthDate': ['تاريخ الميلاد', 'Date of birth'],
  'children[].inCustody': ['الولد في حضانتي', 'The child is in my custody'],
  'children[].childAllowance': ['يتلقى مخصصات أولاد من التأمين الوطني', 'Receives child allowance from National Insurance'],
  'income.startDate': ['تاريخ بدء العمل في سنة الضريبة', 'Work start date in the tax year'],
  'income.salaryType': ['نوع الراتب', 'Salary type'],
  'income.pension': ['معاش', 'Pension'],
  'income.scholarship': ['منحة', 'Scholarship'],
  'income.kind': ['نوع الدخل من صاحب العمل هذا', 'Income type from this employer'],
  'otherIncome.has': ['دخل آخر', 'Other income'],
  'otherIncome.types': ['أنواع الدخل الآخر', 'Types of other income'],
  'otherIncome.creditPoints': ['نقاط الإعفاء وشرائح الضريبة', 'Tax credit points and brackets'],
  'otherIncome.noProvidentFundFromOther': ['لا تُقتطع لصندوق التأهيل من الدخل الآخر', 'No study fund deduction from the other income'],
  'otherIncome.noPensionInsuranceFromOther': ['لا تُقتطع للمعاش أو لتأمين فقدان القدرة على العمل من الدخل الآخر', 'No pension or disability insurance deduction from the other income'],
  'spouse.hasIlId': ['لدى الزوج أو الزوجة هوية إسرائيلية', 'Your spouse has an Israeli ID'],
  'spouse.idNumber': ['رقم هوية الزوج أو الزوجة', 'Spouse’s ID number'],
  'spouse.passportNumber': ['رقم جواز سفر الزوج أو الزوجة', 'Spouse’s passport number'],
  'spouse.lastName': ['اسم العائلة', 'Last name'],
  'spouse.firstName': ['الاسم الأول', 'First name'],
  'spouse.birthDate': ['تاريخ الميلاد', 'Date of birth'],
  'spouse.aliyahDate': ['تاريخ الهجرة', 'Date of immigration'],
  'spouse.incomeNone': ['ليس له دخل', 'Has no income'],
  'spouse.incomeTypes': ['دخل الزوج أو الزوجة من', 'Spouse’s income from'],
  'spouse.income': ['دخل الزوج أو الزوجة', 'Spouse’s income'],
  'reliefs.r1Resident': ['مقيم في إسرائيل', 'Israeli resident'],
  'reliefs.r2Disabled': ['معاق 100% أو كفيف دائم', '100% disabled or permanently blind'],
  'reliefs.r2bDisabilityCompensation': ['يتلقى مخصصًا شهريًا بموجب قانون المعاقين', 'Receives a monthly allowance under the Disabled Persons Law'],
  'reliefs.r3Locality': ['مقيم دائم في بلدة مؤهلة', 'Permanent resident of a qualifying locality'],
  'reliefs.r3LocalityName': ['اسم البلدة', 'Locality name'],
  'reliefs.r3From': ['من تاريخ', 'From'],
  'reliefs.r4Immigrant': ['مهاجر جديد أو مقيم عائد', 'New immigrant or returning resident'],
  'reliefs.r4From': ['من تاريخ', 'From'],
  'reliefs.r4NoIncomeUntil': ['لم يكن لي دخل في إسرائيل منذ بداية السنة حتى', 'No income in Israel from the start of the year until'],
  'reliefs.r5SpouseNoIncome': ['زوجي أو زوجتي يسكن معي وليس له دخل', 'My spouse lives with me and has no income'],
  'reliefs.r5SpouseDisabled': ['الزوج أو الزوجة معاق أو كفيف', 'My spouse is disabled or blind'],
  'reliefs.r6SingleParentHousehold': ['والد في عائلة بوالد واحد', 'Parent in a single-parent family'],
  'reliefs.r7ChildrenInCustody': ['عن أولادي الذين في حضانتي', 'For my children in my custody'],
  'reliefs.r8Children': ['عن أولادي', 'For my children'],
  'reliefs.r9SingleParent': ['والد وحيد لأولاد في حضانتي', 'Single parent of children in my custody'],
  'reliefs.r10ChildrenNotInCustody': ['عن أولادي الذين ليسوا في حضانتي وأشارك في إعالتهم', 'For my children not in my custody whom I support'],
  'reliefs.r11DisabledChildren': ['عن أولادي ذوي الإعاقة دون 19 سنة', 'For my children with disabilities under 19'],
  'reliefs.r12Alimony': ['عن دفع نفقة لزوج أو زوجة سابقة', 'For alimony paid to a former spouse'],
  'reliefs.r13Age16to18': ['أنا أو زوجي أو زوجتي بين 16 و18 في سنة الضريبة', 'I or my spouse turned 16 to 17 in the tax year'],
  'reliefs.r14Soldier': ['جندي مسرّح أو خدمة وطنية', 'Discharged soldier or national service'],
  'reliefs.r14ServiceStart': ['تاريخ بدء الخدمة', 'Service start date'],
  'reliefs.r14ServiceEnd': ['تاريخ انتهاء الخدمة', 'Service end date'],
  'reliefs.r15Degree': ['إنهاء لقب أكاديمي أو تدريب أو دراسة مهنية', 'Completed an academic degree, internship or vocational studies'],
  'reliefs.r16Reserve': ['خدمة احتياط فعلية', 'Active reserve service'],
  'reliefs.r16ReserveDays': ['مجموع أيام الاحتياط', 'Total reserve days'],
  'reliefs.childCounts.bornInYear': ['وُلدوا في سنة الضريبة', 'Born in the tax year'],
  'reliefs.childCounts.age1to5': ['بعمر 1 إلى 5', 'Aged 1 to 5'],
  'reliefs.childCounts.age6to17': ['بعمر 6 إلى 17', 'Aged 6 to 17'],
  'reliefs.childCounts.age18': ['بعمر 18', 'Aged 18'],
  'reliefs.childCounts': ['عدد الأولاد حسب العمر', 'Number of children by age'],
  'taxCoordination.kind': ['تنسيق الضريبة', 'Tax coordination'],
  'taxCoordination.lines': ['دخل آخر', 'Other income'],
  'taxCoordination.lines[].payerName': ['اسم صاحب العمل أو الدافع', 'Employer or payer name'],
  'taxCoordination.lines[].payerAddress': ['العنوان', 'Address'],
  'taxCoordination.lines[].deductionsFileNumber': ['رقم ملف الاقتطاعات', 'Deductions file number'],
  'taxCoordination.lines[].incomeType': ['نوع الدخل', 'Income type'],
  'taxCoordination.lines[].monthlyIncome': ['الدخل الشهري', 'Monthly income'],
  'taxCoordination.lines[].taxWithheld': ['الضريبة المقتطعة', 'Tax withheld'],
};

const OPTION_WORDS: Record<string, readonly [string, string, string]> = {
  'employee.sex.M': ['ذكر', 'Male', 'זכר'],
  'employee.sex.F': ['أنثى', 'Female', 'נקבה'],
  'employee.maritalStatus.SINGLE': ['أعزب', 'Single', 'רווק/ה'],
  'employee.maritalStatus.MARRIED': ['متزوج', 'Married', 'נשוי/אה'],
  'employee.maritalStatus.DIVORCED': ['مطلّق', 'Divorced', 'גרוש/ה'],
  'employee.maritalStatus.WIDOWED': ['أرمل', 'Widowed', 'אלמן/ה'],
  'employee.maritalStatus.SEPARATED': ['منفصل', 'Separated', 'פרוד/ה'],
  'employee.kibbutzMember.NO': ['لا', 'No', 'לא'],
  'employee.kibbutzMember.YES_INCOME_TO_KIBBUTZ': ['نعم، الدخل يذهب إلى الكيبوتس', 'Yes, income goes to the kibbutz', 'כן, ההכנסה מועברת לקיבוץ'],
  'employee.kibbutzMember.YES_INCOME_NOT_TO_KIBBUTZ': ['نعم، الدخل لا يذهب إلى الكيبوتس', 'Yes, income does not go to the kibbutz', 'כן, ההכנסה אינה מועברת לקיבוץ'],
  'income.salaryType.MONTHLY': ['راتب شهري', 'Monthly salary', 'משכורת חודש'],
  'income.salaryType.ADDITIONAL_POSITION': ['راتب إضافي', 'Additional salary', 'משכורת נוספת'],
  'income.salaryType.PARTIAL': ['راتب جزئي', 'Partial salary', 'משכורת חלקית'],
  'income.salaryType.DAILY': ['أجر يومي', 'Daily wage', 'שכר עבודה (עובד יומי)'],
  'otherIncome.has.YES': ['لدي دخل آخر', 'I have other income', 'יש לי הכנסות אחרות'],
  'otherIncome.has.NO': ['ليس لدي دخل آخر', 'I have no other income', 'אין לי הכנסות אחרות'],
  'otherIncome.types.MONTHLY': ['راتب شهري', 'Monthly salary', 'משכורת חודש'],
  'otherIncome.types.ADDITIONAL_POSITION': ['راتب إضافي', 'Additional salary', 'משכורת נוספת'],
  'otherIncome.types.PARTIAL': ['راتب جزئي', 'Partial salary', 'משכורת חלקית'],
  'otherIncome.types.DAILY': ['أجر يومي', 'Daily wage', 'שכר עבודה (עובד יומי)'],
  'otherIncome.types.PENSION': ['معاش', 'Pension', 'קצבה'],
  'otherIncome.types.SCHOLARSHIP': ['منحة', 'Scholarship', 'מלגה'],
  'otherIncome.creditPoints.HERE': ['لدى صاحب العمل هذا', 'With this employer', 'אצל מעסיק זה'],
  'otherIncome.creditPoints.OTHER_INCOME': ['في الدخل الآخر', 'In the other income', 'בהכנסה האחרת'],
  'spouse.incomeTypes.WORK_PENSION_BUSINESS': ['عمل أو معاش أو عمل مستقل', 'Work, pension or business', 'עבודה, קצבה או עסק'],
  'spouse.incomeTypes.OTHER': ['دخل آخر', 'Other income', 'הכנסה אחרת'],
  'taxCoordination.kind.NO_INCOME_UNTIL_START': ['لم يكن لي دخل حتى بدء العمل هنا', 'I had no income until I started here', 'לא הייתה לי הכנסה עד תחילת העבודה'],
  'taxCoordination.kind.OTHER_SALARY': ['لدي دخل من راتب آخر', 'I have income from another salary', 'יש לי הכנסה ממשכורת אחרת'],
  'taxCoordination.kind.ASSESSOR_APPROVED': ['لدي موافقة من مأمور الضريبة', 'I have the tax assessor’s approval', 'יש לי אישור מפקיד השומה'],
  'taxCoordination.lines[].incomeType.WORK': ['عمل', 'Work', 'עבודה'],
  'taxCoordination.lines[].incomeType.PENSION': ['معاش', 'Pension', 'קצבה'],
  'taxCoordination.lines[].incomeType.SCHOLARSHIP': ['منحة', 'Scholarship', 'מלגה'],
  'taxCoordination.lines[].incomeType.OTHER': ['آخر', 'Other', 'אחר'],
};

const ATTACHMENT_WORDS: Record<string, Words> = {
  ID_CARD: ['صورة الهوية مع الملحق', 'ID card with the supplement'],
  PASSPORT: ['صورة جواز السفر', 'Passport'],
  STAY_PERMIT: ['صورة تصريح الإقامة', 'Stay permit'],
  SEPARATION_APPROVAL: ['موافقة مأمور الضريبة (منفصل)', 'Tax assessor’s approval (separated)'],
  DISABILITY_CERTIFICATE: ['شهادة إعاقة أو عمى', 'Disability or blindness certificate'],
  DISABILITY_COMPENSATION: ['إثبات المخصص الشهري بموجب قانون المعاقين', 'Proof of the monthly disability allowance'],
  LOCALITY_FORM_1312A: ['نموذج 1312א من السلطة المحلية', 'Form 1312א from the local authority'],
  IMMIGRANT_CERTIFICATE: ['شهادة مهاجر أو مقيم عائد', 'Immigrant or returning-resident certificate'],
  SPOUSE_DISABILITY_CERTIFICATE: ['شهادة إعاقة أو عمى للزوج أو الزوجة', 'Spouse’s disability or blindness certificate'],
  CUSTODY_JUDGMENT: ['حكم الطلاق أو موافقة مأمور الضريبة', 'Divorce judgment or tax assessor’s approval'],
  MAINTENANCE_JUDGMENT: ['حكم النفقة', 'Maintenance judgment'],
  CHILD_DISABILITY_ALLOWANCE: ['إثبات مخصص الولد المعاق للسنة الحالية', 'Proof of the disabled child’s allowance for this year'],
  ALIMONY_JUDGMENT: ['حكم النفقة للزوج أو الزوجة السابقة', 'Alimony judgment for a former spouse'],
  DISCHARGE_CERTIFICATE: ['شهادة تسريح أو انتهاء الخدمة', 'Discharge or end-of-service certificate'],
  FORM_119: ['نموذج 119', 'Form 119'],
  RESERVE_ELIGIBILITY: ['إثبات الاستحقاق من الاحتياط', 'Reserve eligibility proof'],
  NO_INCOME_PROOF: ['إثبات عدم وجود دخل', 'Proof of no income'],
  PAYSLIP: ['قسيمة الراتب', 'Payslip'],
  COORDINATION_APPROVAL: ['موافقة مأمور الضريبة على التنسيق', 'Tax assessor’s approval of the coordination'],
};

const ATTACHMENT_HE: Record<string, string> = Object.fromEntries(FORM_101_ATTACHMENTS.map((a) => [a.kind, a.he]));
const FIELD_HE: Record<string, string> = Object.fromEntries([...FORM_101_FIELDS.map((f) => [f.key, f.he] as const), ...FORM_101_GROUPS.map((g) => [g.key, g.he] as const)]);
const index = (language: Language): 0 | 1 => (language === 'ar' ? 0 : 1);

/** A field's label in the UI language; Hebrew is the form's own name for it. A key with no words answers itself. */
export function fieldLabel(key: string, language: Language): string {
  if (language === 'he') return FIELD_HE[key] ?? key;
  return FIELD_WORDS[key]?.[index(language)] ?? key;
}

/** One choice's label (`employee.sex` + `M`). */
export function optionLabel(key: string, value: string, language: Language): string {
  const words = OPTION_WORDS[`${key}.${value}`];
  if (!words) return value;
  return language === 'ar' ? words[0] : language === 'en' ? words[1] : words[2];
}

export function attachmentLabel(kind: string, language: Language): string {
  if (language === 'he') return ATTACHMENT_HE[kind] ?? kind;
  return ATTACHMENT_WORDS[kind]?.[index(language)] ?? kind;
}

/** For the labels test: every key and kind the table knows has words. */
export const LABEL_KEYS: readonly string[] = Object.keys(FIELD_WORDS);
export const OPTION_KEYS: readonly string[] = Object.keys(OPTION_WORDS);
export const ATTACHMENT_KINDS: readonly string[] = Object.keys(ATTACHMENT_WORDS);

/** Arabic aid and English aid for the declaration (labelled as an aid; the Hebrew stays the declaration). */
export const DECLARATION_AID: Readonly<Record<'ar' | 'en', string>> = {
  ar: 'أقرّ بأن التفاصيل التي قدمتها في هذا النموذج كاملة وصحيحة. أدرك أن دقة المعلومات الواردة فيه وصحتها تقع على مسؤوليتي الشخصية وحدي. أدرك أن الإغفال أو تقديم تفاصيل غير صحيحة يُعد مخالفة لقانون ضريبة الدخل، وألتزم بإبلاغ {employer} بأي تغيير في بياناتي الشخصية أو في البيانات التي عبأتها في النموذج، خلال أسبوع من تاريخ التغيير.',
  en: 'I declare that the details I gave in this form are complete and correct. I understand that the accuracy and truth of the information are my personal and sole responsibility. I understand that leaving out details or giving incorrect ones is an offence under the Income Tax Ordinance, and I undertake to tell {employer} of any change in my personal details or in what I filled in on the form, no later than a week after the change.',
};
export const EMPLOYEE_COPY_AID: Readonly<Record<'ar' | 'en', string>> = {
  ar: 'هذا المستند يصبح ساريًا فقط بعد توقيع صاحب العمل عليه توقيعًا إلكترونيًا.',
  en: 'This document becomes valid only after the employer signs it with an electronic signature.',
};
