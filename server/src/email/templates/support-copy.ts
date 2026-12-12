import type { UserLocale } from '../../repositories/ports.js';
import type { SupportCategory } from '../../support/priority.js';
import type { SupportAlertMailVars, SupportCallMailVars, SupportReplyBy, SupportWeeklyNumbers, TemplateVars } from '../ports.js';
import { mailDay } from './copy.js';
import type { CustomerMailBody } from './layout.js';
import { savedTime } from './pilot-end-copy.js';

/**
 * MUT-1374 (epic MUT-1238, ADR-476, plan D11): the support desk's four mails in ar, en and he. Minimal: no promise
 * sentence, no explanation. The acknowledgement says it arrived and when the reply is due; a reply carries the staff's
 * words; the two operator mails carry the category, the priority, the time and the console link, never the person's text.
 * Arabic dates are Levantine (mailDay), times are 24-hour.
 */
const TEAM: Record<UserLocale, string> = { ar: 'دعم MTB3A', en: 'MTB3A support', he: 'התמיכה של MTB3A' };

/** The category as a short label (operators read it; the people's words for it are the Ask's). */
export const SUPPORT_CATEGORY_LABEL: Record<UserLocale, Record<SupportCategory, string>> = {
  ar: { signin: 'تسجيل الدخول', money: 'المال', tax_authority: 'سلطة الضرائب', security: 'الأمان', how_to: 'كيف أفعل', billing: 'الاشتراك', idea: 'فكرة', other: 'أخرى' },
  en: { signin: 'Sign-in', money: 'Money', tax_authority: 'Tax Authority', security: 'Security', how_to: 'How to', billing: 'Billing', idea: 'Idea', other: 'Other' },
  he: { signin: 'כניסה', money: 'כסף', tax_authority: 'רשות המסים', security: 'אבטחה', how_to: 'איך עושים', billing: 'מנוי', idea: 'רעיון', other: 'אחר' },
};

const when = (replyBy: SupportReplyBy, locale: UserLocale) => ({ day: mailDay(replyBy.day, locale), time: replyBy.time });

export function supportReceivedBody(v: TemplateVars['support-received'], locale: UserLocale): CustomerMailBody {
  const { day, time } = when(v.replyBy, locale);
  switch (locale) {
    case 'ar':
      return { subject: 'وصلتنا رسالتك', preheader: `الرد حتى ${day} الساعة ${time}`, headline: 'وصلتنا رسالتك', intro: [['الرد حتى ', day, ' الساعة ', { ltr: time }, '.']] };
    case 'he':
      return { subject: 'הפנייה שלכם התקבלה', preheader: `מענה עד ${day} בשעה ${time}`, headline: 'הפנייה שלכם התקבלה', intro: [['מענה עד ', day, ' בשעה ', { ltr: time }, '.']] };
    default:
      return { subject: 'We received your message', preheader: `Reply by ${day}, ${time}`, headline: 'We received your message', intro: [['Reply by ', day, ', ', { ltr: time }, '.']] };
  }
}

const OPEN = { ar: 'فتح المحادثة', en: 'Open the conversation', he: 'פתיחת השיחה' } as const;

export function supportReplyBody(v: TemplateVars['support-reply'], locale: UserLocale): CustomerMailBody {
  const team = v.staffName === null;
  const headline =
    locale === 'ar' ? `رد من ${team ? TEAM.ar : v.staffName}` : locale === 'he' ? (team ? 'תשובה מהתמיכה של MTB3A' : `תשובה מ${v.staffName}`) : `Reply from ${team ? TEAM.en : v.staffName}`;
  return {
    subject: headline,
    preheader: headline,
    headline,
    intro: v.lines.length > 0 ? v.lines.map((line) => [line]) : [['']],
    ...(v.link ? { action: { label: OPEN[locale], href: v.link } } : {}),
  };
}

const ALERT_WORDS = {
  ar: { p1: 'رسالة جديدة بأولوية P1', due_soon: 'الرد يقترب من موعده', late: 'تأخر الرد', category: 'الفئة', priority: 'الأولوية', replyBy: 'الرد حتى', left: 'المتبقي', open: 'فتح في لوحة التحكم', incident: 'إجراء الحوادث' },
  en: { p1: 'New P1 message', due_soon: 'Reply due soon', late: 'Reply late', category: 'Category', priority: 'Priority', replyBy: 'Reply by', left: 'Time left', open: 'Open in the console', incident: 'Incident procedure' },
  he: { p1: 'פנייה חדשה בעדיפות P1', due_soon: 'המענה מתקרב למועדו', late: 'המענה מאחר', category: 'קטגוריה', priority: 'עדיפות', replyBy: 'מענה עד', left: 'זמן שנותר', open: 'פתיחה בקונסולה', incident: 'נוהל אירועים' },
} as const;

export type SupportAlertStage = 'p1' | 'due_soon' | 'late';

export function supportAlertBody(stage: SupportAlertStage, v: SupportAlertMailVars, locale: UserLocale): CustomerMailBody {
  const w = ALERT_WORDS[locale];
  const category = SUPPORT_CATEGORY_LABEL[locale][v.category];
  const { day, time } = when(v.replyBy, locale);
  const headline = w[stage];
  const details = [
    { label: w.category, value: category },
    { label: w.priority, value: v.priority },
    { label: w.replyBy, value: `${day}, ${time}` },
    ...(stage === 'due_soon' && v.minutesLeft !== null ? [{ label: w.left, value: savedTime(v.minutesLeft, locale) }] : []),
  ];
  return {
    subject: `${headline} · ${category}`,
    preheader: `${category} · ${v.priority} · ${time}`,
    headline,
    intro: [[category, ' · ', v.priority]],
    details,
    action: { label: w.open, href: v.link },
    ...(v.incidentProcedure ? { outro: [[`${w.incident}: `, { ltr: v.incidentProcedure }]] } : {}),
  };
}

/** The morning digest: three counts and the console link. Draft Arabic and Hebrew until Basel or a native reviewer approves. */
const DIGEST_WORDS = {
  ar: { title: 'الدعم', waiting: 'بانتظار الرد', late: 'متأخرة', p1: 'P1', open: 'فتح في لوحة التحكم' },
  en: { title: 'Support', waiting: 'Waiting', late: 'Late', p1: 'P1', open: 'Open in the console' },
  he: { title: 'תמיכה', waiting: 'ממתינות', late: 'באיחור', p1: 'P1', open: 'פתיחה בקונסולה' },
} as const;

export function supportDigestBody(v: TemplateVars['support-digest'], locale: UserLocale): CustomerMailBody {
  const w = DIGEST_WORDS[locale];
  const details = [{ label: w.waiting, value: String(v.waiting) }, ...(v.late > 0 ? [{ label: w.late, value: String(v.late) }] : []), ...(v.p1 > 0 ? [{ label: w.p1, value: String(v.p1) }] : [])];
  const subject = locale === 'he' ? `${w.title} · ${w.waiting}: ${v.waiting}` : `${w.title} · ${v.waiting} ${w.waiting.toLowerCase()}`;
  return { subject, preheader: details.map((d) => `${d.label} ${d.value}`).join(' · '), headline: w.title, intro: [[`${w.waiting}: ${v.waiting}`]], details, action: { label: w.open, href: v.link } };
}

const WEEKLY_WORDS = {
  ar: { title: 'أرقام الدعم', was: 'قبلها', opened: 'رسائل جديدة', within: 'ضمن الموعد', p1: 'وسيط الرد الأول P1', perCustomer: 'رسائل لكل عميل نشط', cost: 'الكلفة لكل عميل نشط', outcomes: 'إصلاح · دليل · جواب', min: 'د' },
  en: { title: 'Support numbers', was: 'was', opened: 'Opened', within: 'Within promise', p1: 'P1 median first reply', perCustomer: 'Threads per active customer', cost: 'Cost per active customer', outcomes: 'Fix · guide · answer', min: 'min' },
  he: { title: 'מספרי התמיכה', was: 'קודם', opened: 'פניות חדשות', within: 'בתוך המועד', p1: 'חציון מענה ראשון P1', perCustomer: 'פניות ללקוח פעיל', cost: 'עלות ללקוח פעיל', outcomes: 'תיקון · מדריך · תשובה', min: 'דק׳' },
} as const;

const NO_VALUE = '–';
const number = (n: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);

/** One row: "this week · was last". `null` is a dash. */
function weeklyRow(label: string, pick: (n: SupportWeeklyNumbers) => string | null, v: TemplateVars['support-weekly'], locale: UserLocale): { label: string; value: string } {
  return { label, value: `${pick(v.last) ?? NO_VALUE} · ${WEEKLY_WORDS[locale].was} ${pick(v.before) ?? NO_VALUE}` };
}

/** MUT-1246 (ADR-478): Monday's numbers to an operator: last week against the week before, nothing but numbers. */
export function supportWeeklyBody(v: TemplateVars['support-weekly'], locale: UserLocale): CustomerMailBody {
  const w = WEEKLY_WORDS[locale];
  const range = `${mailDay(v.from, locale)} – ${mailDay(v.to, locale)}`;
  const shekels = (minor: number | null) => (minor === null ? null : `₪${number(minor / 100)}`);
  return {
    subject: `${w.title} · ${range}`,
    preheader: `${w.opened}: ${v.last.opened}`,
    headline: w.title,
    intro: [[range]],
    details: [
      weeklyRow(w.opened, (n) => String(n.opened), v, locale),
      weeklyRow(w.within, (n) => (n.withinPromisePercent === null ? null : `${n.withinPromisePercent}%`), v, locale),
      weeklyRow(w.p1, (n) => (n.p1MedianMinutes === null ? null : `${n.p1MedianMinutes} ${w.min}`), v, locale),
      weeklyRow(w.perCustomer, (n) => (n.threadsPerCustomer === null ? null : number(n.threadsPerCustomer)), v, locale),
      weeklyRow(w.cost, (n) => shekels(n.costPerCustomerMinor), v, locale),
      weeklyRow(w.outcomes, (n) => `${n.outcomes.product_fix} · ${n.outcomes.guide} · ${n.outcomes.answer}`, v, locale),
    ],
  };
}

const CALL_WORDS = {
  ar: { booked: 'حُجزت مكالمة', reminder: 'مكالمة بعد 30 دقيقة', online: 'عبر الإنترنت', callback: 'اتصال هاتفي', kind: 'النوع', at: 'الموعد', open: 'فتح في لوحة التحكم' },
  en: { booked: 'Call booked', reminder: 'Call in 30 minutes', online: 'Online', callback: 'Callback', kind: 'Kind', at: 'Time', open: 'Open in the console' },
  he: { booked: 'נקבעה שיחה', reminder: 'שיחה בעוד 30 דקות', online: 'מקוונת', callback: 'שיחה חוזרת', kind: 'סוג', at: 'מועד', open: 'פתיחה בקונסולה' },
} as const;

/** MUT-1245 (ADR-500): a call booked, or 30 minutes away, to an operator: the kind, the time and the console link. No phone, no text. */
export function supportCallBody(stage: 'booked' | 'reminder', v: SupportCallMailVars, locale: UserLocale): CustomerMailBody {
  const w = CALL_WORDS[locale];
  const { day, time } = when(v.at, locale);
  const headline = w[stage];
  return {
    subject: `${headline} · ${w[v.kind]}`,
    preheader: `${day}, ${time}`,
    headline,
    intro: [[w[v.kind], ' · ', day, ', ', { ltr: time }]],
    action: { label: w.open, href: v.link },
  };
}
