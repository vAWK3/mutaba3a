import { useCallback } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { foldText } from '../../lib/text/searchFold';
import type { HostedProfile } from '../api/client';
import { useMeOrNull } from '../session/me';

/** A business as an answer names it: the main name, and the names it filled in per language. */
export interface NamedBusiness {
  name: string;
  names?: HostedProfile['names'];
}

/**
 * MUT-2861: a business's name as the screen shows it: in the screen's language, else English, else the main name.
 * Display only: edit forms, documents, customer texts, account holders and anything saved or sent use `name`.
 */
export const shownName = (business: NamedBusiness, language: Language): string => business.names?.[language] || business.names?.en || business.name;

/** Whether any of the business's names holds the query, ignoring case and Arabic and Hebrew letter variants. */
export function matchesBusinessName(business: NamedBusiness, query: string): boolean {
  const needle = foldText(query);
  return !needle || [business.name, ...Object.values(business.names ?? {})].some((name) => foldText(name).includes(needle));
}

export function useShownName(): (business: NamedBusiness) => string {
  const { language } = useLanguage();
  return useCallback((business: NamedBusiness) => shownName(business, language), [language]);
}

/** For an answer that names one of the person's businesses by id: its shown name, else what the answer said. */
export function useShownProfileName(): (profileId: string, fallback: string) => string {
  const shown = useShownName();
  const profiles = useMeOrNull()?.profiles;
  return useCallback(
    (profileId: string, fallback: string) => {
      const profile = profiles?.find((p) => p.id === profileId);
      // A business with no name per language keeps what the answer said.
      return profile?.names ? shown(profile) : fallback;
    },
    [profiles, shown],
  );
}
