import type { MessageBodies, MessageLocale, MessageRecipient, MessageVariable } from '../../../api/client';

/**
 * MUT-982/983 (epic MUT-977): the accountant message rules the portal holds. The server's `fill()` is the only thing that
 * fills a message; this file only maps the tokens the textarea hides, picks the language row and counts for the send.
 */
export const MESSAGE_VARIABLES: readonly MessageVariable[] = ['clientName', 'businessName', 'accountantName', 'officeName', 'vatPeriod', 'vatDueDate'];
export const MESSAGE_LOCALES: readonly MessageLocale[] = ['ar', 'en', 'he'];
/** The server's body limit (VarChar(1000)). */
export const BODY_MAX = 1000;

export type LabelOf = (variable: MessageVariable) => string;

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `{{clientName}}` shown as `[اسم العميل]`: nobody types braces. */
export function toDisplay(text: string, labelOf: LabelOf): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) => ((MESSAGE_VARIABLES as readonly string[]).includes(name) ? `[${labelOf(name as MessageVariable)}]` : whole));
}

/** The reverse, for Save and Preview. A bracket that is not a variable's label stays as typed. */
export function fromDisplay(text: string, labelOf: LabelOf): string {
  let out = text;
  for (const variable of MESSAGE_VARIABLES) out = out.replace(new RegExp(`\\[${escapeRegExp(labelOf(variable))}\\]`, 'g'), `{{${variable}}}`);
  return out;
}

/** A chip inserts at the caret (or replaces the selection); returns the new text and where the caret goes. */
export function insertAt(text: string, start: number, end: number, insert: string): { text: string; caret: number } {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  return { text: text.slice(0, from) + insert + text.slice(to), caret: from + insert.length };
}

/** Only the languages that have text go to the server. */
export function bodiesOf(texts: Record<MessageLocale, string>): MessageBodies {
  const out: MessageBodies = {};
  for (const locale of MESSAGE_LOCALES) {
    const text = texts[locale].trim();
    if (text) out[locale] = text;
  }
  return out;
}

/** The languages a template can be written in: Hebrew only where the portal offers it (ADR-376). */
export const localesOffered = (hebrew: boolean): MessageLocale[] => (hebrew ? [...MESSAGE_LOCALES] : MESSAGE_LOCALES.filter((locale) => locale !== 'he'));

/** The scheduling times offered: every half hour from 08:30 to 20:30 (Jerusalem), nothing else. */
export function scheduleTimes(): string[] {
  const out: string[] = [];
  for (let minutes = 8 * 60 + 30; minutes <= 20 * 60 + 30; minutes += 30) out.push(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 === 0 ? '00' : '30'}`);
  return out;
}

/** Jerusalem's offset from UTC at an instant, in minutes (DST included). */
const JERUSALEM_OFFSET = (instant: Date): number => {
  const local = new Date(instant.toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' }));
  const utc = new Date(instant.toLocaleString('en-US', { timeZone: 'UTC' }));
  return (local.getTime() - utc.getTime()) / 60_000;
};

/** An instant's Jerusalem clock as `HH:mm` (24-hour). */
export function jerusalemClock(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

/** `2026-12-04` + `09:00` read as Jerusalem time, as an ISO instant. */
export function jerusalemInstant(day: string, time: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const guess = new Date(Date.UTC(year, month - 1, date, hour, minute));
  const offset = JERUSALEM_OFFSET(guess);
  return new Date(guess.getTime() - offset * 60_000).toISOString();
}

/** Tomorrow in Jerusalem as `YYYY-MM-DD`: the earliest day Schedule offers (same day could land in the past). */
export function earliestScheduleDay(now: Date): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(now.getTime() + 24 * 3_600_000));
  return day;
}

export type RecipientsBucket = 'up_to_5' | 'up_to_20' | 'up_to_50' | 'over_50';
export const recipientsBucket = (count: number): RecipientsBucket => (count <= 5 ? 'up_to_5' : count <= 20 ? 'up_to_20' : count <= 50 ? 'up_to_50' : 'over_50');

export type ChannelsKey = 'app' | 'app_push' | 'app_email' | 'app_push_email';
export function channelsKey(recipients: readonly MessageRecipient[]): ChannelsKey {
  const push = recipients.some((r) => r.channels.includes('push'));
  const email = recipients.some((r) => r.channels.includes('email'));
  return push && email ? 'app_push_email' : push ? 'app_push' : email ? 'app_email' : 'app';
}

/** Check's channel counts: how many of the recipients each channel reaches. */
export function channelCounts(recipients: readonly MessageRecipient[]): { app: number; push: number; email: number } {
  return {
    app: recipients.filter((r) => r.channels.includes('app')).length,
    push: recipients.filter((r) => r.channels.includes('push')).length,
    email: recipients.filter((r) => r.channels.includes('email')).length,
  };
}

/** Who is sent to: those not excluded by the cadence, minus the ones with missing details the accountant leaves out (the default). */
export function sendableIds(recipients: readonly MessageRecipient[]): string[] {
  return recipients.filter((r) => r.excluded === null).map((r) => r.profileId);
}

/** MUT-1818: the count on the desk's Messages entry: nothing at 0, the number up to 99, then 99+. */
export function unreadBadge(count: number): string | null {
  if (count <= 0) return null;
  return count > 99 ? '99+' : String(count);
}
