import { getLocale, type TranslationVars } from '../../../../lib/i18n/core';
import type { Language } from '../../../../lib/i18n/types';
import type { Currency, IssuedDocumentEvent } from '../../../api/client';
import { formatDecimal } from '../../../format/DecimalAmount';
import { CLOCK_24H } from '../../../format/dates';

/**
 * MUT-1909 (epic MUT-1586): what the History row and the notes show, as plain data. The log comes oldest first from the
 * server; the screen reads it newest first, a day at a time. Nothing here sends or stores anything.
 */

/** What `useLanguage().t` is: a key and its variables. */
export type Translate = (key: string, vars?: TranslationVars) => string;

/** Entries shown before "Show all" (R6). */
export const HISTORY_VISIBLE = 6;
/** The longest a note may be (server MUT-1599). */
export const NOTE_MAX = 2000;
/** The counter shows once this many characters remain. */
export const NOTE_COUNTER_FROM = 200;

const SEND_KINDS: ReadonlySet<IssuedDocumentEvent['kind']> = new Set(['SENT', 'SEND_FAILED', 'BOUNCED']);

/** R4: the last send went wrong (bounced or not sent) and no later send has gone through. */
export function lastSendFailed(events: readonly IssuedDocumentEvent[]): boolean {
  const last = [...events].reverse().find((e) => SEND_KINDS.has(e.kind));
  return last !== undefined && last.kind !== 'SENT';
}

/** The viewer's own calendar day of an instant, YYYY-MM-DD (the same zone the clock times use). */
export function dayKeyOf(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "14:30", 24-hour. */
export function clockOf(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', ...CLOCK_24H }).format(new Date(iso));
}

/** "9 Dec" / «9 كانون الأول», or Today and Yesterday. */
export function dayLabelOf(iso: string, language: Language, t: Translate, now: Date = new Date()): string {
  const key = dayKeyOf(iso);
  if (key === dayKeyOf(now.toISOString())) return t('hosted.issue.history.today');
  if (key === dayKeyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12).toISOString())) return t('hosted.issue.history.yesterday');
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: language === 'ar' ? 'long' : 'short' }).format(new Date(iso));
}

/** An address or a number inside a sentence keeps its own direction (R13); the isolate is `<bdi dir="ltr">` for plain text. */
const ltr = (value: string) => `⁦${value}⁩`;

export interface HistoryRow {
  /** Stable while the log only grows: the entry's place from the oldest. */
  key: string;
  order: number;
  text: string;
  /** Only a send that went wrong (status only when wrong). */
  problem: boolean;
  at: string;
  /** "You", a name, "Former member", or null when nobody did it (the system, Malafat). */
  person: string | null;
  /** What a screen reader adds after the entry: ", by you", ", by Sami", or nothing. */
  by: string;
}

const paperMark = (t: Translate, e: IssuedDocumentEvent) => (e.copyMark === null ? '' : ` · ${t(e.certifiedCopy ? 'hosted.copies.certified' : e.copyMark === 'ORIGINAL' ? 'hosted.issue.history.mark.original' : 'hosted.issue.history.mark.copy')}`);

function textOf(t: Translate, e: IssuedDocumentEvent, currency: Currency, language: Language): string {
  const k = (key: string, vars?: Record<string, string>) => t(`hosted.issue.history.ev.${key}`, vars);
  const amount = e.amount === null ? '' : formatDecimal(e.amount, currency, language);
  const to = e.to === null ? null : ltr(e.to);
  switch (e.kind) {
    case 'ISSUED':
      return k('issued');
    case 'SENT':
      return (to ? k('sent', { to }) : k(e.channel === 'SMS' ? 'sentSms' : 'sentEmail')) + paperMark(t, e);
    case 'SEND_FAILED':
      return to ? k('sendFailed', { to }) : k('sendFailedNoTo');
    case 'BOUNCED':
      return to ? k('bounced', { to }) : k('bouncedNoTo');
    case 'SHARED':
      return k('shared') + paperMark(t, e);
    case 'DOWNLOADED':
      return k('downloaded') + paperMark(t, e);
    case 'PAYMENT':
      return e.docType && e.number !== null ? k('paymentVia', { amount, document: `${t(`hosted.issue.types.${e.docType}`)} ${e.number}` }) : k('payment', { amount });
    case 'PAYMENT_REVERSED':
      return k('paymentReversed', { amount });
    case 'WRITTEN_OFF':
      return k('writtenOff', { amount });
    case 'WRITE_OFF_UNDONE':
      return k(e.source === 'payment' ? 'writeOffUndoneByPayment' : 'writeOffUndone', { amount });
    case 'CREDITED':
      return k('credited', { number: String(e.number ?? ''), amount });
    case 'CANCELLED':
      return k('cancelled');
    // MUT-1975: a quote's conversions and a document issued from a quote (the type names come from the type keys).
    case 'CONVERTED':
      return k('converted', { document: `${t(`hosted.issue.types.${e.docType ?? 'TAX_INVOICE'}`)} ${e.number ?? ''}`, amount });
    case 'FROM_QUOTE':
      return k('fromQuote', { document: `${t('hosted.issue.types.QUOTE')} ${e.number ?? ''}` });
    // MUT-2010: a quote accepted on its link, or marked accepted (the name given).
    case 'ACCEPTED':
      return k('accepted', { name: e.acceptedName ?? '' });
  }
}

/** Who did it, as the person line reads (R2). */
export function personOf(t: Translate, e: Pick<IssuedDocumentEvent, 'isSelf' | 'actor' | 'actorUserId'>): string | null {
  if (e.isSelf) return t('hosted.issue.history.you');
  if (e.actor) return e.actor.name;
  return e.actorUserId ? t('hosted.issue.history.former') : null;
}

/** The suffix a screen reader adds after the entry: by you, by a name, or nothing. */
const byOf = (t: Translate, e: Pick<IssuedDocumentEvent, 'isSelf' | 'actor'>) => (e.isSelf ? t('hosted.issue.history.a11y.byYou') : e.actor ? t('hosted.issue.history.a11y.byName', { name: e.actor.name }) : '');

/** The log as rows, newest first. */
export function historyRows(t: Translate, language: Language, currency: Currency, events: readonly IssuedDocumentEvent[]): HistoryRow[] {
  return events
    .map((e, i): HistoryRow => {
      const text = textOf(t, e, currency, language);
      return {
        key: String(i),
        order: i,
        text,
        problem: e.kind === 'SEND_FAILED' || e.kind === 'BOUNCED',
        at: e.at,
        person: personOf(t, e),
        by: byOf(t, e),
      };
    })
    .reverse();
}

/** Rows grouped by the viewer's calendar day, keeping the order. */
export function byDay<T extends { at: string }>(rows: readonly T[]): { day: string; rows: T[] }[] {
  const groups: { day: string; rows: T[] }[] = [];
  for (const row of rows) {
    const day = dayKeyOf(row.at);
    const last = groups.at(-1);
    if (last?.day === day) last.rows.push(row);
    else groups.push({ day, rows: [row] });
  }
  return groups;
}

/** The note's length bucket for analytics (never the text). */
export function lengthBucket(body: string): 'up_to_50' | 'from_51_to_200' | 'over_200' {
  const n = [...body.trim()].length;
  return n <= 50 ? 'up_to_50' : n <= 200 ? 'from_51_to_200' : 'over_200';
}

/** A record without one key (a small immutable delete). */
export function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
}
