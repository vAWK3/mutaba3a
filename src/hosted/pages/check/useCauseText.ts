import { useLanguage } from '../../../lib/i18n/core';
import type { Cause } from '../../data/booksCheckRules';

/** The cause label of a row, in the person's language (a label, not a sentence). */
export function useCauseText() {
  const { t } = useLanguage();
  return (cause: Cause | null): string => (cause ? t(`hosted.booksCheck.cause.${cause.key}`, cause.vars ?? {}) : '');
}
