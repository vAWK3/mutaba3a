import type { Currency } from '../../api/client';
import type { UnassignedFile } from '../../data/unassignedQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { minorStringToDecimal } from '../../format/minor';
import type { Language } from '../../../lib/i18n/types';
import type { PluralTranslate } from '../../../lib/i18n/plural';
import { isolate } from '../sharing/sharingRules';

type T = (key: string, vars?: Record<string, string | number>) => string;

export function amountOf(file: UnassignedFile, language: Language): string | null {
  const { amountMinor, currency } = file.read;
  return amountMinor && currency ? formatDecimal(minorStringToDecimal(amountMinor, currency as Currency), currency as Currency, language) : null;
}

/** What was read, in one line: the name on it and the total; or that it is still being read, or couldn't be. */
export function readLine(file: UnassignedFile, t: T, language: Language): string[] {
  if (file.readState === 'READING') return [t('hosted.review.chip.reading')];
  const amount = amountOf(file, language);
  if (file.readState === 'FAILED' && !file.read.party && !amount) return [t('hosted.review.chip.failed')];
  return [...(amount ? [t('hosted.unassigned.total', { amount: isolate(amount) })] : []), file.read.party ?? t('hosted.review.unnamed')];
}

/** Why this suggestion, in plain words. */
export function reasonOf(s: NonNullable<UnassignedFile['suggestion']>, t: T, tp: PluralTranslate): string {
  const name = isolate(s.name);
  if (s.reason !== 'ASSIGNED_BEFORE') return t(`hosted.unassigned.reason.${s.reason}`, { name });
  return s.count ? tp('hosted.unassigned.reason.ASSIGNED_BEFORE', s.count, { name }) : t('hosted.unassigned.reason.FILED_THERE', { name });
}
