import type { Language } from '../../lib/i18n/types';
import { getLocale, useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { Currency } from '../api/client';
import { HOSTED_CURRENCIES } from '../format/currencies';

/** MUT-1487 (ADR-004): what waits for a receipt or an invoice, counted per currency, never as one number across them. */
export interface NeedsCurrencyCount {
  currency: Currency;
  count: number;
}

interface NeedsPageLike {
  groups: { items: { currency: string }[] }[];
  needsInvoice: { currency: string }[] | null;
}

const COUNT_SEPARATOR = ' · ';

/** The first page's entries by currency: the most first, ties in the pickers' order. */
export function needsCountsByCurrency(page: NeedsPageLike | undefined): NeedsCurrencyCount[] {
  if (!page) return [];
  const tally = new Map<Currency, number>();
  const add = (entry: { currency: string }) => tally.set(entry.currency as Currency, (tally.get(entry.currency as Currency) ?? 0) + 1);
  page.groups.forEach((g) => g.items.forEach(add));
  page.needsInvoice?.forEach(add);
  const order = (c: Currency) => HOSTED_CURRENCIES.indexOf(c as (typeof HOSTED_CURRENCIES)[number]);
  return [...tally]
    .map(([currency, count]) => ({ currency, count }))
    .sort((a, b) => b.count - a.count || order(a.currency) - order(b.currency));
}

function signOf(currency: Currency, language: Language): string {
  const parts = new Intl.NumberFormat(getLocale(language), { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0);
  return parts.find((p) => p.type === 'currency')?.value ?? currency;
}

/** "3" in one currency; "3 ₪ · 1 $" in several. */
export function needsCountText(counts: readonly NeedsCurrencyCount[], language: Language): string {
  if (counts.length === 0) return '';
  if (counts.length === 1) return String(counts[0]!.count);
  return counts.map((c) => `${c.count} ${signOf(c.currency, language)}`).join(COUNT_SEPARATOR);
}

/** The count as shown (`text`) and as a screen reader hears it (`label`), for the Home group and the Statements link. */
export function useNeedsCountLabels(page: NeedsPageLike | undefined): { text: string; label: string; total: number } {
  const { t, language } = useLanguage();
  const tp = useTp();
  const counts = needsCountsByCurrency(page);
  const text = needsCountText(counts, language);
  const total = counts.reduce((n, c) => n + c.count, 0);
  const label = counts.length > 1 ? t('hosted.statements.needsReceiptPer', { counts: text }) : tp('hosted.statements.needsReceiptN', total);
  return { text, label, total };
}
