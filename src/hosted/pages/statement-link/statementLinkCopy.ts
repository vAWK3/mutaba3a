/**
 * MUT-665 (D17): the live statement page speaks the link's language, which can be Hebrew. The portal's own i18n has
 * no Hebrew yet (ADR-354 is accepted, MUT-682 not built), so this one public page carries its own three-language copy,
 * the same words as the statement PDF (server/src/statements/pdf/labels.ts). Labels and actions only.
 */
export type StatementLinkLanguage = 'ar' | 'he' | 'en';

export interface StatementLinkCopy {
  dir: 'rtl' | 'ltr';
  title: string;
  balanceOwed: string;
  inCredit: string;
  asOf: (date: string) => string;
  download: string;
  downloading: string;
  notTax: string;
  made: string;
  opening: string;
  earlierHidden: string;
  columns: readonly [string, string, string, string, string, string];
  offTitle: string;
  offBody: (business: string | null) => string;
  failed: string;
  retry: string;
  loading: string;
}

export const STATEMENT_LINK_COPY: Readonly<Record<StatementLinkLanguage, StatementLinkCopy>> = {
  ar: {
    dir: 'rtl',
    title: 'كشف حساب',
    balanceOwed: 'الرصيد المستحق',
    inCredit: 'رصيد دائن للعميل',
    asOf: (date) => `محدّث حتى ${date}`,
    download: 'تنزيل PDF',
    downloading: 'يُنشأ الملف…',
    notTax: 'كشف حساب للاطلاع · ليس مستنداً ضريبياً',
    made: 'أُعدّ عبر MTB3A · mtb3a.com',
    opening: 'رصيد افتتاحي',
    earlierHidden: 'الحركات الأقدم ضمن الرصيد الافتتاحي',
    columns: ['التاريخ', 'الحركة', 'المستند', 'مدين', 'دائن', 'الرصيد'],
    offTitle: 'هذا الرابط لم يعد فعّالاً',
    offBody: (business) => (business ? `تواصل مع ${business}.` : 'تواصل مع الجهة التي أرسلت الرابط.'),
    failed: 'تعذّر فتح الكشف.',
    retry: 'حاول مجدداً',
    loading: 'يُحمّل الكشف…',
  },
  he: {
    dir: 'rtl',
    title: 'דף חשבון',
    balanceOwed: 'יתרה לתשלום',
    inCredit: 'יתרת זכות ללקוח',
    asOf: (date) => `מעודכן ל-${date}`,
    download: 'הורדת PDF',
    downloading: 'הקובץ נוצר…',
    notTax: 'דף חשבון לעיון · אינו מסמך מס',
    made: 'הופק באמצעות MTB3A · mtb3a.com',
    opening: 'יתרת פתיחה',
    earlierHidden: 'תנועות מוקדמות יותר כלולות ביתרת הפתיחה',
    columns: ['תאריך', 'תנועה', 'מסמך', 'חובה', 'זכות', 'יתרה'],
    offTitle: 'הקישור הזה כבר לא פעיל',
    offBody: (business) => (business ? `פנו אל ${business}.` : 'פנו אל מי ששלח את הקישור.'),
    failed: 'לא ניתן לפתוח את דף החשבון.',
    retry: 'נסו שוב',
    loading: 'דף החשבון נטען…',
  },
  en: {
    dir: 'ltr',
    title: 'Statement',
    balanceOwed: 'Balance owed',
    inCredit: 'Client in credit',
    asOf: (date) => `Up to date as of ${date}`,
    download: 'Download PDF',
    downloading: 'Making the file…',
    notTax: 'Statement for information · not a tax document',
    made: 'Prepared with MTB3A · mtb3a.com',
    opening: 'Opening balance',
    earlierHidden: 'Earlier movements are in the opening balance',
    columns: ['Date', 'Movement', 'Document', 'Debit', 'Credit', 'Balance'],
    offTitle: 'This statement link is no longer active',
    offBody: (business) => (business ? `Contact ${business}.` : 'Contact whoever sent you the link.'),
    failed: 'The statement couldn’t be opened.',
    retry: 'Try again',
    loading: 'Loading the statement…',
  },
};

/** Before the statement says its language (loading, the off page), the page follows the browser's. */
export function browserLanguage(languages: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages): StatementLinkLanguage {
  for (const tag of languages) {
    const primary = tag.toLowerCase().split('-')[0];
    if (primary === 'ar' || primary === 'he' || primary === 'en') return primary;
    if (primary === 'iw') return 'he';
  }
  return 'ar';
}

const LOCALES: Record<StatementLinkLanguage, string> = { ar: 'ar-PS-u-nu-latn', he: 'he-IL', en: 'en-GB' };

/** "30 تشرين الثاني 2026": Levantine Arabic months (MUT-587), Latin digits. */
export function longDate(iso: string, language: StatementLinkLanguage): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALES[language], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y!, m! - 1, d!)));
}
