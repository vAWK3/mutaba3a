import { ARABIC_LOCALE, HEBREW_LOCALE } from '../../dates.js';
import type { UserLocale } from '../../repositories/ports.js';
import type { CalendarDay, MailOffer, PilotEndMailVars } from '../ports.js';
import type { CustomerMailBody } from './layout.js';
import { categoryOptOut } from './opt-out.js';

/**
 * MUT-1104 (epic MUT-1101, ADR-388): the pilot-end series, six stages. Copy is the approved deck of
 * `.claude/designs/mut-1101/ux.md` §5.2: formal Arabic and Hebrew, Levantine months in Arabic, minimal. The body of every
 * stage is the same shape: the date, the recap's numbers (only those above zero), one stage line, one button, and the
 * series' own "stop these emails" link. The creator's button is "Choose a plan", or the plan with the offer from day 7.
 * A co-owner's mail says who manages the plan and offers "View the plan", never a price.
 */
export type PilotEndStage = 'd30' | 'd14' | 'd7' | 'd1' | 'end' | 'grace-over';

const PLAN_EN = { solo: 'Pro', business: 'Business', firm: 'Firm' } as const;
const PLAN_AR = { solo: 'احترافي', business: 'تجاري', firm: 'مؤسسة' } as const;
const PLAN_HE = { solo: 'מקצועי', business: 'עסקי', firm: 'עסק' } as const;

const tag = (locale: UserLocale) => (locale === 'ar' ? ARABIC_LOCALE : locale === 'he' ? HEBREW_LOCALE : 'en-US');

/** "Sunday 28 February 2027", read in UTC so no zone moves the day. Months follow the locale (ADR-253: Levantine Arabic). */
export function pilotDay(day: CalendarDay, locale: UserLocale): string {
  return new Intl.DateTimeFormat(tag(locale), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

function plural(locale: UserLocale, n: number, forms: { en: [string, string]; ar: [string, string, string, string]; he: [string, string, string] }): string {
  if (locale === 'ar') return n === 1 ? forms.ar[0] : n === 2 ? forms.ar[1] : n >= 3 && n <= 10 ? `${n} ${forms.ar[2]}` : `${n} ${forms.ar[3]}`;
  if (locale === 'he') return n === 1 ? forms.he[0] : n === 2 ? forms.he[1] : `${n} ${forms.he[2]}`;
  return n === 1 ? forms.en[0] : `${n} ${forms.en[1]}`;
}

/** MUT-1103: whole hours from 60 minutes up, "about", rounded down; minutes under an hour. */
export function savedTime(minutes: number, locale: UserLocale): string {
  const hours = Math.floor(minutes / 60);
  if (hours >= 1) {
    const h = plural(locale, hours, { en: ['1 hour', 'hours'], ar: ['ساعة', 'ساعتين', 'ساعات', 'ساعة'], he: ['שעה', 'שעתיים', 'שעות'] });
    return locale === 'ar' ? `نحو ${h}` : locale === 'he' ? `כ${hours <= 2 ? '' : '-'}${h}` : `about ${h}`;
  }
  const m = plural(locale, minutes, { en: ['1 minute', 'minutes'], ar: ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة'], he: ['דקה', 'שתי דקות', 'דקות'] });
  return locale === 'ar' ? `نحو ${m}` : locale === 'he' ? `כ-${m}` : `about ${m}`;
}

const RECAP_LABELS = {
  en: { transactions: 'Transactions recorded', allocationNumbers: 'Allocation numbers', time: 'Time saved' },
  ar: { transactions: 'حركات مسجّلة', allocationNumbers: 'أرقام تخصيص', time: 'وقت وُفّر' },
  he: { transactions: 'תנועות שנרשמו', allocationNumbers: 'מספרי הקצאה', time: 'זמן שנחסך' },
} as const;

function recapRows(v: PilotEndMailVars, locale: UserLocale): { label: string; value: string }[] {
  if (!v.recap) return [];
  const labels = RECAP_LABELS[locale];
  const rows: { label: string; value: string }[] = [];
  if (v.recap.transactions > 0) rows.push({ label: labels.transactions, value: String(v.recap.transactions) });
  if (v.recap.allocationNumbers > 0) rows.push({ label: labels.allocationNumbers, value: String(v.recap.allocationNumbers) });
  if (v.recap.minutesSaved > 0) rows.push({ label: labels.time, value: savedTime(v.recap.minutesSaved, locale) });
  return rows;
}

function offerLine(offer: MailOffer, locale: UserLocale): string {
  const day = pilotDay(offer.endsOn, locale);
  return locale === 'ar'
    ? `خصم ${offer.percentOff}% على السنة الأولى من الاشتراك السنوي، حتى ${day}.`
    : locale === 'he'
      ? `${offer.percentOff}% הנחה על השנה הראשונה במסלול שנתי, עד ${day}.`
      : `${offer.percentOff}% off the first year of a yearly plan, until ${day}.`;
}

function buttonLabel(v: PilotEndMailVars, locale: UserLocale): string {
  if (v.role === 'co-owner' || v.canChoose === false) return locale === 'ar' ? 'عرض الاشتراك' : locale === 'he' ? 'צפייה במסלול' : 'View the plan';
  if (v.offer) {
    const plan = locale === 'ar' ? PLAN_AR[v.plan] : locale === 'he' ? PLAN_HE[v.plan] : PLAN_EN[v.plan];
    return locale === 'ar' ? `${plan} سنوي · خصم ${v.offer.percentOff}% على السنة الأولى` : locale === 'he' ? `${plan} שנתי · ${v.offer.percentOff}% הנחה על השנה הראשונה` : `${plan} yearly · ${v.offer.percentOff}% off the first year`;
  }
  return locale === 'ar' ? 'اختيار البرنامج' : locale === 'he' ? 'בחירת מסלול' : 'Choose a plan';
}

interface Words {
  subject: string;
  /** The first paragraph: the date, in words. */
  lead: string;
  /** The stage's own line, if any. */
  line: string | null;
}

function wordsFor(stage: PilotEndStage, v: PilotEndMailVars, locale: UserLocale): Words {
  const ends = pilotDay(v.endsOn, locale);
  const tierUntil = pilotDay(v.graceEndsOn, locale);
  const starterFrom = pilotDay(v.starterOn, locale);
  const plan = locale === 'ar' ? PLAN_AR[v.plan] : locale === 'he' ? PLAN_HE[v.plan] : PLAN_EN[v.plan];
  const tx = v.recap?.transactions ?? 0;
  const offer = v.offer ? offerLine(v.offer, locale) : null;
  switch (locale) {
    case 'ar':
      return {
        d30: { subject: `تنتهي تجربتك يوم ${ends}`, lead: `تنتهي تجربتك يوم ${ends}.`, line: 'ثم برنامج البداية مجانًا.' },
        d14: { subject: tx > 0 ? `بقي 14 يومًا · الحركات حتى الآن: ${tx}` : 'بقي 14 يومًا على نهاية تجربتك', lead: `تنتهي تجربتك يوم ${ends}.`, line: null },
        d7: { subject: 'بقيت 7 أيام على نهاية تجربتك', lead: `تنتهي تجربتك يوم ${ends}.`, line: offer },
        d1: { subject: 'تنتهي تجربتك غدًا', lead: `تنتهي تجربتك غدًا، يوم ${ends}.`, line: offer },
        end: { subject: 'تنتهي تجربتك اليوم', lead: `تنتهي تجربتك اليوم، يوم ${ends}.`, line: `يبقى برنامج ${plan} حتى ${tierUntil}. برنامج البداية من ${starterFrom}.` },
        'grace-over': { subject: 'أنت الآن على برنامج البداية', lead: 'انتهت تجربتك، وأنت الآن على برنامج البداية.', line: 'لن يُحذف أي شيء.' },
      }[stage];
    case 'he':
      return {
        d30: { subject: `הפיילוט שלך מסתיים ב${ends}`, lead: `הפיילוט שלך מסתיים ב${ends}.`, line: 'לאחר מכן מסלול התחלה, בחינם.' },
        d14: { subject: tx > 0 ? `נותרו 14 ימים · ${tx} תנועות עד עכשיו` : 'נותרו 14 ימים לפיילוט', lead: `הפיילוט שלך מסתיים ב${ends}.`, line: null },
        d7: { subject: 'נותרו 7 ימים לפיילוט', lead: `הפיילוט שלך מסתיים ב${ends}.`, line: offer },
        d1: { subject: 'הפיילוט שלך מסתיים מחר', lead: `הפיילוט שלך מסתיים מחר, ב${ends}.`, line: offer },
        end: { subject: 'הפיילוט שלך מסתיים היום', lead: `הפיילוט שלך מסתיים היום, ב${ends}.`, line: `מסלול ${plan} נשאר עד ${tierUntil}. התחלה מ${starterFrom}.` },
        'grace-over': { subject: 'עברת למסלול התחלה', lead: 'הפיילוט הסתיים, והחשבון עבר למסלול התחלה.', line: 'שום דבר לא נמחק.' },
      }[stage];
    default:
      return {
        d30: { subject: `Your pilot ends ${ends}`, lead: `Your pilot ends ${ends}.`, line: 'Then Starter, free.' },
        d14: { subject: tx > 0 ? `14 days left · ${tx} transactions so far` : '14 days left in your pilot', lead: `Your pilot ends ${ends}.`, line: null },
        d7: { subject: '7 days left in your pilot', lead: `Your pilot ends ${ends}.`, line: offer },
        d1: { subject: 'Your pilot ends tomorrow', lead: `Your pilot ends tomorrow, ${ends}.`, line: offer },
        end: { subject: 'Your pilot ends today', lead: `Your pilot ends today, ${ends}.`, line: `${plan} stays on until ${tierUntil}. Starter from ${starterFrom}.` },
        'grace-over': { subject: "You're now on Starter", lead: 'Your pilot has ended, and you are on Starter.', line: 'Nothing is deleted.' },
      }[stage];
  }
}

/** "Managed by {name}" (the deck's co-owner line, worded without a gendered verb in Arabic and Hebrew). */
function managedBy(v: PilotEndMailVars, locale: UserLocale): string {
  const name = v.managerName ?? '';
  return locale === 'ar' ? `يديره ${name}.` : locale === 'he' ? `מנוהל על ידי ${name}.` : `Managed by ${name}.`;
}

export function pilotEndBody(stage: PilotEndStage, v: PilotEndMailVars, locale: UserLocale): CustomerMailBody {
  const words = wordsFor(stage, v, locale);
  const details = recapRows(v, locale);
  const intro = [[words.lead]];
  if (words.line) intro.push([words.line]);
  if (v.role === 'co-owner' && v.managerName) intro.push([managedBy(v, locale)]);
  return {
    subject: words.subject,
    preheader: words.lead,
    headline: words.subject,
    intro,
    ...(details.length > 0 ? { details } : {}),
    action: { label: buttonLabel(v, locale), href: v.link },
    optOut: categoryOptOut(locale, v.offLink),
  };
}
