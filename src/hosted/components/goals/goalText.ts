import { useTp } from '../../../lib/i18n/plural';
import { getLocale, useLanguage } from '../../../lib/i18n/core';
import { minorToDecimal } from '../../format/currencies';
import { formatDecimal } from '../../format/DecimalAmount';
import type { Currency } from '../../api/client';
import { monthText } from '../../data/goalRules';
import { formatMonthName } from '../../format/dates';

/** Money and months as the Goals pages write them. Months carry their year outside the current one. */
export function useGoalText(today: string) {
  const { t, language } = useLanguage();
  const tp = useTp();
  // Whole amounts without decimals: a goal is planned in round figures
  const money = (minor: number, currency: Currency) => {
    const value = minorToDecimal(minor, currency);
    return formatDecimal(value, currency, language, !/\.0*[1-9]/.test(value));
  };
  const month = (n: number) => {
    const text = monthText(n);
    return text.slice(0, 4) === today.slice(0, 4) ? formatMonthName(text, language) : new Intl.DateTimeFormat(getLocale(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${text}-01T00:00:00Z`));
  };
  return { t, tp, money, month, thisMonth: formatMonthName(today, language) };
}
