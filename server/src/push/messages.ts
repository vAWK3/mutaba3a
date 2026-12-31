import { inquiryRecord, shortDate } from '../support/inquiry-words.js';
import type { UserLocale } from '../repositories/ports.js';
import { SUPPORT_CATEGORIES } from '../support/priority.js';
import { SUPPORT_CATEGORY_LABEL } from '../email/templates/support-copy.js';
import { monthName } from '../statements/pdf/model.js';
import type { PushKind } from './ports.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { PAPER_KINDS } from '../business-papers/papers.js';

/**
 * MUT-780 (ADR-352): the words of each push, Arabic, English and Hebrew, minimal. Never an address or an amount. Names only
 * where Basel allowed them (MUT-1815 and MUT-1853 override ADR-352 / ADR-300 d3 for the accountant's and the client's name).
 */
export interface PushCopy {
  title: string;
  body: string;
}

type Vars = Readonly<Record<string, number>>;

/** MUT-2010: the quote's printed number (QT-0012), left to right inside any text. */
const quoteLabel = (v: Vars) => `\u2066${documentNumberLabel('QUOTE', v.number ?? 0)}\u2069`;

/** MUT-2012: «<kind label>» expires in n days, or expired (n = 0). */
function paperLine(locale: 'ar' | 'en' | 'he', v: Vars): string {
  const label = PAPER_KINDS[v.kind ?? -1]?.labels[locale] ?? { ar: 'مستند المصلحة', en: 'A business paper', he: 'מסמך עסקי' }[locale];
  const days = v.days ?? 0;
  if (locale === 'ar') return days <= 0 ? `انتهت صلاحية ${label}` : `تنتهي صلاحية ${label} خلال ${days === 1 ? 'يوم واحد' : days === 2 ? 'يومين' : `${days} ${days <= 10 ? 'أيام' : 'يومًا'}`}`;
  if (locale === 'he') return days <= 0 ? `התוקף של ${label} פג` : `התוקף של ${label} יפוג בעוד ${days} ימים`;
  return days <= 0 ? `${label} has expired` : `${label} expires in ${days} days`;
}

const EN_TITLE = 'MTB3A';
const AR_TITLE = 'متابعة';
const HE_TITLE = 'MTB3A';

/** Arabic counted noun: 1, 2, 3 to 10, 11 and over. */
function arClients(n: number): string {
  if (n === 1) return 'عميل واحد لم يستلم حسابه';
  if (n === 2) return 'عميلان لم يستلما حسابيهما';
  if (n <= 10) return `${n} عملاء لم يستلموا حساباتهم`;
  return `${n} عميلًا لم يستلموا حساباتهم`;
}

/** MUT-2339: the deck's plural forms: 1, 2, 3 to 10, 11 and over. */
function arReminders(n: number): string {
  if (n === 1) return 'تذكير واحد';
  if (n === 2) return 'تذكيران';
  if (n <= 10) return `${n} تذكيرات`;
  return `${n} تذكيرًا`;
}

/** MUT-1391: 1, 2, 3 to 10, 11 and over, as the object of «sent». */
function arSentRows(n: number): string {
  if (n === 1) return 'سطرًا واحدًا';
  if (n === 2) return 'سطرين';
  if (n % 100 >= 3 && n % 100 <= 10) return `${n} أسطر`;
  return n % 100 >= 11 ? `${n} سطرًا` : `${n} سطر`;
}

/** Hebrew counted noun (D9): one, two, and everything else (ICU `one`, `two`, `other`); gender-neutral (D15). */
function heCustomers(n: number): string {
  if (n === 1) return 'לקוח אחד עדיין לא קיבל את החשבון שלו';
  if (n === 2) return 'שני לקוחות עדיין לא קיבלו את החשבון שלהם';
  return `${n} לקוחות עדיין לא קיבלו את החשבון שלהם`;
}

/** MUT-2525 (words.md, drafts until Basel approves): expenses waiting for the reader's approval, by count. */
function approvalsWaitingLine(locale: UserLocale, n: number): string {
  if (locale === 'ar') return n === 1 ? 'مصروف بانتظار الاعتماد' : n === 2 ? 'مصروفان بانتظار الاعتماد' : n % 100 >= 3 && n % 100 <= 10 ? `${n} مصروفات بانتظار الاعتماد` : `${n} مصروفًا بانتظار الاعتماد`;
  if (locale === 'he') return n === 1 ? 'הוצאה אחת ממתינה לאישור' : `${n} הוצאות ממתינות לאישור`;
  return n === 1 ? '1 expense waits for approval' : `${n} expenses wait for approval`;
}

/** MUT-2525 (words.md, drafts): the decision on the reader's own expense; never an amount or the reason. */
function expenseDecidedLine(locale: UserLocale, v: Vars): string {
  const n = v.count ?? 1;
  if (v.returned === 1) return { ar: 'أُعيد المصروف للتصحيح', he: 'ההוצאה הוחזרה לתיקון', en: 'Expense sent back' }[locale];
  if (locale === 'ar') return n === 1 ? 'اعتُمد المصروف' : n === 2 ? 'اعتُمد مصروفان' : n % 100 >= 3 && n % 100 <= 10 ? `اعتُمدت ${n} مصروفات` : `اعتُمد ${n} مصروفًا`;
  if (locale === 'he') return n === 1 ? 'ההוצאה אושרה' : `${n} הוצאות אושרו`;
  return n === 1 ? 'Expense approved' : `${n} expenses approved`;
}

/** MUT-2523 (drafts until Basel approves): invoice copies that arrived by email, by count. */
function invoicesArrivedLine(locale: UserLocale, n: number): string {
  if (locale === 'ar') return n === 1 ? 'وصلت فاتورة' : n === 2 ? 'وصلت فاتورتان' : n % 100 >= 3 && n % 100 <= 10 ? `وصلت ${n} فواتير` : `وصلت ${n} فاتورة`;
  if (locale === 'he') return n === 1 ? 'התקבלה חשבונית' : `התקבלו ${n} חשבוניות`;
  return n === 1 ? '1 invoice arrived' : `${n} invoices arrived`;
}

/** MUT-1215: `days` is the days left (the Jerusalem calendar); 1 or less says "tomorrow". Dates and counts only, no amount. */
function pilotEndCopy(locale: UserLocale, days: number): PushCopy {
  const n = Math.max(1, Math.trunc(days));
  if (locale === 'ar') return { title: AR_TITLE, body: n === 1 ? 'تنتهي تجربتك غدًا' : n === 2 ? 'تنتهي تجربتك بعد يومين' : `تنتهي تجربتك بعد ${n} ${n <= 10 ? 'أيام' : 'يومًا'}` };
  if (locale === 'he') return { title: HE_TITLE, body: n === 1 ? 'הפיילוט שלך מסתיים מחר' : n === 2 ? 'הפיילוט שלך מסתיים בעוד יומיים' : `הפיילוט שלך מסתיים בעוד ${n} ימים` };
  return { title: EN_TITLE, body: n === 1 ? 'Your pilot ends tomorrow' : `Your pilot ends in ${n} days` };
}

/** MUT-1355 (ADR-469): the accountant's after-pilot trial: days before its last day, or 0 once it ended (now on Starter). */
function accountantTrialCopy(locale: UserLocale, days: number): PushCopy {
  const n = Math.max(0, Math.trunc(days));
  if (locale === 'ar') return { title: AR_TITLE, body: n === 0 ? 'انتهت تجربتك المجانية · أنت على برنامج البداية' : n === 1 ? 'تنتهي تجربتك المجانية غدًا' : n === 2 ? 'تنتهي تجربتك المجانية بعد يومين' : `تنتهي تجربتك المجانية بعد ${n} ${n <= 10 ? 'أيام' : 'يومًا'}` };
  if (locale === 'he') return { title: HE_TITLE, body: n === 0 ? 'הניסיון החינמי הסתיים · החשבון במסלול התחלה' : n === 1 ? 'הניסיון החינמי מסתיים מחר' : n === 2 ? 'הניסיון החינמי מסתיים בעוד יומיים' : `הניסיון החינמי מסתיים בעוד ${n} ימים` };
  return { title: EN_TITLE, body: n === 0 ? "Your free trial ended · You're on Starter" : n === 1 ? 'Your free trial ends tomorrow' : `Your free trial ends in ${n} days` };
}

/** MUT-1374: the category by its index in SUPPORT_CATEGORIES (a push's vars are numbers). */
const categoryOf = (locale: UserLocale, v: Vars) => SUPPORT_CATEGORY_LABEL[locale][SUPPORT_CATEGORIES[Math.trunc(v.category ?? 0)] ?? 'other'];
/** MUT-1245: stages 3 and 4 are a call: booked by the person, and 30 minutes away. Stage 5: a new thread that isn't P1. */
const ALERT_STAGE: Record<UserLocale, readonly [string, string, string, string, string, string]> = {
  ar: ['رسالة جديدة P1', 'الرد يقترب من موعده', 'تأخر الرد', 'حُجزت مكالمة', 'مكالمة بعد 30 دقيقة', 'رسالة جديدة'],
  en: ['New P1 message', 'Reply due soon', 'Reply late', 'Call booked', 'Call in 30 minutes', 'New message'],
  he: ['פנייה חדשה P1', 'המענה מתקרב למועדו', 'המענה מאחר', 'נקבעה שיחה', 'שיחה בעוד 30 דקות', 'פנייה חדשה'],
};
const REPLY_TITLE: Record<UserLocale, string> = { ar: 'رد من دعم MTB3A', en: 'Reply from MTB3A support', he: 'תשובה מהתמיכה של MTB3A' };
const supportAlertCopy = (locale: UserLocale, v: Vars): PushCopy => ({ title: ALERT_STAGE[locale][Math.min(ALERT_STAGE[locale].length - 1, Math.max(0, Math.trunc(v.stage ?? 0)))]!, body: categoryOf(locale, v) });
const supportReplyCopy = (locale: UserLocale, v: Vars): PushCopy => ({ title: REPLY_TITLE[locale], body: categoryOf(locale, v) });

type Names = Readonly<Record<string, string>>;
/** MUT-1853: "‹profile›: " before the line, or nothing when no name was given. */
const profileLead = (n: Names) => (n.profile?.trim() ? `${n.profile.trim()}: ` : '');
/** MUT-1815: the sender's name, or the generic word when there is none (never an empty «من»). */
const senderOf = (n: Names) => n.sender?.trim() ?? '';
const senderOr = (n: Names, generic: string) => senderOf(n) || generic;
/** Arabic and Hebrew: the name in a bidi isolate, so a Latin name's punctuation stays with it. */
const rtlSender = (n: Names) => (senderOf(n) ? `\u2068${senderOf(n)}\u2069` : '');

/** A bare name in a bidi isolate. */
const rtlName = (name: string) => `\u2068${name.trim()}\u2069`;

/** MUT-2575: the client's name and the month, «تشرين الثاني 2026»; the line reads without either. */
function hoursLine(locale: 'ar' | 'en' | 'he', v: Vars, n: Names): string {
  const month = v.year && v.month ? monthName(`${v.year}-${String(v.month).padStart(2, '0')}`, locale) : null;
  const client = n.client?.trim() ? (locale === 'en' ? n.client.trim() : rtlName(n.client)) : null;
  if (locale === 'ar') return `وصلت ساعات العمل${month ? ` عن ${month}` : ''}${client ? `: ${client}` : ''}`;
  if (locale === 'he') return `${client ? `${client}: ` : ''}התקבלו שעות העבודה${month ? ` לחודש ${month}` : ''}`;
  return `${client ? `${client}: hours` : 'Hours'}${month ? ` for ${month}` : ''} are in`;
}

/** MUT-1563: «سؤال عن مصروف 12 كانون الأول», «… عن فاتورة ضريبية 1043»: the record as a push or a subject names it. */
const inquiryBody = (locale: UserLocale, n: Names, lead: { ar: string; en: string; he: string }, withDate = true): string => {
  const record = inquiryRecord(locale, { kind: n.kind ?? 'expense', number: n.number || null });
  const date = withDate && !n.number && n.date ? shortDate(locale, n.date) : '';
  return `${lead[locale]}${record}${date ? (locale === 'ar' ? ` ${date}` : `, ${date}`) : ''}`;
};
const inquiriesCount = (locale: UserLocale, count: number): string => (locale === 'ar' ? `${count === 2 ? 'سؤالان' : count <= 10 ? `${count} أسئلة` : `${count} سؤالًا`} عن دفاترك` : locale === 'he' ? `${count} שאלות על הספרים שלכם` : `${count} questions about your books`);
const inquiryCopy = (locale: UserLocale) => (v: Vars, n: Names): PushCopy => ({
  title: senderOr(n, locale === 'ar' ? AR_TITLE : locale === 'he' ? HE_TITLE : EN_TITLE),
  body: v.reply ? inquiryBody(locale, n, { ar: 'ردّ جديد على سؤال عن ', en: 'New reply about ', he: 'תשובה חדשה על ' }, false) : (v.count ?? 1) > 1 ? inquiriesCount(locale, Math.trunc(v.count!)) : inquiryBody(locale, n, { ar: 'سؤال عن ', en: 'A question about ', he: 'שאלה על ' }),
});
/** The client answered on a record (MUT-1563): the business, and which record. */
const inquiryReplyCopy = (locale: UserLocale, n: Names): PushCopy | null => (n.kind && senderOf(n) ? { title: senderOf(n), body: inquiryBody(locale, n, { ar: 'ردّ على سؤال: ', en: 'Reply about ', he: 'תשובה על ' }) } : null);

const COPY: Record<PushKind, Record<UserLocale, (v: Vars, n: Names) => PushCopy>> = {
  daily_checkin: { ar: (v) => checkinCopy('ar')(v), en: (v) => checkinCopy('en')(v), he: (v) => checkinCopy('he')(v) },
  // MUT-981 (epic MUT-977, copy deck MUT-979); MUT-1815 (Basel, 2026-12-12, overrides ADR-352): the office or accountant
  // by name, `names.sender`; never the text or an amount. No name: the generic line.
  accountant_message: {
    ar: (_v, n) => ({ title: AR_TITLE, body: `رسالة جديدة من ${rtlSender(n) || 'محاسبك'}` }),
    en: (_v, n) => ({ title: EN_TITLE, body: `New message from ${senderOr(n, 'your accountant')}` }),
    he: (_v, n) => ({ title: HE_TITLE, body: senderOf(n) ? `הודעה חדשה מ-${rtlSender(n)}` : 'הודעה חדשה מרואה החשבון' }),
  },
  // MUT-1732; MUT-1815: the client's business name (or the client's own), `names.sender`; never the text or an amount.
  accountant_thread_reply: {
    ar: (_v, n) => inquiryReplyCopy('ar', n) ?? { title: AR_TITLE, body: `رسالة جديدة من ${rtlSender(n) || 'عميل'}` },
    en: (_v, n) => inquiryReplyCopy('en', n) ?? { title: EN_TITLE, body: `New message from ${senderOr(n, 'a client')}` },
    he: (_v, n) => inquiryReplyCopy('he', n) ?? { title: HE_TITLE, body: senderOf(n) ? `הודעה חדשה מ-${rtlSender(n)}` : 'הודעה חדשה מלקוח' },
  },
  document_inquiry: { ar: inquiryCopy('ar'), en: inquiryCopy('en'), he: inquiryCopy('he') },
  pilot_end: { ar: (v) => pilotEndCopy('ar', v.days ?? 1), en: (v) => pilotEndCopy('en', v.days ?? 1), he: (v) => pilotEndCopy('he', v.days ?? 1) },
  accountant_trial: { ar: (v) => accountantTrialCopy('ar', v.days ?? 0), en: (v) => accountantTrialCopy('en', v.days ?? 0), he: (v) => accountantTrialCopy('he', v.days ?? 0) },
  // MUT-1374 (ADR-476): the category and the stage only, never a message's text.
  support_alert: { ar: (v) => supportAlertCopy('ar', v), en: (v) => supportAlertCopy('en', v), he: (v) => supportAlertCopy('he', v) },
  support_reply: { ar: (v) => supportReplyCopy('ar', v), en: (v) => supportReplyCopy('en', v), he: (v) => supportReplyCopy('he', v) },
  // MUT-617 (ADR-531): what happened and nothing else; never a name, a count or an amount.
  receipts_ready: {
    ar: () => ({ title: AR_TITLE, body: 'إيصالاتك جاهزة للمراجعة' }),
    en: () => ({ title: EN_TITLE, body: 'Your receipts are read and ready to check' }),
    he: () => ({ title: HE_TITLE, body: 'הקבלות שלך נקראו ומוכנות לבדיקה' }),
  },
  // MUT-1853 (Q4): a bookkeeper's reminder to the owners. Names the profile (Basel, 2026-12-12, as MUT-1814/1815 reversed
  // ADR-352 for these senders); never the bookkeeper. data.profileId opens Business details.
  tax_details_reminder: {
    ar: (_v, n) => ({ title: AR_TITLE, body: `${profileLead(n)}أكمِل تفاصيل المصلحة للإصدار` }),
    en: (_v, n) => ({ title: EN_TITLE, body: profileLead(n) ? `${profileLead(n)}complete the business details to issue` : 'Complete the business details to issue' }),
    he: (_v, n) => ({ title: HE_TITLE, body: `${profileLead(n)}השלימו את פרטי העסק כדי להפיק` }),
  },
  accountant_accepted: {
    ar: () => ({ title: AR_TITLE, body: 'محاسبك قَبِل الدعوة' }),
    en: () => ({ title: EN_TITLE, body: 'Your accountant accepted the invite' }),
    he: () => ({ title: HE_TITLE, body: 'רואה החשבון שלך אישר את ההזמנה' }),
  },
  // MUT-2001 (ADR-548): the office's name, `names.office`; never the request's note.
  accountant_request: {
    ar: (_v, n) => ({ title: AR_TITLE, body: n.office?.trim() ? `طلب ربط من ${rtlName(n.office)}` : 'طلب ربط جديد' }),
    en: (_v, n) => ({ title: EN_TITLE, body: n.office?.trim() ? `Connection request from ${n.office.trim()}` : 'New connection request' }),
    he: (_v, n) => ({ title: HE_TITLE, body: n.office?.trim() ? `בקשת חיבור מ-${rtlName(n.office)}` : 'בקשת חיבור חדשה' }),
  },
  // MUT-2001 (ADR-548): the client's name, `names.client`.
  accountant_request_accepted: {
    ar: (_v, n) => ({ title: AR_TITLE, body: n.client?.trim() ? `شاركك ${rtlName(n.client)} دفاتره` : 'شاركك عميل دفاتره' }),
    en: (_v, n) => ({ title: EN_TITLE, body: n.client?.trim() ? `${n.client.trim()} shared their books with you` : 'A client shared their books with you' }),
    he: (_v, n) => ({ title: HE_TITLE, body: n.client?.trim() ? `${rtlName(n.client)} שיתף איתך את הספרים` : 'לקוח שיתף איתך את הספרים' }),
  },
  receipts_asked: {
    ar: () => ({ title: AR_TITLE, body: 'طلب محاسبك إيصالات ناقصة' }),
    en: () => ({ title: EN_TITLE, body: 'Your accountant asked for missing receipts' }),
    he: () => ({ title: HE_TITLE, body: 'רואה החשבון שלך ביקש קבלות חסרות' }),
  },
  // MUT-2687: the office's name is the title; no document is named.
  document_request: {
    ar: (v, n) => ({ title: n.office?.trim() || AR_TITLE, body: v.reminder ? 'تذكير بطلب المستندات' : 'طلب مستندات' }),
    en: (v, n) => ({ title: n.office?.trim() || EN_TITLE, body: v.reminder ? 'Document request reminder' : 'Document request' }),
    he: (v, n) => ({ title: n.office?.trim() || HE_TITLE, body: v.reminder ? 'תזכורת לבקשת המסמכים' : 'בקשת מסמכים' }),
  },
  document_sent_back: {
    ar: (_v, n) => ({ title: n.office?.trim() || AR_TITLE, body: 'مستند مطلوب من جديد' }),
    en: (_v, n) => ({ title: n.office?.trim() || EN_TITLE, body: 'A document is needed again' }),
    he: (_v, n) => ({ title: n.office?.trim() || HE_TITLE, body: 'נדרש מסמך מחדש' }),
  },
  period_ready: {
    ar: () => ({ title: AR_TITLE, body: 'أرسل أحد عملائك فترة جاهزة للمراجعة' }),
    en: () => ({ title: EN_TITLE, body: 'A client sent a period ready for review' }),
    he: () => ({ title: HE_TITLE, body: 'לקוח שלח תקופה מוכנה לבדיקה' }),
  },
  // MUT-2519 (drafts until Basel approves).
  period_taken: {
    ar: () => ({ title: AR_TITLE, body: 'استلم محاسبك سجلات الفترة' }),
    en: () => ({ title: EN_TITLE, body: 'Your accountant took the period’s records' }),
    he: () => ({ title: HE_TITLE, body: 'רואה החשבון שלך קיבל את מסמכי התקופה' }),
  },
  // MUT-2575 (ADR-780; drafts until Basel approves): the client and the month, nothing of what was filed.
  payroll_hours_filed: {
    ar: (v, n) => ({ title: AR_TITLE, body: hoursLine('ar', v, n) }),
    en: (v, n) => ({ title: EN_TITLE, body: hoursLine('en', v, n) }),
    he: (v, n) => ({ title: HE_TITLE, body: hoursLine('he', v, n) }),
  },
  // MUT-2696: the client's name and that it was answered; never a document's name or the reason.
  document_request_answered: {
    ar: (v, n) => ({ title: n.client?.trim() || AR_TITLE, body: v.declined ? 'رُفض طلب المستندات' : 'وصلت المستندات المطلوبة' }),
    en: (v, n) => ({ title: n.client?.trim() || EN_TITLE, body: v.declined ? 'The document request was declined' : 'The requested documents arrived' }),
    he: (v, n) => ({ title: n.client?.trim() || HE_TITLE, body: v.declined ? 'בקשת המסמכים נדחתה' : 'המסמכים שביקשתם התקבלו' }),
  },
  // MUT-1995 (ADR-563; copy MUT-1887): the employee's first name, `names.employee`; no name: the generic line.
  form101_sent: {
    ar: (_v, n) => ({ title: AR_TITLE, body: n.employee?.trim() ? `وصل نموذج 101 من ${rtlName(n.employee)}` : 'وصل نموذج 101 جديد' }),
    en: (_v, n) => ({ title: EN_TITLE, body: n.employee?.trim() ? `${n.employee.trim()} sent Form 101` : 'A new Form 101 arrived' }),
    he: (_v, n) => ({ title: HE_TITLE, body: n.employee?.trim() ? `${rtlName(n.employee)} שלח/ה טופס 101` : 'התקבל טופס 101 חדש' }),
  },
  // MUT-2010: the quote's number only (ADR-352): no customer name, no amount on the lock screen.
  quote_accepted: {
    ar: (v) => ({ title: AR_TITLE, body: `قُبِل عرض السعر ${quoteLabel(v)}` }),
    en: (v) => ({ title: EN_TITLE, body: `Quote ${quoteLabel(v)} was accepted` }),
    he: (v) => ({ title: HE_TITLE, body: `הצעת המחיר ${quoteLabel(v)} התקבלה` }),
  },
  // MUT-2572: as above; never what the customer wrote.
  quote_changes_asked: {
    ar: (v) => ({ title: AR_TITLE, body: `طلب زبون تعديل عرض السعر ${quoteLabel(v)}` }),
    en: (v) => ({ title: EN_TITLE, body: `A customer asked for changes to quote ${quoteLabel(v)}` }),
    he: (v) => ({ title: HE_TITLE, body: `לקוח ביקש שינויים בהצעת המחיר ${quoteLabel(v)}` }),
  },
  // MUT-1391 (ux.md 11.7): how many lines and nothing else. The mark keeps «Claude» from pulling the number to its side.
  claude_review: {
    ar: (v) => ({ title: AR_TITLE, body: `أرسل Claude \u200f${arSentRows(v.count ?? 0)} للمراجعة` }),
    en: (v) => ({ title: EN_TITLE, body: `Claude sent ${v.count === 1 ? '1 row' : `${v.count ?? 0} rows`} to review` }),
    he: (v) => ({ title: HE_TITLE, body: `Claude שלח ${v.count === 1 ? 'שורה אחת' : v.count === 2 ? 'שתי שורות' : `\u200f${v.count ?? 0} שורות`} לבדיקה` }),
  },
  // MUT-2525: a count only; no business name (ADR-548 allows names on accountant pushes only).
  approvals_waiting: {
    ar: (v) => ({ title: AR_TITLE, body: approvalsWaitingLine('ar', v.count ?? 1) }),
    en: (v) => ({ title: EN_TITLE, body: approvalsWaitingLine('en', v.count ?? 1) }),
    he: (v) => ({ title: HE_TITLE, body: approvalsWaitingLine('he', v.count ?? 1) }),
  },
  expense_decided: {
    ar: (v) => ({ title: AR_TITLE, body: expenseDecidedLine('ar', v) }),
    en: (v) => ({ title: EN_TITLE, body: expenseDecidedLine('en', v) }),
    he: (v) => ({ title: HE_TITLE, body: expenseDecidedLine('he', v) }),
  },
  // MUT-2523: the count and nothing else.
  invoices_arrived: {
    ar: (v) => ({ title: AR_TITLE, body: invoicesArrivedLine('ar', v.count ?? 1) }),
    en: (v) => ({ title: EN_TITLE, body: invoicesArrivedLine('en', v.count ?? 1) }),
    he: (v) => ({ title: HE_TITLE, body: invoicesArrivedLine('he', v.count ?? 1) }),
  },
  // MUT-2528 (ADR-771): the business's name only, never the person's (ADR-548 covers accountant pushes).
  member_joined: {
    ar: (_v, n) => ({ title: AR_TITLE, body: n.profile?.trim() ? `انضم أحدهم إلى «${rtlName(n.profile)}»` : 'انضم أحدهم إلى المصلحة' }),
    en: (_v, n) => ({ title: EN_TITLE, body: `Someone joined ${n.profile?.trim() || 'your business'}` }),
    he: (_v, n) => ({ title: HE_TITLE, body: n.profile?.trim() ? `מישהו הצטרף אל ${rtlName(n.profile)}` : 'מישהו הצטרף לעסק' }),
  },
  // MUT-2012: the paper's kind and the days left; never its number or file name.
  business_paper_expiring: {
    ar: (v) => ({ title: AR_TITLE, body: paperLine('ar', v) }),
    en: (v) => ({ title: EN_TITLE, body: paperLine('en', v) }),
    he: (v) => ({ title: HE_TITLE, body: paperLine('he', v) }),
  },
  // MUT-2339 (copy deck MUT-2326, `push`): the count and nothing else.
  collections_due: {
    ar: (v) => ({ title: AR_TITLE, body: `${arReminders(v.count ?? 1)} للإرسال اليوم` }),
    en: (v) => ({ title: EN_TITLE, body: `${v.count === 1 ? '1 reminder' : `${v.count} reminders`} to send today` }),
    he: (v) => ({ title: HE_TITLE, body: `${v.count === 1 ? 'תזכורת אחת' : `${v.count} תזכורות`} לשליחה היום` }),
  },
  // MUT-1251: the operator's test push (`push:test`), the same line on every phone.
  test: {
    ar: () => ({ title: AR_TITLE, body: 'إشعار تجريبي' }),
    en: () => ({ title: EN_TITLE, body: 'Test notification' }),
    he: () => ({ title: HE_TITLE, body: 'התראת בדיקה' }),
  },
  unclaimed_digest: {
    en: ({ waiting = 0, removingSoon = 0 }) => ({
      title: EN_TITLE,
      body: `${waiting === 1 ? '1 client hasn’t claimed their account' : `${waiting} clients haven’t claimed their accounts`}${removingSoon > 0 ? ` · ${removingSoon} removed within a week` : ''}`,
    }),
    ar: ({ waiting = 0, removingSoon = 0 }) => ({
      title: AR_TITLE,
      body: `${arClients(waiting)}${removingSoon > 0 ? ` · ${removingSoon} تُحذف خلال أسبوع` : ''}`,
    }),
    he: ({ waiting = 0, removingSoon = 0 }) => ({
      title: HE_TITLE,
      body: `${heCustomers(waiting)}${removingSoon > 0 ? ` · ${removingSoon} יוסרו בתוך שבוע` : ''}`,
    }),
  },
};

/** MUT-1002 (copy deck MUT-602, `reminders.notif.dailyCheckin.v1..v3`): no count, no amount, no name; `variant` 1..3. */
const CHECKIN: Record<UserLocale, Record<1 | 2 | 3, PushCopy>> = {
  ar: {
    1: { title: 'شيء للتسجيل من اليوم؟', body: 'صورة الإيصال تكفي' },
    2: { title: 'دفعت شيئًا للعمل اليوم؟', body: 'سجّله الآن والإيصال بين يديك' },
    3: { title: 'دقيقة لدفاتر اليوم', body: 'هل من شيء تسجّله اليوم؟' },
  },
  en: {
    1: { title: 'Anything to log from today?', body: 'A receipt photo is enough' },
    2: { title: 'Paid for anything for work today?', body: 'Log it while the receipt is at hand' },
    3: { title: 'A minute for today’s books', body: 'Something to log, or nothing today?' },
  },
  he: {
    1: { title: 'יש משהו לרשום מהיום?', body: 'צילום של הקבלה מספיק' },
    2: { title: 'שילמתם היום על משהו לעבודה?', body: 'רשמו עכשיו, כשהקבלה עוד ביד' },
    3: { title: 'דקה לספרים של היום', body: 'יש משהו לרשום, או שהיום אין?' },
  },
};
const checkinCopy = (locale: UserLocale) => (v: Vars): PushCopy => CHECKIN[locale][v.variant === 2 || v.variant === 3 ? v.variant : 1];

export function renderPush(kind: PushKind, vars: Vars, locale: UserLocale, names: Names = {}): PushCopy {
  const copy = COPY[kind];
  return copy[locale](vars, names);
}
