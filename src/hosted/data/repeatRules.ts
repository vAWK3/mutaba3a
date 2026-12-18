import type { Schemas } from '../api/client';

/**
 * MUT-2219 (epic MUT-2005, W2 A + C; server MUT-2008, ADR-657): pure rules of repeating a document. A schedule only
 * proposes: each date shows in To issue and nothing is issued, numbered or sent by it. The server owns the dates; here the
 * form's limits, the one-line summary's parts and what a due date looks like.
 */
export type RepeatSchedule = Schemas['RepeatSchedule'];
export type RepeatEnd = Schemas['RepeatEnd'];

/** The server takes 1, 2, 3 and 12 months (3 since MUT-2219's gaps). */
export const SERVER_INTERVALS = [1, 2, 3, 12] as const;
export type RepeatInterval = (typeof SERVER_INTERVALS)[number];
export const MAX_BILLING_DAY = 28;
/** The server's day for "the last day of the month". */
export const LAST_DAY = 0;
export const REPEAT_COUNT_MAX = 600;
/** Types a document can repeat as (a quote, receipt and credit note cannot). */
export const REPEATABLE = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'] as const;

export const repeatOn = (features: readonly string[] | undefined): boolean => features?.includes('repeat_documents') === true;
export const repeatable = (doc: { docType: string; customerId: string | null }): boolean => (REPEATABLE as readonly string[]).includes(doc.docType) && doc.customerId !== null;

/** The first date offered: the next date on `day` that is after `today` (the last day when `day` is 0). */
export function firstDateFor(day: number, today: string): string {
  const at = new Date(`${today}T00:00:00Z`);
  const [y, m, d] = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()] as const;
  const lastOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pick = (year: number, month: number) => (day === LAST_DAY ? lastOf(year, month) : Math.min(day, lastOf(year, month)));
  let year = y;
  let month = m;
  if (pick(year, month) <= d) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(pick(year, month)).padStart(2, '0')}`;
}

export interface RepeatForm {
  interval: RepeatInterval;
  day: number;
  firstDate: string;
  endKind: 'none' | 'count' | 'date';
  count: string;
  endDate: string;
}

/** Every month on the 1st, from the next 1st, never ending: the form's start and the offer's one tap. */
export const blankForm = (today: string): RepeatForm => ({ interval: 1, day: 1, firstDate: firstDateFor(1, today), endKind: 'none', count: '', endDate: '' });

export function endOf(form: Pick<RepeatForm, 'endKind' | 'count' | 'endDate'>): RepeatEnd | null {
  if (form.endKind === 'none') return { kind: 'none' };
  if (form.endKind === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(form.endDate) ? { kind: 'date', date: form.endDate } : null;
  const n = /^\d{1,3}$/.test(form.count) ? [...form.count].reduce((sum, ch) => sum * 10 + (ch.charCodeAt(0) - 48), 0) : 0;
  return n >= 1 && n <= REPEAT_COUNT_MAX ? { kind: 'count', count: n } : null;
}

export function formOf(schedule: RepeatSchedule): RepeatForm {
  return {
    interval: schedule.interval as RepeatInterval,
    day: schedule.day,
    firstDate: schedule.firstDate,
    endKind: schedule.end.kind,
    count: schedule.end.kind === 'count' ? String(schedule.end.count) : '',
    endDate: schedule.end.kind === 'date' ? schedule.end.date : '',
  };
}

/** A form is valid with a day in range, a first date, and an end the server takes (a date after the first date). */
export function formError(form: RepeatForm, today: string): 'first' | 'end' | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.firstDate) || form.firstDate <= today) return 'first';
  const end = endOf(form);
  if (!end || (end.kind === 'date' && end.date < form.firstDate)) return 'end';
  return null;
}

/** Due dates the person sees as rows: late once the date has passed. */
export const isLate = (date: string, today: string): boolean => date < today;

/** A schedule for this document's customer and type, still going (the document page lists these). */
export const liveFor = (schedules: readonly RepeatSchedule[], doc: { customerId: string | null; docType: string }): RepeatSchedule[] =>
  schedules.filter((s) => s.state !== 'ENDED' && s.customerId === doc.customerId && s.docType === doc.docType);
