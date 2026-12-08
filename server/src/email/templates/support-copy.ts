import type { UserLocale } from '../../repositories/ports.js';
import type { SupportCategory } from '../../support/priority.js';
import type { SupportAlertMailVars, SupportReplyBy, TemplateVars } from '../ports.js';
import { mailDay } from './copy.js';
import type { CustomerMailBody } from './layout.js';
import { savedTime } from './pilot-end-copy.js';

/**
 * MUT-1374 (epic MUT-1238, ADR-474, plan D11): the support desk's four mails in ar, en and he. Minimal: no promise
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
