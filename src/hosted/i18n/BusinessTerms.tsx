/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react';
import { I18nOverlay, type Dictionary } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import type { HostedProfile } from '../api/client';
import { useMeOrNull } from '../session/me';
import en from './business/en.json';
import ar from './business/ar.json';
import he from './business/he.json';

/**
 * MUT-2035 (ADR-567, epic MUT-2025): on a business profile the amount state reads To collect / Collected / Partly collected
 * and To pay / Paid / Partly paid (glossary S6, S8). The words live in `business/{en,ar,he}.json`: the dictionary's own key
 * paths, only the strings that differ. A component asks `t()` as before; the profile route lays this overlay over it, so a
 * personal profile, the Glance across profiles and the desk read the dictionary unchanged. MUT-2030's new screens use the
 * same keys (`hosted.status.*`, `hosted.income.kind*`, `hosted.invoices.tabs.*`, `hosted.bills.state.*`, ...) and get the words for free.
 */
const OVERLAYS: Record<Language, Dictionary> = { en, ar, he };

/** Whether the business terms apply: the API names `business_terms` and the open profile is a business one. */
export function useBusinessTerms(profile: Pick<HostedProfile, 'business'> | null): boolean {
  const features = useMeOrNull()?.user.features;
  return profile?.business === true && features?.includes('business_terms') === true;
}

export function BusinessTermsOverlay({ profile, children }: { profile: Pick<HostedProfile, 'business'>; children: ReactNode }) {
  return (
    <I18nOverlay overlays={OVERLAYS} active={useBusinessTerms(profile)}>
      {children}
    </I18nOverlay>
  );
}
