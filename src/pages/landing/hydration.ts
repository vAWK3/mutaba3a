import { startingLanguage } from '../../lib/i18n/context';
import { legalLanguageOf } from '../../content/legal/language';
import { LANDING_DEFAULT_LANGUAGE } from './LandingProviders';
import { ROOT_LANGUAGE } from './seo/languages';
import type { LandingPageAddress } from './marketingPath';

/** Where `src/main.tsx` records how React took over the page, for the prerender's hydration check (MUT-1043). */
export const MOUNT_ATTR = 'data-mount';
export type WebsiteMount = 'hydrated' | 'mismatch' | 'rendered';

const LEGAL_ROUTES = new Set(['/privacy', '/terms', '/terms/:version', '/partner-terms']);

/**
 * Whether this visit's first render matches the prerendered page, so React can hydrate it (MUT-1043). The
 * prerender knows no stored language and no query string: a root page for a visitor who chose English, or a
 * legal page opened with `?lang`, renders differently and mounts fresh (the address moves to its language anyway).
 * Help pages take their language from the URL alone.
 */
export function hydratesCleanly(address: LandingPageAddress, search: string, chosenLanguage: typeof startingLanguage = startingLanguage): boolean {
  if (address.route === '/help' || address.route === '/help/:slug') return true;
  // MUT-2020, 2021, 2022: the tools, features and blog pages take their language from the URL alone too
  if (/^\/(tools|features|blog)(\/:slug)?$/.test(address.route)) return true;
  if (LEGAL_ROUTES.has(address.route) && legalLanguageOf(search) !== null) return false;
  if (address.language !== ROOT_LANGUAGE) return true;
  return chosenLanguage(LANDING_DEFAULT_LANGUAGE, undefined) === LANDING_DEFAULT_LANGUAGE;
}
