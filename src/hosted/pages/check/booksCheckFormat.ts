import { getLocale } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import type { Currency } from '../../api/client';
import { formatDecimal } from '../../format/DecimalAmount';
import { minorStringToDecimal, type Side } from '../../data/booksCheckRules';

/** «2 كانون الأول · 14:32»: the run's time in the viewer's zone, Levantine month in Arabic (ADR-253), Latin digits for the clock. */
export function formatRunTime(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const locale = getLocale(language);
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(date);
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  return `${day} · ${time}`;
}

/** A side's amount as text for a screen reader; the screen draws it through `DecimalAmount` (LTR-isolated). */
export function sideAmountText(side: Pick<Side, 'amountMinor' | 'currency'>, language: Language): string {
  if (side.amountMinor === null || side.currency === null) return '';
  return formatDecimal(minorStringToDecimal(side.amountMinor, side.currency), side.currency as Currency, language);
}
