import type { DocumentLanguage } from '../../issuing/labels.js';
import { EXPORT_TERMS } from '../../export-terms/terms.js';
import type { Currency } from '../../money.js';

/**
 * MUT-665: the words printed on a client statement, per language. Formal register, as the issued documents (MUT-640).
 * Hebrew wording is Basel's (D16): "כרטסת לקוח" with "דף חשבון לעיון · אינו מסמך מס". The business's dealer line reuses
 * the issued documents' `PDF_LABELS.issuerId`. MUT-1206: the money words (charge, payment, reversal, refund, credit note)
 * come from the export terms map (ADR-426), the same words the period pack and the statement CSV print. Neither app has a Hebrew interface: Hebrew lives here and in the live page.
 */
export interface StatementLabels {
  title: string;
  notTax: string;
  notTaxShort: string;
  to: string;
  period: string;
  allMovements: string;
  currency: (name: string) => string;
  issued: (date: string) => string;
  printed: (at: string) => string;
  /** Client layout columns: date, movement, document, debit, credit, balance. */
  clientColumns: readonly [string, string, string, string, string, string];
  /** Accountant layout columns: date, entry no., movement, document type, document no., due, debit, credit, balance. */
  accountantColumns: readonly [string, string, string, string, string, string, string, string, string];
  opening: string;
  totals: string;
  totalsClosing: string;
  carriedForward: string;
  carriedNext: string;
  owedAsOf: (date: string) => string;
  inCreditAsOf: (date: string) => string;
  qr: string;
  checkedBy: string;
  footer: string;
  page: (n: number, of: number) => string;
  // Movements
  charge: string;
  installment: (position: number, of: number) => string;
  retainer: (month: string) => string;
  contingencyFee: string;
  credit: string;
  payment: string;
  reversal: string;
  /** MUT-1830: a bounced cheque's reversal line, before its number and bank. */
  chequeBounced: string;
  refund: string;
  currencies: Readonly<Record<Currency, string>>;
}

export const STATEMENT_LABELS: Readonly<Record<DocumentLanguage, StatementLabels>> = {
  he: {
    title: 'כרטסת לקוח',
    notTax: 'דף חשבון לעיון · אינו מסמך מס',
    notTaxShort: 'אינו מסמך מס',
    to: 'לכבוד',
    period: 'תקופה',
    allMovements: 'כל התנועות',
    currency: (name) => `מטבע: ${name}`,
    issued: (date) => `תאריך הפקה: ${date}`,
    printed: (at) => `הודפס ב-${at}`,
    clientColumns: ['תאריך', 'תנועה', 'מסמך', 'חובה', 'זכות', 'יתרה'],
    accountantColumns: ['תאריך', 'מס׳ פעולה', 'תנועה', 'סוג מסמך', 'מס׳ מסמך', 'תאריך פירעון', 'חובה', 'זכות', 'יתרה'],
    opening: 'יתרת פתיחה',
    totals: 'סה"כ',
    totalsClosing: 'סה"כ ויתרת סגירה',
    carriedForward: 'מועבר מהעמוד הקודם',
    carriedNext: 'מועבר לעמוד הבא',
    owedAsOf: (date) => `יתרה לתשלום נכון ל-${date}`,
    inCreditAsOf: (date) => `יתרת זכות ללקוח נכון ל-${date}`,
    qr: 'סרקו את הקוד לפתיחת דף החשבון המעודכן',
    checkedBy: 'נבדק על ידי / חותמת',
    footer: 'הופק באמצעות MTB3A',
    page: (n, of) => `עמוד ${n} מתוך ${of}`,
    charge: EXPORT_TERMS.he.accountsReceivable,
    installment: (position, of) => `תשלום ${position} מתוך ${of}`,
    retainer: (month) => `ריטיינר · ${month}`,
    contingencyFee: 'שכר הצלחה',
    credit: EXPORT_TERMS.he.creditNote,
    payment: EXPORT_TERMS.he.cashReceipts,
    reversal: EXPORT_TERMS.he.receiptReversed,
    chequeBounced: "צ'ק חוזר",
    refund: EXPORT_TERMS.he.refund,
    currencies: { ILS: 'שקל חדש (₪)', USD: 'דולר אמריקאי ($)', EUR: 'אירו (€)', JOD: 'דינר ירדני (JD)' },
  },
  ar: {
    title: 'بطاقة حساب الزبون',
    notTax: 'كشف حساب للاطلاع · ليس مستنداً ضريبياً',
    notTaxShort: 'ليس مستنداً ضريبياً',
    to: 'إلى',
    period: 'الفترة',
    allMovements: 'كل الحركات',
    currency: (name) => `العملة: ${name}`,
    issued: (date) => `تاريخ الإصدار: ${date}`,
    printed: (at) => `طُبع ${at}`,
    clientColumns: ['التاريخ', 'الحركة', 'المستند', 'مدين', 'دائن', 'الرصيد'],
    accountantColumns: ['التاريخ', 'رقم القيد', 'الحركة', 'نوع المستند', 'رقم المستند', 'الاستحقاق', 'مدين', 'دائن', 'الرصيد'],
    opening: 'رصيد افتتاحي',
    totals: 'المجموع',
    totalsClosing: 'المجموع والرصيد الختامي',
    carriedForward: 'منقول من الصفحة السابقة',
    carriedNext: 'يُنقل إلى الصفحة التالية',
    owedAsOf: (date) => `الرصيد المستحق حتى ${date}`,
    inCreditAsOf: (date) => `رصيد دائن للزبون حتى ${date}`,
    qr: 'امسح الرمز لفتح الكشف الحي',
    checkedBy: 'دُقّق بواسطة / الختم',
    footer: 'أُعدّ عبر MTB3A',
    page: (n, of) => `صفحة ${n} من ${of}`,
    charge: EXPORT_TERMS.ar.accountsReceivable,
    installment: (position, of) => `دفعة ${position} من ${of}`,
    retainer: (month) => `اشتراك شهري · ${month}`,
    contingencyFee: 'أتعاب نجاح',
    credit: EXPORT_TERMS.ar.creditNote,
    payment: EXPORT_TERMS.ar.cashReceipts,
    reversal: EXPORT_TERMS.ar.receiptReversed,
    chequeBounced: 'شيك مرتد',
    refund: EXPORT_TERMS.ar.refund,
    currencies: { ILS: 'شيكل جديد (₪)', USD: 'دولار أمريكي ($)', EUR: 'يورو (€)', JOD: 'دينار أردني (JD)' },
  },
  en: {
    title: 'Client ledger card',
    notTax: 'Statement for information · not a tax document',
    notTaxShort: 'Not a tax document',
    to: 'To',
    period: 'Period',
    allMovements: 'All movements',
    currency: (name) => `Currency: ${name}`,
    issued: (date) => `Issued: ${date}`,
    printed: (at) => `Printed ${at}`,
    clientColumns: ['Date', 'Movement', 'Document', 'Debit', 'Credit', 'Balance'],
    accountantColumns: ['Date', 'Entry no.', 'Movement', 'Document type', 'Document no.', 'Due', 'Debit', 'Credit', 'Balance'],
    opening: 'Opening balance',
    totals: 'Totals',
    totalsClosing: 'Totals and closing balance',
    carriedForward: 'Carried forward from the previous page',
    carriedNext: 'Carried to the next page',
    owedAsOf: (date) => `Balance owed as of ${date}`,
    inCreditAsOf: (date) => `Client in credit as of ${date}`,
    qr: 'Scan to open the live statement',
    checkedBy: 'Checked by / stamp',
    footer: 'Prepared with MTB3A',
    page: (n, of) => `Page ${n} of ${of}`,
    charge: EXPORT_TERMS.en.accountsReceivable,
    installment: (position, of) => `Installment ${position} of ${of}`,
    retainer: (month) => `Retainer · ${month}`,
    contingencyFee: 'Contingency fee',
    credit: EXPORT_TERMS.en.creditNote,
    payment: EXPORT_TERMS.en.cashReceipts,
    reversal: EXPORT_TERMS.en.receiptReversed,
    chequeBounced: 'Cheque bounced',
    refund: EXPORT_TERMS.en.refund,
    currencies: { ILS: 'new shekel (₪)', USD: 'US dollar ($)', EUR: 'euro (€)', JOD: 'Jordanian dinar (JD)' },
  },
};

/** The currency's sign printed beside an amount: after the number in Hebrew and Arabic, before it in English (D-PDF4). */
export const CURRENCY_SIGNS: Readonly<Record<Currency, string>> = { ILS: '₪', USD: '$', EUR: '€', JOD: 'JD' };
