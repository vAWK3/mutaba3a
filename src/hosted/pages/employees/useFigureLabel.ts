import { useLanguage } from '../../../lib/i18n/core';
import { overtimeRates, type FigureKey } from './hoursRules';

/** A figure's column or fact name; the overtime bands carry the country's rates. */
export function useFigureLabel(): (key: FigureKey, jurisdiction: string) => string {
  const { t } = useLanguage();
  return (key, jurisdiction) => {
    if (key !== 'overtime1' && key !== 'overtime2') return t(`hosted.employees.hours.figure.${key}`);
    return t('hosted.employees.hours.figure.overtime', { rate: `\u2066${overtimeRates(jurisdiction)[key === 'overtime1' ? 0 : 1]}%\u2069` });
  };
}
