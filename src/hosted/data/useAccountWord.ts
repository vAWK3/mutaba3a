import { useLanguage } from '../../lib/i18n/core';
import { usePaymentAccounts } from './paymentAccountQueries';
import { accountWordOf } from './reconcileFindings';

/** MUT-2117: an account id as "Card ··4821" (or a bank account's label), from the profile's payment accounts; null until known. Never more than the last 4 digits (AC8). */
export function useAccountWord(profileId: string, load = false): (id: string | null) => string | null {
  const { t } = useLanguage();
  // Passive unless `load`: a page that shows account words asks once (the same cached query), the rest only read what is there.
  const accounts = usePaymentAccounts(profileId, load && profileId !== '').data ?? [];
  const words = { card: t('hosted.paymentAccounts.card'), bank: t('hosted.paymentAccounts.account') };
  return (id) => {
    const account = accounts.find((a) => a.id === id);
    return account ? accountWordOf(account, words) : null;
  };
}
