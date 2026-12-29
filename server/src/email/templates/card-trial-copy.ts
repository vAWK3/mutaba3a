import { formatMinor } from '../../billing/money.js';
import { ARABIC_LOCALE, HEBREW_LOCALE } from '../../dates.js';
import type { UserLocale } from '../../repositories/ports.js';
import type { CalendarDay, CardTrialChargedVars, CardTrialReminderVars, OfferMailPlan } from '../ports.js';
import type { CustomerMailBody } from './layout.js';

/**
 * MUT-1356 (epic MUT-466, ADR-528): a card trial's mails, the copy Basel approved on 2026-12-12 (Review Desk deck
 * `mut-469-welcome-and-card-trial-mails.md`, mails 3 to 6; ar and en final, he a draft until MUT-689). Built exactly as
 * written: three reminders (7 and 3 days before the trial's last day, and on it) and the mail after the first charge.
 * The price is the plan's before VAT; `amount` is what was charged, VAT included. Days carry the weekday (Levantine
 * months in Arabic, ADR-253).
 */
export type CardTrialReminderStage = '7-days' | '3-days' | 'last-day';

const PLAN_EN = { freelancer: 'Freelancer', solo: 'Pro', business: 'Business', firm: 'Firm' } as const;
const PLAN_AR = { freelancer: 'المستقل', solo: 'احترافي', business: 'تجاري', firm: 'مؤسسة' } as const;
const PLAN_HE = { freelancer: 'Freelancer', solo: 'מקצועי', business: 'Business', firm: 'Firm' } as const;

export function planName(plan: OfferMailPlan, locale: UserLocale): string {
  return locale === 'ar' ? PLAN_AR[plan] : locale === 'he' ? PLAN_HE[plan] : PLAN_EN[plan];
}

/** The day with its weekday, as the deck writes it: «الثلاثاء، 22 كانون الأول 2026», "Tuesday, December 22, 2026". */
export function cardTrialDay(day: CalendarDay, locale: UserLocale): string {
  const tag = locale === 'ar' ? ARABIC_LOCALE : locale === 'he' ? HEBREW_LOCALE : 'en-US';
  return new Intl.DateTimeFormat(tag, { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

/** An amount kept left to right inside Arabic and Hebrew lines (ADR-101), as the renewal notice does. */
function money(minor: number, currency: string, locale: UserLocale): string {
  const text = formatMinor(minor, currency);
  return locale === 'en' ? text : `⁨${text}⁩`;
}

const INTERVAL = { en: { month: 'monthly', year: 'yearly' }, ar: { month: 'شهريًا', year: 'سنويًا' }, he: { month: 'חודשי', year: 'שנתי' } } as const;
const PER = { en: { month: 'a month', year: 'a year' }, ar: { month: 'شهريًا', year: 'سنويًا' }, he: { month: 'לחודש', year: 'לשנה' } } as const;
const MANAGE = { en: 'Manage billing', ar: 'إدارة الدفع', he: 'ניהול חיוב' } as const;

function reminderHeadline(stage: CardTrialReminderStage, locale: UserLocale): string {
  switch (locale) {
    case 'ar':
      return stage === '7-days' ? 'تنتهي تجربتك المجانية بعد 7 أيام' : stage === '3-days' ? 'تنتهي تجربتك المجانية بعد 3 أيام' : 'تنتهي تجربتك المجانية اليوم';
    case 'he':
      return stage === '7-days' ? 'תקופת הניסיון החינמית מסתיימת בעוד 7 ימים' : stage === '3-days' ? 'תקופת הניסיון החינמית מסתיימת בעוד 3 ימים' : 'תקופת הניסיון החינמית מסתיימת היום';
    case 'en':
      return stage === '7-days' ? 'Your free trial ends in 7 days' : stage === '3-days' ? 'Your free trial ends in 3 days' : 'Your free trial ends today';
  }
}

/** Mails 3, 4 and 5: the same rows, button and body; the headline, and on the last day the subject and note, differ. */
export function cardTrialReminderBody(stage: CardTrialReminderStage, v: CardTrialReminderVars, locale: UserLocale): CustomerMailBody {
  const plan = planName(v.plan, locale);
  const end = cardTrialDay(v.endDate, locale);
  const charge = cardTrialDay(v.chargeDate, locale);
  const price = money(v.price, v.currency, locale);
  const lastDay = stage === 'last-day';
  const headline = reminderHeadline(stage, locale);
  const action = { label: MANAGE[locale], href: v.manageLink };
  switch (locale) {
    case 'ar':
      return {
        subject: lastDay ? 'تنتهي تجربتك المجانية في متابعة اليوم' : `تنتهي تجربتك المجانية في متابعة يوم ${end}`,
        preheader: `يبدأ اشتراكك في برنامج «${plan}» يوم ${charge}.`,
        headline,
        intro: [[`بعدها يبدأ اشتراكك في برنامج «${plan}» ونخصم الدفعة من بطاقتك.`]],
        details: [
          { label: 'برنامج الاشتراك', value: `«${plan}»، ${INTERVAL.ar[v.interval]}` },
          { label: 'يوم الخصم', value: charge },
          { label: 'السعر', value: `${price} ${PER.ar[v.interval]}، وتُضاف ضريبة القيمة المضافة حيث تنطبق` },
          { label: 'البطاقة', value: `تنتهي بالأرقام ${v.card4}` },
        ],
        action,
        outro: [[lastDay ? 'ألغِ اليوم ولن يُخصم شيء.' : `ألغِ قبل نهاية يوم ${end} ولن يُخصم شيء.`]],
      };
    case 'he':
      return {
        subject: lastDay ? 'תקופת הניסיון החינמית ב-MTB3A מסתיימת היום' : `תקופת הניסיון החינמית ב-MTB3A מסתיימת ב-${end}`,
        preheader: `המנוי במסלול ${plan} מתחיל ב-${charge}.`,
        headline,
        intro: [[`לאחר מכן מתחיל המנוי במסלול ${plan}, והכרטיס יחויב.`]],
        details: [
          { label: 'מסלול', value: `${plan}, ${INTERVAL.he[v.interval]}` },
          { label: 'יום החיוב', value: charge },
          { label: 'מחיר', value: `${price} ${PER.he[v.interval]}, בתוספת מע״מ כשהוא חל` },
          { label: 'כרטיס', value: `מסתיים ב-${v.card4}` },
        ],
        action,
        outro: [[lastDay ? 'ביטול היום, ולא יחויב דבר.' : `ביטול עד סוף יום ${end}, ולא יחויב דבר.`]],
      };
    case 'en':
      return {
        subject: lastDay ? 'Your MTB3A free trial ends today' : `Your MTB3A free trial ends on ${end}`,
        preheader: `Your ${plan} plan starts on ${charge}.`,
        headline,
        intro: [[`Then your ${plan} plan starts and we charge your card.`]],
        details: [
          { label: 'Plan', value: `${plan}, ${INTERVAL.en[v.interval]}` },
          { label: 'Charged on', value: charge },
          { label: 'Price', value: `${price} ${PER.en[v.interval]}, plus VAT where it applies` },
          { label: 'Card', value: `Ending in ${v.card4}` },
        ],
        action,
        outro: [[lastDay ? 'Cancel today and nothing is charged.' : `Cancel by the end of ${end} and nothing is charged.`]],
      };
  }
}

/** Mail 6: after the first charge. The invoice link shows only when Stripe gave one. */
export function cardTrialChargedBody(v: CardTrialChargedVars, locale: UserLocale): CustomerMailBody {
  const plan = planName(v.plan, locale);
  const amount = money(v.amount, v.currency, locale);
  const charge = cardTrialDay(v.chargeDate, locale);
  const next = cardTrialDay(v.nextDate, locale);
  const action = { label: MANAGE[locale], href: v.manageLink };
  const invoice = (label: string) => (v.invoiceLink ? { secondary: { label, href: v.invoiceLink } } : {});
  switch (locale) {
    case 'ar':
      return {
        subject: `بدأ اشتراكك في برنامج «${plan}» في متابعة`,
        preheader: `خصمنا ${amount} من البطاقة المنتهية بالأرقام ${v.card4}.`,
        headline: `بدأ اشتراكك في برنامج «${plan}»`,
        intro: [['انتهت تجربتك المجانية، وخصمنا الدفعة الأولى.']],
        details: [
          { label: 'المبلغ', value: amount },
          { label: 'التاريخ', value: charge },
          { label: 'البطاقة', value: `تنتهي بالأرقام ${v.card4}` },
          { label: 'الدفعة التالية', value: next },
        ],
        action,
        ...invoice('الفاتورة'),
        outro: [['ألغِ في أي وقت من «إدارة الدفع»، ويبقى اشتراكك فعّالًا حتى نهاية المدة المدفوعة.']],
      };
    case 'he':
      return {
        subject: `המנוי במסלול ${plan} ב-MTB3A התחיל`,
        preheader: `חייבנו ${amount} בכרטיס המסתיים ב-${v.card4}.`,
        headline: `המנוי במסלול ${plan} התחיל`,
        intro: [['תקופת הניסיון החינמית הסתיימה, והתשלום הראשון חויב.']],
        details: [
          { label: 'סכום', value: amount },
          { label: 'תאריך', value: charge },
          { label: 'כרטיס', value: `מסתיים ב-${v.card4}` },
          { label: 'התשלום הבא', value: next },
        ],
        action,
        ...invoice('חשבונית'),
        outro: [['ניתן לבטל בכל עת דרך ״ניהול חיוב״. המסלול נשאר פעיל עד סוף התקופה ששולמה.']],
      };
    case 'en':
      return {
        subject: `Your MTB3A ${plan} plan has started`,
        preheader: `We charged ${amount} to your card ending in ${v.card4}.`,
        headline: `Your ${plan} plan has started`,
        intro: [['Your free trial ended, and we took the first payment.']],
        details: [
          { label: 'Amount', value: amount },
          { label: 'Date', value: charge },
          { label: 'Card', value: `Ending in ${v.card4}` },
          { label: 'Next payment', value: next },
        ],
        action,
        ...invoice('Invoice'),
        outro: [['Cancel any time from Manage billing. Your plan stays on until the end of the period you paid for.']],
      };
  }
}
