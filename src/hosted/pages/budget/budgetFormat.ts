import { getLocale } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import type { Currency } from '../../api/client';
import { formatDecimal } from '../../format/DecimalAmount';
import type { BudgetLine, BudgetSuggestion } from './budgetRules';

type T = (key: string, vars?: Record<string, string>) => string;

export const isWhole = (value: string): boolean => !/\.\d*[1-9]/.test(value);
export const amountText = (value: string, currency: Currency, language: Language): string => formatDecimal(value, currency, language, isWhole(value));

/** «آذار 2027» / "March 2027": Levantine month names through getLocale. */
export function monthName(month: string, language: Language, style: 'long' | 'short' = 'long', year = true): string {
  return new Intl.DateTimeFormat(getLocale(language), { month: style, ...(year ? { year: 'numeric' as const } : {}), timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
}

/** "Jan – Feb", or one month's name. */
export function runName(from: string, to: string, language: Language): string {
  const name = (m: string) => monthName(m, language, 'short', false);
  return from === to ? name(from) : `${name(from)} – ${name(to)}`;
}

/** A financial year on screen: 2027, or 2027/28 when it crosses the calendar year. */
export function yearName(months: readonly string[]): string {
  const [first, last] = [months[0]!.slice(0, 4), months[months.length - 1]!.slice(0, 4)];
  return first === last ? first : `${first}/${last.slice(2)}`;
}

export interface Names {
  categories: ReadonlyMap<string, string>;
  customers: ReadonlyMap<string, string>;
}

/** What a line is called: the name the person gave it, else what it is about. */
export function lineName(line: Pick<BudgetLine, 'direction' | 'name' | 'categoryId' | 'customerId' | 'transfer'>, names: Names, t: T): string {
  if (line.name) return line.name;
  if (line.direction === 'TRANSFER') return line.transfer?.profileName ? t(`hosted.budget.transfer.${line.transfer.side}`, { profile: line.transfer.profileName }) : t('hosted.budget.groups.transfers');
  if (line.direction === 'IN') return line.customerId ? (names.customers.get(line.customerId) ?? '—') : t('hosted.budget.incomeLine');
  return line.categoryId ? (names.categories.get(line.categoryId) ?? '—') : t('hosted.budget.uncategorized');
}

export function suggestionName(s: BudgetSuggestion, names: Names, t: T): string {
  return s.customerId ? (s.customerName ?? '—') : lineName({ direction: s.direction, name: null, categoryId: s.categoryId, customerId: null, transfer: null }, names, t);
}
