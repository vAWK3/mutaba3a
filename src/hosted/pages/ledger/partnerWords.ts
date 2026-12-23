import { useLanguage } from '../../../lib/i18n/core';
import { partnerKey, percentOf } from './ledgerRules';

const APPS: Record<string, string> = { SONDOK: 'Sondok', MTHOOL: 'Mthool', MALAFAT: 'Malafat' };
/** The parts an app's event can name: a card company's own name follows the first two, a VAT rate the third. */
const NAMED = [
  ['card_', 'card'],
  ['clearing_', 'clearing'],
] as const;

/** What a partner app's event and each of its parts are called. */
export function usePartnerWords() {
  const { t } = useLanguage();
  return {
    app: (provider: string) => APPS[provider] ?? provider,
    event: (type: string) => t(`hosted.ledgerBooks.events.${type.replaceAll('.', '_')}`),
    /** `SONDOK:pos.daily_close:card_isracard` → "Card · isracard". */
    role: (key: string) => {
      const { event, part } = partnerKey(key);
      if (event !== 'payroll.run_summary') {
        const named = NAMED.find(([prefix]) => part.startsWith(prefix));
        if (named) return `${t(`hosted.ledgerBooks.roles.${named[1]}`)} · ${part.slice(named[0].length).replaceAll('_', ' ')}`;
        if (/^sales_\d+$/.test(part)) return t('hosted.ledgerBooks.salesAt', { rate: percentOf(part.slice('sales_'.length)) });
      }
      return t(`hosted.ledgerBooks.roles.${part}`);
    },
  };
}
