import type { Language } from '../../lib/i18n/types';
import { getLocale } from '../../lib/i18n/core';
import type { ExpenseListItem, VatAtRisk } from '../api/client';
import { formatDay } from '../format/dates';
import { formatDecimal } from '../format/DecimalAmount';
import { countBucket } from './booksCheckRules';

/**
 * MUT-1796 (epic MUT-1402, ux.md §2): what the VAT line on Needs receipt shows. Pure, so every state is a unit test. The
 * server counts and prices (MUT-1795); this file only decides which line, if any, the person sees. Never an expense total.
 */

export interface VatLine {
  /** `full`: the VAT figure and the count; `count`: the count only (an unknown rate, or nothing that prices above ₪0). */
  kind: 'full' | 'count';
  /** Whole shekels as a decimal string (never a float), `full` only. */
  figure: string;
  count: number;
  period: { key: string; start: string; end: string };
}

/** S1-S7, S14: null = no line (not registered, no period, nothing to miss, Later chosen, flag off or a failed read). */
export function vatLineOf(risk: VatAtRisk | undefined): VatLine | null {
  if (!risk || risk.later || risk.count <= 0 || !risk.period) return null;
  if (risk.state !== 'OK' && risk.state !== 'RATE_MISSING') return null;
  const figure = risk.state === 'OK' && risk.vatMinor !== null ? ((BigInt(risk.vatMinor) + 50n) / 100n).toString() : '0';
  // Never ₪0 (S5): a figure that rounds to nothing, or only foreign or unknown amounts, says the count.
  return { kind: figure !== '0' ? 'full' : 'count', figure, count: risk.count, period: risk.period };
}

/** The contract's size bucket and the filer's rhythm, for `vat_at_risk_shown`. */
export function lineEventFacts(line: VatLine): { state: 'ok' | 'count_only'; count_bucket: ReturnType<typeof countBucket>; period_kind: 'monthly' | 'bimonthly' } {
  const months = monthIndex(line.period.end) - monthIndex(line.period.start) + 1;
  return { state: line.kind === 'full' ? 'ok' : 'count_only', count_bucket: countBucket(line.count), period_kind: months <= 1 ? 'monthly' : 'bimonthly' };
}

const monthIndex = (day: string): number => {
  const at = new Date(`${day}T00:00:00Z`);
  return at.getUTCFullYear() * 12 + at.getUTCMonth();
};

/** «Nov–Dec» / «Dec»; Arabic and Hebrew spell the months out (Levantine through getLocale). `long` adds the year. */
export function periodLabel(period: { start: string; end: string }, language: Language, long = false): string {
  const month = language === 'en' && !long ? 'short' : 'long';
  const at = (day: string) => new Intl.DateTimeFormat(getLocale(language), { month, ...(long ? { year: 'numeric' as const } : {}), timeZone: 'UTC' }).format(new Date(`${day.slice(0, 7)}-01T00:00:00Z`));
  const from = at(period.start);
  const to = at(period.end);
  return from === to ? from : `${from}–${to}`;
}

/** Whole shekels as the line writes them (₪779), isolated by the caller in RTL. */
export const figureText = (figure: string, language: Language): string => formatDecimal(figure, 'ILS', language, true);

export interface ShareRow {
  supplier: string;
  date: string;
  amount: string;
}

/** The period's Needs receipt rows, oldest first, for Share list. Supplier, day and the row's own amount; nothing else. */
export function shareRowsOf(items: readonly ExpenseListItem[], period: { start: string; end: string }, language: Language): ShareRow[] {
  return items
    .filter((e) => e.occurredOn >= period.start && e.occurredOn <= period.end)
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn))
    .map((e) => ({
      supplier: e.title ?? e.vendor ?? '—',
      date: formatDay(e.occurredOn, language),
      amount: formatDecimal(e.amount.replace(/^-/, ''), e.currency, language),
    }));
}

export const shareTextOf = (title: string, rows: readonly ShareRow[]): string => [title, ...rows.map((r) => `${r.supplier} · ${r.date} · ${r.amount}`)].join('\n');
