import type { DealerType } from '../issuing/types.js';
import { CONTROL_ROLES, type AccountType, type SystemRole } from './records.js';

/**
 * MUT-1280 (general-ledger.md T3): the chart each dealer type starts from, as code data. Partnerships read as licensed
 * (`dealerTypeOf`). `form6111` is the line of the Tax Authority's Form 6111 (tax year 2025) the account adds into.
 * Codes and lines are provisional until the pilot accountant answers (§12 q1): a later version only adds accounts, never
 * renumbers one. A profile's chart is its own copy, so editing this file changes no open books.
 */
export interface TemplateAccount {
  code: string;
  nameAr: string;
  nameEn: string;
  nameHe: string;
  type: AccountType;
  form6111Code: string | null;
  systemRole: SystemRole | null;
  allowManual: boolean;
}

const TYPE_OF_CODE: Record<string, AccountType> = { '1': 'ASSET', '2': 'LIABILITY', '3': 'EQUITY', '4': 'INCOME', '5': 'EXPENSE' };

function account(code: string, form6111Code: string, nameAr: string, nameEn: string, nameHe: string, systemRole: SystemRole | null = null): TemplateAccount {
  return { code, form6111Code, nameAr, nameEn, nameHe, type: TYPE_OF_CODE[code[0]!]!, systemRole, allowManual: !systemRole || !CONTROL_ROLES.has(systemRole) };
}

/** Every template has these, the 19 system roles among them. */
const COMMON: readonly TemplateAccount[] = [
  account('1100', '7110', 'الصندوق', 'Cash', 'קופה', 'CASH'),
  account('1200', '7110', 'البنك', 'Bank', 'בנק', 'BANK_DEFAULT'),
  account('1250', '7360', 'مقاصة البطاقات', 'Card clearing', 'סליקת כרטיסי אשראי', 'CARD_CLEARING_DEFAULT'),
  account('1300', '7310', 'الزبائن', 'Customers', 'לקוחות', 'CUSTOMERS_CONTROL'),
  account('1350', '7330', 'شيكات في اليد', 'Cheques in hand', 'המחאות לגבייה', 'CHEQUES_IN_HAND'),
  account('1400', '7440', 'ضريبة المدخلات', 'Input VAT', 'מע״מ תשומות', 'VAT_INPUT'),
  account('1450', '7430', 'ضريبة مقتطعة من المصدر', 'Withholding tax receivable', 'ניכוי מס במקור לקבל', 'WITHHOLDING_RECEIVABLE'),
  account('2100', '9210', 'المورّدون', 'Suppliers', 'ספקים', 'SUPPLIERS_CONTROL'),
  account('2150', '9230', 'شيكات للدفع', 'Cheques issued', 'המחאות לפירעון', 'CHEQUES_ISSUED'),
  account('2200', '9350', 'ضريبة الصفقات', 'Output VAT', 'מע״מ עסקאות', 'VAT_OUTPUT'),
  account('2900', '9490', 'حساب معلّق', 'Suspense', 'חשבון מעבר', 'SUSPENSE'),
  account('3800', '9980', 'أرباح مدوّرة', 'Retained earnings', 'יתרת רווח', 'RETAINED_EARNINGS'),
  account('3900', '9980', 'أرصدة افتتاحية', 'Opening balances', 'יתרות פתיחה', 'OPENING_BALANCES'),
  account('4000', '1030', 'إيرادات الخدمات', 'Service income', 'הכנסות ממתן שירותים', 'INCOME_DEFAULT'),
  account('4050', '1010', 'إيرادات المبيعات', 'Sales', 'הכנסות ממכירות'),
  account('4100', '1030', 'إيرادات معفاة من ضريبة القيمة المضافة', 'VAT-exempt income', 'הכנסות פטורות ממע״מ', 'INCOME_EXEMPT'),
  account('4900', '1090', 'إيرادات أخرى', 'Other income', 'הכנסות אחרות'),
  account('5000', '3690', 'مصروفات بلا تصنيف', 'Uncategorised expenses', 'הוצאות לא מסווגות', 'EXPENSE_UNCATEGORISED'),
  account('5100', '1320', 'مشتريات البضاعة', 'Purchases of goods', 'קניות סחורה'),
  account('5200', '1310', 'أعمال ومقاولون من الباطن', 'Subcontractors', 'קבלני משנה'),
  account('5300', '3570', 'الإيجار وإدارة العقار', 'Rent and property', 'שכירות וניהול נכסים'),
  account('5310', '3590', 'الكهرباء والماء', 'Electricity and water', 'חשמל ומים'),
  account('5320', '3650', 'البريد والاتصالات', 'Post and communications', 'דואר ותקשורת'),
  account('5330', '3680', 'مصروفات مكتبية', 'Office supplies', 'הוצאות משרדיות'),
  account('5340', '3540', 'خدمات مهنية', 'Professional services', 'שירותים מקצועיים'),
  account('5350', '3566', 'صيانة المركبات', 'Vehicle upkeep', 'אחזקת רכב'),
  account('5360', '3560', 'السفر', 'Travel', 'נסיעות'),
  account('5370', '3620', 'الإعلان والتسويق', 'Advertising and marketing', 'פרסום וקידום מכירות'),
  account('5380', '3515', 'التأمين', 'Insurance', 'ביטוחים'),
  account('5390', '3550', 'الصيانة والتصليحات', 'Maintenance and repairs', 'אחזקה ותיקונים'),
  account('5400', '3511', 'الأجور', 'Wages', 'שכר עבודה'),
  account('5410', '3512', 'ملحقات الأجور', 'Wage costs', 'נלוות לשכר עבודה'),
  account('5500', '5010', 'عمولات ومصاريف بنكية', 'Bank charges and interest', 'עמלות וריבית לבנקים'),
  account('5600', '3580', 'الاستهلاك', 'Depreciation', 'פחת'),
  account('5700', '3610', 'ديون معدومة', 'Bad debts', 'חובות אבודים', 'BAD_DEBTS'),
  account('5800', '5030', 'فروق العملة', 'Exchange differences', 'הפרשי שער', 'FX_DIFFERENCE'),
  account('5900', '3690', 'فروق التقريب', 'Rounding', 'הפרשי עיגול', 'ROUNDING'),
];

/** MUT-2531: what a sole trader takes from the business (rules/money.ts). A company's 3200 is another account. */
export const DRAWINGS_CODE = '3200';
/** The books of a sole trader, by the template they opened from. */
export const keepsDrawings = (template: string): boolean => template === 'LICENSED' || template === 'EXEMPT';

const OWNERS_CAPITAL: readonly TemplateAccount[] = [
  account('3100', '9910', 'رأس مال صاحب المصلحة', 'Owner’s capital', 'הון בעל העסק'),
  account(DRAWINGS_CODE, '9910', 'مسحوبات صاحب المصلحة', 'Owner’s drawings', 'משיכות בעל העסק'),
];

const EXTRAS: Record<DealerType, readonly TemplateAccount[]> = {
  LICENSED: OWNERS_CAPITAL,
  EXEMPT: OWNERS_CAPITAL,
  COMPANY: [
    account('2300', '9435', 'حساب أصحاب الأسهم', 'Shareholders’ account', 'בעלי מניות'),
    account('2400', '9340', 'ضريبة دخل مستحقة', 'Income tax payable', 'מס הכנסה לשלם'),
    account('3100', '9910', 'رأس المال المصدر', 'Share capital', 'הון מניות'),
    account('3200', '9920', 'علاوة الإصدار', 'Share premium', 'פרמיה על מניות'),
    account('5950', '5610', 'ضريبة الدخل على الأرباح', 'Corporate income tax', 'מסים על ההכנסה'),
  ],
  NONPROFIT: [
    account('3100', '9910', 'صافي أموال الجمعية', 'Association’s net assets', 'נכסי העמותה'),
    account('4200', '1090', 'تبرعات', 'Donations', 'תרומות'),
    account('4300', '5270', 'منح ومخصصات', 'Grants', 'מענקים והקצבות'),
  ],
};

/** Under the core rules a tax has no country's name (ADR-785): the two VAT accounts are the business's own tax. */
const NEUTRAL_NAMES: Readonly<Record<string, Pick<TemplateAccount, 'nameAr' | 'nameEn' | 'nameHe'>>> = {
  '1400': { nameAr: 'ضريبة المشتريات', nameEn: 'Tax on purchases', nameHe: 'מס על רכישות' },
  '2200': { nameAr: 'ضريبة المبيعات', nameEn: 'Tax on sales', nameHe: 'מס על מכירות' },
  '4100': { nameAr: 'إيرادات بلا ضريبة', nameEn: 'Untaxed income', nameHe: 'הכנסות ללא מס' },
};

/** `taxFormLines` false (the core rules): the same accounts, without Form 6111's lines or VAT's name. */
export function templateFor(dealerType: DealerType, taxFormLines = true): TemplateAccount[] {
  const accounts = [...COMMON, ...EXTRAS[dealerType]].sort((a, b) => a.code.localeCompare(b.code));
  return taxFormLines ? accounts : accounts.map((a) => ({ ...a, ...NEUTRAL_NAMES[a.code], form6111Code: null }));
}
