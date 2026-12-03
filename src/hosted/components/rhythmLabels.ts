import { useLanguage } from '../../lib/i18n/core';
import type { Schemas } from '../api/client';

export type RhythmKind = NonNullable<Schemas['ReportingRhythmKind']>;
const KEY: Record<RhythmKind, string> = { MONTHLY: 'monthly', BIMONTHLY: 'bimonthly', YEARLY: 'yearly', UNSURE: 'unsure' };

/** The label of a rhythm kind ("Every two months"). */
export const useRhythmLabel = () => {
  const { t } = useLanguage();
  return (kind: RhythmKind) => t(`hosted.rhythm.${KEY[kind]}`);
};
