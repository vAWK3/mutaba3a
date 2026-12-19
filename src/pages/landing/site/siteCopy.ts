import type { HelpLanguage } from '../../../content/help/types.ts';

/**
 * MUT-2020, 2021, 2022 (epic MUT-2005, W4 final): the website's Tools, Features and Blog interface text in Arabic,
 * English and Hebrew. Typed per language, so a missing string fails the typecheck. Draft until Basel or a native
 * reviewer approves (Arabic through docs/i18n/arabic-copy.md; the words follow docs/i18n/glossary.md: Arabic
 * «جاري», English "end of month", Hebrew שוטף; the Hebrew loanword never appears in Arabic or English).
 * Pure, so the prerender and `node --test` load it as is.
 */

export interface SiteCopy {
  nav: { tools: string; features: string; blog: string };
  tools: {
    index: string;
    indexDescription: string;
    vat: { title: string; line: string; description: string; question: string };
    due: { title: string; line: string; description: string; question: string };
    amount: string;
    exVat: string;
    incVat: string;
    vatLabel: string;
    total: string;
    rateFrom: string;
    enterAmount: string;
    invDate: string;
    days: string;
    countFrom: string;
    eom: string;
    fromInvoice: string;
    dueOn: string;
    invalidDate: string;
    example: string;
    how: string;
    eomHow: string;
    vatHow: string;
    copyResult: string;
    linkToResult: string;
    copied: string;
    /** `{day}` is the weekday's name. */
    weekday: string;
    weekdays: readonly [string, string, string, string, string, string, string];
    /** `{amount}` before VAT, `{vat}` the VAT, `{total}` the total. */
    vatSentence: string;
    /** `{date}` */
    dueSentence: string;
    issueWithDue: string;
  };
  features: {
    index: string;
    indexDescription: string;
    lead: string;
    worksOn: string;
    how: string;
    related: string;
  };
  blog: {
    index: string;
    indexDescription: string;
    lead: string;
    published: string;
    reviewedBy: string;
    lastReviewed: string;
    lastUpdated: string;
    none: string;
    search: string;
    all: string;
    answers: string;
    kinds: { tool: string; feature: string; post: string };
    noMatch: string;
  };
  cta: {
    line: string;
    getApp: string;
    appStore: string;
    googlePlay: string;
    scanQr: string;
    useWeb: string;
  };
}

export const SITE_COPY: Readonly<Record<HelpLanguage, SiteCopy>> = {
  ar: {
    nav: { tools: 'أدوات', features: 'الميزات', blog: 'المدونة' },
    tools: {
      index: 'أدوات',
      indexDescription: 'حاسبة ضريبة القيمة المضافة وحاسبة موعد الدفع، مجانًا وبلا حساب.',
      vat: {
        title: 'حاسبة ضريبة القيمة المضافة',
        line: 'المبلغ قبل الضريبة أو شاملها، بنسبة 18%.',
        description: 'احسب ضريبة القيمة المضافة بنسبة 18% من مبلغ قبل الضريبة أو شامل لها.',
        question: 'كم الضريبة على مبلغ؟ (18%)',
      },
      due: {
        title: 'حاسبة موعد الدفع',
        line: 'من آخر الشهر (جاري+) أو من تاريخ الفاتورة.',
        description: 'احسب موعد الدفع: جاري+30 أو جاري+60 أو عدد أيام من تاريخ الفاتورة.',
        question: 'متى يُدفع المبلغ؟ (جاري+)',
      },
      amount: 'المبلغ',
      exVat: 'قبل الضريبة',
      incVat: 'شامل الضريبة',
      vatLabel: 'الضريبة',
      total: 'المجموع',
      rateFrom: 'النسبة 18% منذ 1 كانون الثاني 2025',
      enterAmount: 'أدخل مبلغًا',
      invDate: 'تاريخ الفاتورة',
      days: 'المدة بالأيام',
      countFrom: 'العدّ من',
      eom: 'آخر الشهر (جاري)',
      fromInvoice: 'تاريخ الفاتورة',
      dueOn: 'موعد الدفع',
      invalidDate: 'أدخل تاريخًا صحيحًا',
      example: 'مثال',
      how: 'كيف يُحسب',
      eomHow: 'جاري+30 يبدأ العدّ من آخر يوم في شهر الفاتورة: فاتورة في 10 آذار ← 31 آذار + 30 يومًا = 30 نيسان.',
      vatHow: 'من المبلغ قبل الضريبة: الضريبة = المبلغ × 18%. من المبلغ الشامل: قبل الضريبة = المبلغ ÷ 1.18.',
      copyResult: 'نسخ النتيجة',
      linkToResult: 'رابط لهذه النتيجة',
      copied: 'تم النسخ',
      weekday: 'يوم {day}',
      weekdays: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
      vatSentence: 'قبل الضريبة {amount}، الضريبة {vat}، المجموع {total}',
      dueSentence: 'موعد الدفع: {date}',
      issueWithDue: 'أصدر فواتيرك بموعد دفع محسوب',
    },
    features: {
      index: 'الميزات',
      indexDescription: 'ما تفعله متابعة اليوم: المستندات والإيصالات وكشف الحساب والمحاسب.',
      lead: 'ما تفعله متابعة اليوم.',
      worksOn: 'على الهاتف والويب',
      how: 'كيف',
      related: 'ذات صلة',
    },
    blog: {
      index: 'المدونة',
      indexDescription: 'شرح قصير لأسئلة الضريبة والمستندات، يراجعه محاسب.',
      lead: 'شرح قصير، يراجعه محاسب.',
      published: 'نُشر',
      reviewedBy: 'راجعه',
      lastReviewed: 'آخر مراجعة',
      lastUpdated: 'آخر تحديث',
      none: 'لا مقالات بهذه اللغة بعد.',
      search: 'ابحث عن سؤال',
      all: 'الكل',
      answers: 'إجابات',
      kinds: { tool: 'أداة', feature: 'ميزة', post: 'مقال' },
      noMatch: 'لا نتائج',
    },
    cta: {
      line: 'تصدر فواتيرك وتتابع من دفع؟',
      getApp: 'حمّل التطبيق',
      appStore: 'App Store',
      googlePlay: 'Google Play',
      scanQr: 'امسح الرمز بهاتفك لتحميل التطبيق',
      useWeb: 'أو استعمله على الويب',
    },
  },
  en: {
    nav: { tools: 'Tools', features: 'Features', blog: 'Blog' },
    tools: {
      index: 'Tools',
      indexDescription: 'A VAT calculator and a payment due-date calculator, free and with no account.',
      vat: {
        title: 'VAT calculator',
        line: 'Before or including VAT, at 18%.',
        description: 'Work out VAT at 18% from an amount before VAT or including it.',
        question: 'How much VAT on an amount? (18%)',
      },
      due: {
        title: 'Payment due-date calculator',
        line: 'End of month + days, or from the invoice date.',
        description: 'Work out when an invoice is due: end of month + 30, end of month + 60, or days from the invoice date.',
        question: 'When is it paid? (end of month +)',
      },
      amount: 'Amount',
      exVat: 'Before VAT',
      incVat: 'Including VAT',
      vatLabel: 'VAT',
      total: 'Total',
      rateFrom: 'Rate 18% since 1 Jan 2025',
      enterAmount: 'Enter an amount',
      invDate: 'Invoice date',
      days: 'Days',
      countFrom: 'Count from',
      eom: 'End of month',
      fromInvoice: 'Invoice date',
      dueOn: 'Due date',
      invalidDate: 'Enter a valid date',
      example: 'Example',
      how: 'How it counts',
      eomHow: 'End of month + 30 starts counting on the last day of the invoice month: invoice on 10 Mar → 31 Mar + 30 days = 30 Apr.',
      vatHow: 'From a pre-VAT amount: VAT = amount × 18%. From a VAT-inclusive amount: before VAT = amount ÷ 1.18.',
      copyResult: 'Copy result',
      linkToResult: 'Link to this result',
      copied: 'Copied',
      weekday: 'a {day}',
      weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      vatSentence: 'Before VAT {amount}, VAT {vat}, total {total}',
      dueSentence: 'Due date: {date}',
      issueWithDue: 'Issue invoices with the due date set',
    },
    features: {
      index: 'Features',
      indexDescription: 'What MTB3A does today: documents, receipts, statements and your accountant.',
      lead: 'What MTB3A does today.',
      worksOn: 'On phone and web',
      how: 'How',
      related: 'Related',
    },
    blog: {
      index: 'Blog',
      indexDescription: 'Short explainers on tax and documents, reviewed by an accountant.',
      lead: 'Short explainers, reviewed by an accountant.',
      published: 'Published',
      reviewedBy: 'Reviewed by',
      lastReviewed: 'Last reviewed',
      lastUpdated: 'Last updated',
      none: 'No posts in this language yet.',
      search: 'Search a question',
      all: 'All',
      answers: 'Answers',
      kinds: { tool: 'Tool', feature: 'Feature', post: 'Article' },
      noMatch: 'No results',
    },
    cta: {
      line: 'Issue invoices and track who paid?',
      getApp: 'Get the app',
      appStore: 'App Store',
      googlePlay: 'Google Play',
      scanQr: 'Scan with your phone to get the app',
      useWeb: 'Or use it on the web',
    },
  },
  he: {
    nav: { tools: 'כלים', features: 'תכונות', blog: 'בלוג' },
    tools: {
      index: 'כלים',
      indexDescription: 'מחשבון מע״מ ומחשבון מועד תשלום, בחינם וללא חשבון.',
      vat: {
        title: 'מחשבון מע״מ',
        line: 'לפני מע״מ או כולל, בשיעור 18%.',
        description: 'חישוב מע״מ בשיעור 18% מסכום לפני מע״מ או כולל מע״מ.',
        question: 'כמה מע״מ על סכום? (18%)',
      },
      due: {
        title: 'מחשבון מועד תשלום',
        line: 'שוטף+ או מתאריך החשבונית.',
        description: 'חישוב מועד התשלום: שוטף+30, שוטף+60 או מספר ימים מתאריך החשבונית.',
        question: 'מתי משלמים? (שוטף+)',
      },
      amount: 'סכום',
      exVat: 'לפני מע״מ',
      incVat: 'כולל מע״מ',
      vatLabel: 'מע״מ',
      total: 'סה״כ',
      rateFrom: 'שיעור 18% מ-1 בינואר 2025',
      enterAmount: 'הזינו סכום',
      invDate: 'תאריך החשבונית',
      days: 'ימים',
      countFrom: 'סופרים מ',
      eom: 'סוף החודש (שוטף)',
      fromInvoice: 'תאריך החשבונית',
      dueOn: 'לתשלום עד',
      invalidDate: 'הזינו תאריך תקין',
      example: 'דוגמה',
      how: 'איך זה מחושב',
      eomHow: 'שוטף+30 מתחיל לספור מהיום האחרון בחודש החשבונית: חשבונית ב-10 במרץ ← 31 במרץ + 30 ימים = 30 באפריל.',
      vatHow: 'מסכום לפני מע״מ: מע״מ = סכום × 18%. מסכום כולל: לפני מע״מ = סכום ÷ 1.18.',
      copyResult: 'העתקת התוצאה',
      linkToResult: 'קישור לתוצאה',
      copied: 'הועתק',
      weekday: 'יום {day}',
      weekdays: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'],
      vatSentence: 'לפני מע״מ {amount}, מע״מ {vat}, סה״כ {total}',
      dueSentence: 'לתשלום עד: {date}',
      issueWithDue: 'להפיק חשבוניות עם מועד תשלום מחושב',
    },
    features: {
      index: 'תכונות',
      indexDescription: 'מה MTB3A עושה היום: מסמכים, קבלות, דף חשבון ורואה החשבון.',
      lead: 'מה MTB3A עושה היום.',
      worksOn: 'בטלפון ובאינטרנט',
      how: 'איך',
      related: 'קשור',
    },
    blog: {
      index: 'בלוג',
      indexDescription: 'הסברים קצרים על מיסים ומסמכים, בבדיקת רואה חשבון.',
      lead: 'הסברים קצרים, בבדיקת רואה חשבון.',
      published: 'פורסם',
      reviewedBy: 'נבדק על ידי',
      lastReviewed: 'נבדק לאחרונה',
      lastUpdated: 'עודכן לאחרונה',
      none: 'אין עדיין מאמרים בשפה הזו.',
      search: 'חיפוש שאלה',
      all: 'הכל',
      answers: 'תשובות',
      kinds: { tool: 'כלי', feature: 'תכונה', post: 'מאמר' },
      noMatch: 'אין תוצאות',
    },
    cta: {
      line: 'מפיקים חשבוניות ועוקבים מי שילם?',
      getApp: 'להורדת האפליקציה',
      appStore: 'App Store',
      googlePlay: 'Google Play',
      scanQr: 'סרקו בטלפון כדי להוריד את האפליקציה',
      useWeb: 'או השתמשו בו בדפדפן',
    },
  },
};
