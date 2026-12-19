import type { StatementLinkLanguage } from './statementLinkCopy';

/**
 * MUT-2276 (epic MUT-2274): the "Ways to pay" words of the public statement page, in the link's language. Same
 * approved deck as `.claude/designs/mut-2274/ux.md` section 6 (Basel, 2026-12-19). Labels and actions only.
 */
export interface PayCopy {
  ways: string;
  waysJump: string;
  bank: string;
  link: string;
  cheque: string;
  cash: string;
  phone: string;
  office: string;
  pay: string;
  copy: string;
  copyAll: string;
  copied: string;
  call: string;
  maps: string;
  payableTo: string;
  /** The screen-reader name of the cheque payee's Copy. */
  payee: string;
  atOffice: string;
  hours: string;
  fBank: string;
  fBranch: string;
  fAcc: string;
  fHolder: string;
  fIban: string;
  /** The screen-reader name of a Copy button: "Copy account number". */
  copyField: (field: string) => string;
}

export const PAY_COPY: Readonly<Record<StatementLinkLanguage, PayCopy>> = {
  ar: {
    ways: 'طرق الدفع',
    waysJump: 'طرق الدفع ↓',
    bank: 'تحويل بنكي',
    link: 'رابط الدفع',
    cheque: 'شيك',
    cash: 'نقدًا',
    phone: 'الهاتف',
    office: 'المكتب',
    pay: 'ادفع',
    copy: 'نسخ',
    copyAll: 'نسخ الكل',
    copied: 'نُسخ',
    call: 'اتصال',
    maps: 'فتح في الخرائط',
    payableTo: 'لأمر',
    payee: 'اسم المستفيد',
    atOffice: 'في المكتب',
    hours: 'ساعات العمل',
    fBank: 'البنك',
    fBranch: 'الفرع',
    fAcc: 'رقم الحساب',
    fHolder: 'اسم صاحب الحساب',
    fIban: 'IBAN',
    copyField: (field) => `نسخ ${field}`,
  },
  he: {
    ways: 'דרכי תשלום',
    waysJump: 'דרכי תשלום ↓',
    bank: 'העברה בנקאית',
    link: 'קישור לתשלום',
    cheque: 'שיק',
    cash: 'מזומן',
    phone: 'טלפון',
    office: 'משרד',
    pay: 'לתשלום',
    copy: 'העתקה',
    copyAll: 'העתקת הכל',
    copied: 'הועתק',
    call: 'חיוג',
    maps: 'פתיחה במפות',
    payableTo: 'לפקודת',
    payee: 'שם המוטב',
    atOffice: 'במשרד',
    hours: 'שעות פתיחה',
    fBank: 'בנק',
    fBranch: 'סניף',
    fAcc: 'מספר חשבון',
    fHolder: 'שם המוטב',
    fIban: 'IBAN',
    copyField: (field) => `העתקת ${field}`,
  },
  en: {
    ways: 'Ways to pay',
    waysJump: 'Ways to pay ↓',
    bank: 'Bank transfer',
    link: 'Payment link',
    cheque: 'Cheque',
    cash: 'Cash',
    phone: 'Phone',
    office: 'Office',
    pay: 'Pay',
    copy: 'Copy',
    copyAll: 'Copy all',
    copied: 'Copied',
    call: 'Call',
    maps: 'Open in Maps',
    payableTo: 'Payable to',
    payee: 'Payee',
    atOffice: 'At the office',
    hours: 'Opening hours',
    fBank: 'Bank',
    fBranch: 'Branch',
    fAcc: 'Account number',
    fHolder: 'Account holder',
    fIban: 'IBAN',
    copyField: (field) => `Copy ${field.toLowerCase()}`,
  },
};
