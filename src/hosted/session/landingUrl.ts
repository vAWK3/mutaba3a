import { create } from 'zustand';
import type { Language } from '../../lib/i18n/types';
import { localizedPath } from '../../pages/landing/seo/languages';

/**
 * Where a sign-out ends (MUT-2548): the website's home page in the person's language. The portal's build knows one
 * address on the website, `__HOSTED_OFFER_URL__`; its origin is the website's.
 */

/**
 * The landing's public /hosted page (MUT-188). A build-time value read at call time through a typeof guard (ADR-076):
 * the test runner defines none, so what needs it stays out there, and a test can stub the global.
 */
export function hostedOfferHref(): string {
  return typeof __HOSTED_OFFER_URL__ !== 'undefined' ? __HOSTED_OFFER_URL__ : '';
}

/** The website's home in `language` (`/`, `/en/`, `/he/`); null in a build that doesn't name the website. */
export function landingUrl(language: Language): string | null {
  const offer = hostedOfferHref();
  return offer ? new URL(localizedPath('/', language), offer).href : null;
}

/** True from the moment this tab leaves for the website: the root layout then shows no page, so no figure stays up while the browser navigates. */
export const useLeaving = create<{ leaving: boolean }>(() => ({ leaving: false }));

/** The navigation itself, replaceable in tests (jsdom has none). */
export const leaving = { replace: (url: string): void => window.location.replace(url) };

/** Leaves the portal for `url`, with no way Back to the page that was open. */
export function leaveFor(url: string): void {
  useLeaving.setState({ leaving: true });
  // Back may bring this page from the browser's memory as it was left: load it again, and the session check answers.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });
  leaving.replace(url);
}
