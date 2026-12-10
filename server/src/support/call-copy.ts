import { ARABIC_LOCALE, HEBREW_LOCALE } from '../dates.js';
import type { UserLocale } from '../repositories/ports.js';
import type { SupportCallOutcome } from './records.js';

/**
 * MUT-1245 (S6, ADR-498): the words of a call offer, in the person's locale. The offer is an ordinary staff reply, so
 * these lines are what the portal, the phone app (MUT-1241) and the reply mail show, unchanged: the times or the link,
 * nothing more. Times are the desk's clock (Asia/Jerusalem), 24-hour, Levantine month names in Arabic (ar-PS).
 * The staff notes (an on-site quote, a call's outcome) are staff-only, in English like the AI draft's note.
 */

const TAG: Record<UserLocale, string> = { ar: ARABIC_LOCALE, en: 'en-GB', he: HEBREW_LOCALE };

/** "Tuesday 15 December, 10:00" in the locale and zone; never am/pm. */
export function callTimeText(at: Date, locale: UserLocale, timeZone: string): string {
  const day = new Intl.DateTimeFormat(TAG[locale], { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(at);
  const time = new Intl.DateTimeFormat(TAG[locale], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(at);
  return `${day}${locale === 'ar' ? '، ' : ', '}${time}`;
}

const CALLBACK_HEAD: Record<UserLocale, string> = { ar: 'اختر وقتًا لنتصل بك:', en: 'Pick a time for our call:', he: 'בחרו מועד לשיחה:' };
const ONLINE_HEAD: Record<UserLocale, string> = { ar: 'احجز موعدًا لمكالمة عبر الإنترنت:', en: 'Book a time for an online call:', he: 'קבעו מועד לשיחה מקוונת:' };

/** The reply that offers a callback: a line, then one time per line. */
export function callbackOfferBody(slots: readonly Date[], locale: UserLocale, timeZone: string): string {
  return [CALLBACK_HEAD[locale], ...slots.map((s) => `• ${callTimeText(s, locale, timeZone)}`)].join('\n');
}

/** The reply that offers an online call: a line, then the booking link. */
export function onlineOfferBody(link: string, locale: UserLocale): string {
  return `${ONLINE_HEAD[locale]}\n${link}`;
}

/** C4: what staff may send when calls aren't in the person's plan (one tap puts it in the reply box; nothing is offered). */
export const CALL_NOT_IN_PLAN_REPLY: Record<UserLocale, string> = {
  ar: 'المكالمات غير مشمولة في اشتراكك.',
  en: 'Calls aren’t included in your plan.',
  he: 'שיחות אינן כלולות במסלול שלך.',
};

/** The staff note an on-site quote is: the amount in its own currency (ADR-004), and the line staff wrote. */
export function onsiteNoteBody(quoteMinor: number, currency: string, line: string | null): string {
  return ['On-site quote', `${currency} ${(quoteMinor / 100).toFixed(2)}`, ...(line ? [line] : [])].join(' · ');
}

const OUTCOME_WORD: Record<SupportCallOutcome, string> = { held: 'held', no_show: 'no show', cancelled: 'cancelled' };

/** The staff note a call's outcome leaves on the thread. */
export function outcomeNoteBody(outcome: SupportCallOutcome, note: string | null): string {
  return ['Call', OUTCOME_WORD[outcome], ...(note ? [note] : [])].join(' · ');
}
