/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react';
import { I18nOverlay, type Dictionary } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { useMeOrNull } from '../session/me';
import { PROJECTS_FEATURE } from '../session/features';
import en from './projects/en.json';
import ar from './projects/ar.json';
import he from './projects/he.json';

/**
 * MUT-1457 (ADR-475, AC10): with `projects_v2` on, every matter string reads project (the 21 keys of ux.md §1.8). The
 * words live in `projects/{en,ar,he}.json`, the dictionary's own key paths, only the strings that change, laid over it as
 * the business terms are (BusinessTerms.tsx). With the switch off no overlay applies and the portal reads exactly as before.
 */
const OVERLAYS: Record<Language, Dictionary> = { en, ar, he };

export function useProjectsTerms(): boolean {
  return useMeOrNull()?.user.features.includes(PROJECTS_FEATURE) === true;
}

export function ProjectsTermsOverlay({ children }: { children: ReactNode }) {
  return (
    <I18nOverlay overlays={OVERLAYS} active={useProjectsTerms()}>
      {children}
    </I18nOverlay>
  );
}
