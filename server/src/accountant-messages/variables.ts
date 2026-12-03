import { ARABIC_LOCALE, HEBREW_LOCALE, todayIn, type IsoDate } from '../dates.js';
import { vatPackFor } from '../vat-periods/pack.js';
import type { VatPeriod, VatPeriodKind } from '../vat-periods/types.js';

/**
 * MUT-980 (epic MUT-977): the closed list of variables an accountant's message may use, and how each is filled for one
 * client. A message is stored with tokens (`{{clientName}}`); `fill` (fill.ts) swaps them for the values below.
 */
export const MESSAGE_LOCALES = ['ar', 'en', 'he'] as const;
export type MessageLocale = (typeof MESSAGE_LOCALES)[number];

export const MESSAGE_VARIABLES = ['clientName', 'businessName', 'accountantName', 'officeName', 'vatPeriod', 'vatDueDate'] as const;
export type MessageVariable = (typeof MESSAGE_VARIABLES)[number];
export type MessageValues = Partial<Record<MessageVariable, string | null>>;

const TOKEN = /\{\{\s*([A-Za-z0-9_]*)\s*\}\}/g;
const KNOWN: ReadonlySet<string> = new Set(MESSAGE_VARIABLES);

export function isMessageVariable(name: string): name is MessageVariable {
  return KNOWN.has(name);
}

/** Every token name in the body, in order (an empty `{{ }}` is the empty name). */
export function tokenNamesOf(body: string): string[] {
  return [...body.matchAll(TOKEN)].map((m) => m[1]!);
}

/** Token names that are not one of the six: the editor and the save both refuse them. */
export function unknownTokensOf(body: string): string[] {
  return [...new Set(tokenNamesOf(body).filter((n) => !KNOWN.has(n)))];
}

const intlTag = (locale: MessageLocale): string => (locale === 'ar' ? ARABIC_LOCALE : locale === 'he' ? HEBREW_LOCALE : 'en-GB');

function monthOf(year: number, month: number, locale: MessageLocale): string {
  return new Intl.DateTimeFormat(intlTag(locale), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** "October", "October - November" (two months), the year only when the period is not in the current year; a year alone for a yearly period. */
export function vatPeriodText(period: VatPeriod, locale: MessageLocale, thisYear: number): string {
  if (period.kind === 'YEARLY') return String(period.year);
  const first = monthOf(period.year, period.firstMonth, locale);
  const text = period.firstMonth === period.lastMonth ? first : `${first} - ${monthOf(period.year, period.lastMonth, locale)}`;
  return period.year === thisYear ? text : `${text} ${period.year}`;
}

/** "15 December": the day and the month's name, with the year when it is not the current one. */
export function dueDateText(date: IsoDate, locale: MessageLocale, thisYear: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(intlTag(locale), { day: 'numeric', month: 'long', ...(y === thisYear ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** The period of the key that holds `today`. */
function currentPeriodOf(kind: Exclude<VatPeriodKind, 'NONE'>, today: IsoDate, country: string | null): VatPeriod | null {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const key = kind === 'MONTHLY' ? `${year}-M${month}` : kind === 'BIMONTHLY' ? `${year}-B${Math.ceil(month / 2)}` : `${year}-Y`;
  return vatPackFor(country).vat.periods.fromKey(key);
}

export interface VatFacts {
  /** What the client files (the accountant's choice, else the business type's default, else NONE). */
  kind: VatPeriodKind;
  country: string | null;
  /** The latest announced period's key and state, when there is one. */
  latest: { periodKey: string; state: string } | null;
}

/**
 * The period a message is about: the latest ended period unless the accountant already confirmed it, else the current
 * one. NONE files nothing: no period, no date (both variables are then dropped).
 */
export function vatPeriodFor(facts: VatFacts, today: IsoDate): VatPeriod | null {
  if (facts.kind === 'NONE') return null;
  const periods = vatPackFor(facts.country).vat.periods;
  const ended = periods.latestEnded(facts.kind, today);
  const confirmed = ended !== null && facts.latest !== null && facts.latest.periodKey === ended.key && facts.latest.state === 'CONFIRMED';
  return ended !== null && !confirmed ? ended : currentPeriodOf(facts.kind, today, facts.country);
}

export interface MessageContext {
  locale: MessageLocale;
  /** The client's owner (their display name) and the client book's name. */
  clientName: string | null;
  businessName: string | null;
  accountantName: string | null;
  officeName: string | null;
  vat: VatFacts;
  /** The client book's timezone and the instant "today" is read at. */
  timezone: string;
  now: Date;
}

/** The six values for one client; an unknown one is null (the fill drops it and reports it). */
export function valuesFor(ctx: MessageContext): Record<MessageVariable, string | null> {
  const clean = (s: string | null) => (s !== null && s.trim().length > 0 ? s.trim() : null);
  const today = todayIn(ctx.timezone, ctx.now);
  const thisYear = Number(today.slice(0, 4));
  const period = vatPeriodFor(ctx.vat, today);
  const due = period ? vatPackFor(ctx.vat.country).vat.periods.dueDate(period) : null;
  return {
    clientName: clean(ctx.clientName),
    businessName: clean(ctx.businessName),
    accountantName: clean(ctx.accountantName),
    officeName: clean(ctx.officeName),
    vatPeriod: period ? vatPeriodText(period, ctx.locale, thisYear) : null,
    vatDueDate: due ? dueDateText(due, ctx.locale, thisYear) : null,
  };
}
