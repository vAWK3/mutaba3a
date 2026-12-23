import type { Language } from '../../../lib/i18n/types';
import { ApiError } from '../../api/client';
import { formatMonth } from '../../format/ledger';

type Translate = (key: string, params?: Record<string, string>) => string;

/** One line for a refused write. The month is named when it is the reason. */
export function ledgerErrorText(error: unknown, t: Translate, language: Language): string {
  if (!(error instanceof ApiError)) return t('hosted.ledgerBooks.errors.failed');
  const details = (error.details ?? {}) as { month?: string; reason?: string; openingDate?: string };
  if (error.code === 'PERIOD_CLOSED') return details.month ? t('hosted.ledgerBooks.errors.monthClosed', { month: formatMonth(details.month, language) }) : t('hosted.ledgerBooks.errors.failed');
  if (details.reason === 'BEFORE_BOOKS' && details.openingDate) return t('hosted.ledgerBooks.errors.beforeBooks', { month: formatMonth(details.openingDate, language) });
  if (error.code === 'CONTROL_ACCOUNT') return t('hosted.ledgerBooks.errors.control');
  if (details.reason === 'VERSION_MISMATCH' || error.code === 'ALREADY_REVERSED') return t('hosted.ledgerBooks.errors.changed');
  return t('hosted.ledgerBooks.errors.failed');
}
