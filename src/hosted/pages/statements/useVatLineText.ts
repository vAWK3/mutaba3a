import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { figureText, periodLabel, type VatLine } from '../../data/vatAtRiskRules';

/** A figure inside a sentence keeps its own left-to-right order in Arabic and Hebrew (LRI … PDI). */
export const isolate = (text: string): string => `\u2066${text}\u2069`;

/**
 * MUT-1796: the VAT line's words, one place for Needs receipt and Books check's R17 row. `headline` is the figure's
 * sentence (or the count where no figure is stated), `meta` the count and period beside it; both are empty strings only
 * where the line has nothing to add.
 */
export function useVatLineText() {
  const { t, language } = useLanguage();
  const tp = useTp();
  return (line: VatLine): { headline: string; meta: string; label: string } => {
    const period = periodLabel(line.period, language);
    const periodLong = periodLabel(line.period, language, true);
    if (line.kind === 'count') {
      const headline = tp('hosted.expenses.vatRisk.countOnly', line.count, { period });
      return { headline, meta: '', label: headline };
    }
    const amount = isolate(figureText(line.figure, language));
    return {
      headline: t('hosted.expenses.vatRisk.line', { amount }),
      meta: tp('hosted.expenses.vatRisk.meta', line.count, { period }),
      label: tp('hosted.expenses.vatRisk.a11y', line.count, { amount, periodLong }),
    };
  };
}
