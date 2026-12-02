/**
 * MUT-585 (epic MUT-579): the partner program's terms a partner accepts before his link is shown.
 *
 * The text is the website's frozen file `src/content/legal/partner-terms/<version>.<locale>.json`, served at
 * `/partner-terms`. These are its sha256 fingerprints, pinned to the files by `scripts/__tests__/partner-terms.test.ts`, so
 * an acceptance ties to the exact words (the way `CURRENT_TERMS` does for the terms of service). A new text is a new
 * version: every partner accepts it again. Versions are ISO dates.
 *
 * DRAFT: the text is awaiting legal review (`docs/legal/`, MUT-585). Its edits move the pins until the version is released.
 */
export const PARTNER_TERMS_LOCALES = ['ar', 'en', 'he'] as const;
export type PartnerTermsLocale = (typeof PARTNER_TERMS_LOCALES)[number];

export const CURRENT_PARTNER_TERMS: { version: string; sha256: Readonly<Record<PartnerTermsLocale, string>> } = {
  version: '2026-12-02',
  sha256: {
    ar: '5cc6675d7466f4312aa8906e452cd5be919e8fabbcec0d9cec1fe9d2e6daa11f',
    en: 'f014cc55320d6abc7ad741ba628bfb833ca285787a8b0e5fbe55e85fd84358aa',
    he: '49bc88f62b03d601e190c16806b2cc28a9f139db5dfbcccdafe8f13a863f7c30',
  },
};

/** The same rule as the terms of service: a person has accepted when their latest version is the current one or newer. */
export function partnerTermsAccepted(latestVersion: string | null, currentVersion: string = CURRENT_PARTNER_TERMS.version): boolean {
  return latestVersion !== null && latestVersion >= currentVersion;
}
