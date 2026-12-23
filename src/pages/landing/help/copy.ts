import type { HelpCluster, HelpLanguage, HelpPageType } from '../../../content/help/types.ts';

/**
 * MUT-692: the help centre's own interface text (ux.md §6), in Arabic, English and Hebrew. The landing's dictionaries
 * stay Arabic and English (MUT-686 widens the app's `Language`; the website keeps Hebrew to /he/help), so help reads
 * its words from here, typed per language: a missing string in any language fails the typecheck. Pure, so the
 * prerender and `node --test` load it as is.
 *
 * Arabic says «متابعة», English and Hebrew say MTB3A. Hebrew is formal (impersonal forms), terms per MUT-683's glossary.
 * The signup button always says Create an account, never a plan's name (MUT-692 AC, ux.md conflict 1).
 */

export const SUPPORT_EMAIL = 'info@mtb3a.com';

export interface HelpCopy {
  help: string;
  helpCentre: string;
  /** The index page's meta description. */
  indexDescription: string;
  signIn: string;
  signup: string;
  signupShort: string;
  request: string;
  langLabel: string;
  skip: string;
  breadcrumb: string;
  newTab: string;
  inTopic: string;
  /** `{date}` */
  reviewed: string;
  /** MUT-2272: from a review desk approval only: the consented name (and title) and the day. */
  reviewedBy: string;
  /** Between the name and the professional title. */
  nameTitleSep: string;
  /** `{date}` */
  asOf: string;
  prevails: string;
  source: string;
  contact: string;
  notFound: string;
  toHelp: string;
  /** The how-to page's line for a feature that is per-account for now (MUT-678). */
  onRequest: string;
  types: Readonly<Record<HelpPageType, string>>;
  clusters: Readonly<Record<HelpCluster, string>>;
  questions: string;
  footer: { home: string; privacy: string; terms: string };
  /** Hebrew only: a page that exists in Arabic and English, and the index's line for topics without Hebrew. */
  notInLanguage?: string;
  alsoIn?: string;
  crashTitle: string;
  crashReload: string;
}

export const HELP_COPY: Readonly<Record<HelpLanguage, HelpCopy>> = {
  ar: {
    help: 'مساعدة',
    helpCentre: 'مركز المساعدة',
    indexDescription: 'رقم التخصيص وسلطة الضرائب، والمستندات التي تُصدرها، وإيصالات المصاريف.',
    signIn: 'سجّل الدخول',
    signup: 'أنشئ حسابًا',
    signupShort: 'أنشئ حسابًا',
    request: 'اطلب حسابًا',
    langLabel: 'تغيير اللغة',
    skip: 'تخطَّ إلى المحتوى الرئيسي',
    breadcrumb: 'مسار التنقل',
    newTab: '(يُفتح في علامة تبويب جديدة)',
    inTopic: 'في هذا الموضوع',
    reviewed: 'آخر مراجعة: {date}',
    reviewedBy: 'المراجعة: {who}، {date}',
    nameTitleSep: '، ',
    asOf: 'كما في {date}، وفق سلطة الضرائب:',
    prevails: 'النص الرسمي لسلطة الضرائب هو المرجع.',
    source: 'المصدر',
    contact: 'للتواصل:',
    notFound: 'الصفحة غير موجودة',
    toHelp: 'إلى مركز المساعدة',
    onRequest: 'متاحة عند الطلب',
    types: { explainer: 'شرح', qa: 'أسئلة', howto: 'خطوات' },
    clusters: { allocation: 'رقم التخصيص وسلطة الضرائب', documents: 'المستندات التي تُصدرها', receipts: 'إيصالات المصاريف' },
    questions: 'الأسئلة',
    footer: { home: 'متابعة', privacy: 'الخصوصية', terms: 'الشروط' },
    crashTitle: 'تعذّر عرض الصفحة',
    crashReload: 'أعد التحميل',
  },
  en: {
    help: 'Help',
    helpCentre: 'Help centre',
    indexDescription: 'Allocation numbers and the Tax Authority, the documents you issue, and expense receipts.',
    signIn: 'Sign in',
    signup: 'Create an account',
    signupShort: 'Sign up',
    request: 'Request an account',
    langLabel: 'Switch language',
    skip: 'Skip to main content',
    breadcrumb: 'Breadcrumb',
    newTab: '(opens in a new tab)',
    inTopic: 'In this topic',
    reviewed: 'Last reviewed: {date}',
    reviewedBy: 'Reviewed by {who}, {date}',
    nameTitleSep: ', ',
    asOf: 'As of {date}, per the Tax Authority:',
    prevails: "The Tax Authority's own text prevails.",
    source: 'Source',
    contact: 'Contact:',
    notFound: 'Page not found',
    toHelp: 'Go to Help',
    onRequest: 'Available on request',
    types: { explainer: 'Explainer', qa: 'Questions', howto: 'Steps' },
    clusters: { allocation: 'Allocation numbers and the Tax Authority', documents: 'Documents you issue', receipts: 'Expense receipts' },
    questions: 'Questions',
    footer: { home: 'MTB3A', privacy: 'Privacy', terms: 'Terms' },
    crashTitle: "This page couldn't be shown",
    crashReload: 'Reload',
  },
  he: {
    help: 'עזרה',
    helpCentre: 'מרכז העזרה',
    indexDescription: 'מספר הקצאה ורשות המסים, והמסמכים שמפיקים ללקוחות.',
    signIn: 'התחברות',
    signup: 'פתיחת חשבון',
    signupShort: 'הרשמה',
    request: 'בקשת חשבון',
    langLabel: 'החלפת שפה',
    skip: 'דילוג לתוכן הראשי',
    breadcrumb: 'נתיב ניווט',
    newTab: '(נפתח בכרטיסייה חדשה)',
    inTopic: 'בנושא הזה',
    reviewed: 'נבדק לאחרונה: {date}',
    reviewedBy: 'נבדק על ידי {who}, {date}',
    nameTitleSep: ', ',
    asOf: 'נכון ל-{date}, לפי רשות המסים:',
    prevails: 'הנוסח של רשות המסים הוא הקובע.',
    source: 'מקור',
    contact: 'לפניות:',
    notFound: 'הדף לא נמצא',
    toHelp: 'למרכז העזרה',
    onRequest: 'זמין לפי בקשה',
    types: { explainer: 'הסבר', qa: 'שאלות', howto: 'שלבים' },
    clusters: { allocation: 'מספר הקצאה ורשות המסים', documents: 'מסמכים שמפיקים ללקוחות', receipts: 'קבלות על הוצאות' },
    questions: 'שאלות',
    footer: { home: 'MTB3A', privacy: 'פרטיות', terms: 'תנאים' },
    notInLanguage: 'הדף הזה קיים בערבית ובאנגלית',
    alsoIn: 'נושאים נוספים בערבית ובאנגלית:',
    crashTitle: 'לא ניתן להציג את הדף',
    crashReload: 'טעינה מחדש',
  },
};

/** Each language's name in its own script, for the switch (each link carries its own `lang`). */
export const LANGUAGE_NAMES: Readonly<Record<HelpLanguage, { short: string; full: string }>> = {
  ar: { short: 'ع', full: 'العربية' },
  en: { short: 'EN', full: 'English' },
  he: { short: 'עב', full: 'עברית' },
};

/** Levantine month names (DESIGN.md, ADR-253): never يناير…ديسمبر. */
const MONTHS: Readonly<Record<HelpLanguage, readonly string[]>> = {
  ar: ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  he: ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'],
};

/**
 * `iso` (YYYY-MM-DD) as the page shows it: Western digits in every language, the month by name ("15 تشرין الثاني
 * 2026", "15 November 2026", "15 בנובמבר 2026"). A fixed table, not Intl, so the prerender writes the same text in
 * every browser build.
 */
export function formatHelpDate(iso: string, language: HelpLanguage): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) throw new Error(`formatHelpDate: "${iso}" is not YYYY-MM-DD`);
  const [, year, month, day] = match;
  const name = MONTHS[language][Number(month) - 1];
  if (!name) throw new Error(`formatHelpDate: "${iso}" has no month ${month}`);
  return `${Number(day)} ${name} ${year}`;
}

/** `template` with `{name}` filled. */
export function fill(template: string, vars: Readonly<Record<string, string>>): string {
  return Object.entries(vars).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), template);
}
