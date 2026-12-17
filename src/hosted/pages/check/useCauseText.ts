import { useLanguage } from '../../../lib/i18n/core';
import type { Cause } from '../../data/booksCheckRules';
import { useAccountWord } from '../../data/useAccountWord';
import { useOptionalProfile } from '../../session/me';
import { monthName } from '../../data/reconcileFindings';

/** The cause label of a row, in the person's language (a label, not a sentence). MUT-2117: an `accountId` reads as the account's words, a `date` as its month. */
export function useCauseText() {
  const { t, language } = useLanguage();
  const profile = useOptionalProfile();
  const accountWord = useAccountWord(profile?.id ?? '');
  return (cause: Cause | null): string => {
    if (!cause) return '';
    const vars = { ...(cause.vars ?? {}) };
    if (vars.accountId !== undefined) vars.account = accountWord(vars.accountId) ?? '';
    if (cause.key === 'R18') vars.month = vars.date ? monthName(vars.date, language) : '';
    return t(`hosted.booksCheck.cause.${cause.key}`, vars);
  };
}
