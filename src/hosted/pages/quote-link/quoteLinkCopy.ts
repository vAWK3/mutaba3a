import { browserLanguage, longDate, longInstant, type StatementLinkLanguage } from '../statement-link/statementLinkCopy';

/**
 * MUT-2214 (epic MUT-2005, MUT-2010): the public quote page speaks the quote's language, which can be Hebrew, so it
 * carries its own three-language deck as the statement page does (the portal's own deck follows the person, not the link).
 * Labels and actions only. Arabic is draft until Basel or a native reviewer approves (MUT-2226).
 */
export type QuoteLinkLanguage = StatementLinkLanguage;

export interface QuoteLinkCopy {
  dir: 'rtl' | 'ltr';
  title: string;
  notTaxDoc: string;
  validUntil: (date: string) => string;
  yourName: string;
  nameShort: string;
  acceptQuote: string;
  accepting: string;
  acceptedBy: (name: string, date: string) => string;
  expired: (date: string) => string;
  closed: string;
  notSaved: string;
  download: string;
  downloading: string;
  columns: readonly [string, string, string, string];
  net: string;
  vat: string;
  total: string;
  discount: string;
  offTitle: string;
  failed: string;
  retry: string;
  loading: string;
  made: string;
}

export const QUOTE_LINK_COPY: Readonly<Record<QuoteLinkLanguage, QuoteLinkCopy>> = {
  ar: {
    dir: 'rtl',
    title: 'عرض سعر',
    notTaxDoc: 'ليس مستندًا ضريبيًا',
    validUntil: (date) => `ساري حتى ${date}`,
    yourName: 'اسمك',
    nameShort: 'اكتب الاسم كاملًا',
    acceptQuote: 'قبول عرض السعر',
    accepting: 'يُحفظ…',
    acceptedBy: (name, date) => `قُبل · ${name} · ${date}`,
    expired: (date) => `انتهت صلاحية عرض السعر في ${date}.`,
    closed: 'لم يعد بالإمكان قبول عرض السعر.',
    notSaved: 'لم يُحفظ القبول. حاول مرة أخرى.',
    download: 'تحميل PDF',
    downloading: 'يُنشأ الملف…',
    columns: ['البند', 'الكمية', 'السعر', 'الصافي'],
    net: 'الصافي',
    vat: 'ضريبة القيمة المضافة',
    total: 'الإجمالي',
    discount: 'الخصم',
    offTitle: 'هذا الرابط لم يعد يعمل.',
    failed: 'تعذّر فتح عرض السعر.',
    retry: 'حاول مجددًا',
    loading: 'يُحمّل عرض السعر…',
    made: 'أُعدّ عبر MTB3A',
  },
  he: {
    dir: 'rtl',
    title: 'הצעת מחיר',
    notTaxDoc: 'אינו מסמך מס',
    validUntil: (date) => `בתוקף עד ${date}`,
    yourName: 'השם שלך',
    nameShort: 'נא להקליד שם מלא',
    acceptQuote: 'אישור הצעת המחיר',
    accepting: 'נשמר…',
    acceptedBy: (name, date) => `אושרה · ${name} · ${date}`,
    expired: (date) => `תוקף הצעת המחיר הסתיים ב-${date}.`,
    closed: 'לא ניתן עוד לאשר את הצעת המחיר.',
    notSaved: 'לא נשמר. נסו שוב.',
    download: 'הורדת PDF',
    downloading: 'הקובץ נוצר…',
    columns: ['פריט', 'כמות', 'מחיר', 'נטו'],
    net: 'נטו',
    vat: 'מע״מ',
    total: 'סה״כ',
    discount: 'הנחה',
    offTitle: 'הקישור הזה כבר לא פעיל.',
    failed: 'לא ניתן לפתוח את הצעת המחיר.',
    retry: 'נסו שוב',
    loading: 'הצעת המחיר נטענת…',
    made: 'הופק באמצעות MTB3A',
  },
  en: {
    dir: 'ltr',
    title: 'Quote',
    notTaxDoc: 'Not a tax document',
    validUntil: (date) => `Valid until ${date}`,
    yourName: 'Your name',
    nameShort: 'Type your full name',
    acceptQuote: 'Accept quote',
    accepting: 'Saving…',
    acceptedBy: (name, date) => `Accepted · ${name} · ${date}`,
    expired: (date) => `This quote expired on ${date}.`,
    closed: 'This quote can no longer be accepted.',
    notSaved: 'Not saved. Try again.',
    download: 'Download PDF',
    downloading: 'Making the file…',
    columns: ['Item', 'Qty', 'Price', 'Net'],
    net: 'Net',
    vat: 'VAT',
    total: 'Total',
    discount: 'Discount',
    offTitle: 'This link no longer works.',
    failed: 'The quote couldn’t be opened.',
    retry: 'Try again',
    loading: 'Loading the quote…',
    made: 'Prepared with MTB3A',
  },
};

/** When it was accepted: the day and 24-hour time of `at` in the viewer's zone; only the day the business gave when it marked it for another day. */
export function acceptedWhen(acceptance: { on: string; at: string; source: 'CUSTOMER' | 'OWNER' }, language: QuoteLinkLanguage): string {
  const local = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(acceptance.at));
  return acceptance.source === 'OWNER' && local !== acceptance.on ? longDate(acceptance.on, language) : longInstant(acceptance.at, language);
}

export { browserLanguage, longDate };
