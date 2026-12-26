/**
 * MUT-2622 (ADR-796): personal money in, on the person's own You. Pure. A regular amount is asked about once a month from
 * its payday; nothing is ever recorded without the answer.
 */
import { addMonths, endOfMonth, monthOf, type IsoDate, type IsoMonth } from '../dates.js';
import { dueIn, type RegularKind } from './rules.js';

export const MONEY_KINDS = ['SALARY', 'FROM_BUSINESS', 'RENT', 'PENSION', 'INVESTMENTS', 'GIFT', 'OTHER'] as const;
export type MoneyKind = (typeof MONEY_KINDS)[number];

export const MONTH_STATES = ['RECEIVED', 'NOT_RECEIVED'] as const;
export type MonthState = (typeof MONTH_STATES)[number];

/** The months before this one that are still asked about. */
export const MONTHS_ASKED_BACK = 3;
/** A statement's amount this close to the expected one is taken to be the same money (percent). */
const STATEMENT_SPREAD = 20n;

/** The day it is expected in `month`: 29, 30 and 31 fall on the last day of a shorter month. */
export function payDateIn(payDay: number, month: IsoMonth): IsoDate {
  const last = endOfMonth(`${month}-01`);
  return (payDay >= Number(last.slice(8)) ? last : `${month}-${String(payDay).padStart(2, '0')}`) as IsoDate;
}

export interface MoneyInItem {
  id: string;
  kind: RegularKind;
  currency: string;
  amountMinor: bigint | null;
  intervalMonths: number;
  startMonth: IsoMonth;
  endMonth: IsoMonth | null;
  name: string | null;
  moneyKind: string | null;
  payDay: number | null;
}

/** An item that is asked about: money in with a kind and a payday. */
export const isAsked = <T extends MoneyInItem>(item: T): item is T & { moneyKind: string; payDay: number; amountMinor: bigint } =>
  item.moneyKind !== null && item.payDay !== null && item.amountMinor !== null && item.kind !== 'COST';

/** The months it has reached its payday in and may still be answered, oldest first. */
export function monthsDue(item: MoneyInItem, today: IsoDate): IsoMonth[] {
  if (!isAsked(item)) return [];
  const current = monthOf(today);
  return Array.from({ length: MONTHS_ASKED_BACK + 1 }, (_, i) => addMonths(current, i - MONTHS_ASKED_BACK)).filter((m) => dueIn(item, m) && payDateIn(item.payDay, m) <= today);
}

/** A received payment as the month's matching reads it. */
export interface MoneyRow {
  id: string;
  currency: string;
  amountMinor: bigint;
  receivedOn: IsoDate;
  moneyKind: string | null;
  payer: string | null;
  /** It was read from a bank statement, or a statement row was linked to it. */
  onStatement: boolean;
}

const folded = (s: string | null) => (s ?? '').trim().toLocaleLowerCase();

/** Recorded by hand in that month with the same kind and payer: it is this item's, and nothing is asked. */
export function loggedByHand(item: MoneyInItem, month: IsoMonth, rows: readonly MoneyRow[], claimed: ReadonlySet<string>): MoneyRow | null {
  return rows.find((r) => !claimed.has(r.id) && !r.onStatement && monthOf(r.receivedOn) === month && r.currency === item.currency && r.moneyKind === item.moneyKind && folded(r.payer) === folded(item.name)) ?? null;
}

/** What a statement already brought that month and may be this: the nearest amount. */
export function onStatementFor(item: MoneyInItem, month: IsoMonth, rows: readonly MoneyRow[], claimed: ReadonlySet<string>): MoneyRow | null {
  const expected = item.amountMinor;
  if (expected === null) return null;
  const off = (v: bigint) => (v > expected ? v - expected : expected - v);
  const fits = rows.filter((r) => !claimed.has(r.id) && r.onStatement && monthOf(r.receivedOn) === month && r.currency === item.currency && (r.moneyKind === null || r.moneyKind === item.moneyKind) && off(r.amountMinor) * 100n <= expected * STATEMENT_SPREAD);
  return fits.sort((a, b) => (off(a.amountMinor) < off(b.amountMinor) ? -1 : off(a.amountMinor) > off(b.amountMinor) ? 1 : a.id < b.id ? -1 : 1))[0] ?? null;
}

/**
 * What a received payment says as money in. Added to an answer only for the person whose You it is: an accountant's or a
 * member's read of the same row gets none of it. Absent when there is nothing to say, so older answers are unchanged.
 */
export function moneyFields(p: { moneyKind?: string | null; payer?: string | null; statementConfirmId?: string | null; statementLinkConfirmId?: string | null }) {
  return {
    ...(p.moneyKind ? { moneyKind: p.moneyKind as MoneyKind } : {}),
    ...(p.payer ? { payer: p.payer } : {}),
    ...(p.moneyKind && (p.statementConfirmId ?? p.statementLinkConfirmId) ? { onStatement: true } : {}),
  };
}
