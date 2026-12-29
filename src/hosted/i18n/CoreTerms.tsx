import type { ReactNode } from 'react';
import { I18nOverlay, type Dictionary } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import type { HostedProfile } from '../api/client';
import { offers } from '../data/jurisdiction';
import en from './core/en.json';
import ar from './core/ar.json';
import he from './core/he.json';

/**
 * MUT-2420 (ADR-785): a business whose country has no rules of its own reads invoice and tax, not one country's tax
 * invoice and VAT. The words live in `core/{en,ar,he}.json`: the dictionary's own key paths, only the strings that differ,
 * as the business terms do (BusinessTerms.tsx). Everyone else reads the dictionary unchanged.
 */
const OVERLAYS: Record<Language, Dictionary> = { en, ar, he };

export function CoreTermsOverlay({ profile, children }: { profile: Pick<HostedProfile, 'jurisdiction'>; children: ReactNode }) {
  return (
    <I18nOverlay overlays={OVERLAYS} active={!offers(profile, 'STATUTORY_VAT')}>
      {children}
    </I18nOverlay>
  );
}
