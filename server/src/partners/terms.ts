/**
 * MUT-585 (epic MUT-579): the partner program's terms a partner accepts before his link is shown.
 *
 * The text is the website's frozen file `src/content/legal/partner-terms/<version>.<locale>.json`, served at
 * `/partner-terms`. These are its sha256 fingerprints, pinned to the files by `scripts/__tests__/partner-terms.test.ts`, so
 * an acceptance ties to the exact words (the way `CURRENT_TERMS` does for the terms of service). A new text is a new
 * version: every partner accepts it again. Versions are ISO dates.
 *
 * MUT-1065: whether a version is in force is not in the text. The hashed files hold the wording only; the status (DRAFT
 * until the operator marks the version final in the console, with no deploy) lives in `partner_terms_status_changes` and
 * reaches /partner-terms through the public GET /v1/partner-terms. Making it final therefore never moves these pins. A
 * changed wording (the adviser's edits) is a normal release: a new version (a new date), new files, new pins, DRAFT again
 * until the operator marks it final, and every partner accepts it again.
 */
import type { PartnerTermsState, PartnerTermsStatusRecord } from '../repositories/ports.js';

export const PARTNER_TERMS_LOCALES = ['ar', 'en', 'he'] as const;
export type PartnerTermsLocale = (typeof PARTNER_TERMS_LOCALES)[number];

export const CURRENT_PARTNER_TERMS: { version: string; sha256: Readonly<Record<PartnerTermsLocale, string>> } = {
  version: '2026-12-02',
  sha256: {
    ar: '3a79779a7a90d8409f91d64f59a585696f54eeedea830290603a266d911e269f',
    en: '13db8a3b187ca694c913f67d575a6c2f9ba775cefb8cd6547ebed6b4ac5cdbf6',
    he: 'a1c9d4a48693856f3bac61c9e6c613e3096005fb79929857b85484db5f8033f9',
  },
};

/** The same rule as the terms of service: a person has accepted when their latest version is the current one or newer. */
export function partnerTermsAccepted(latestVersion: string | null, currentVersion: string = CURRENT_PARTNER_TERMS.version): boolean {
  return latestVersion !== null && latestVersion >= currentVersion;
}

/** MUT-1065: the current version's status as the API shows it. */
export interface PartnerTermsStatusView {
  version: string;
  state: PartnerTermsState;
  /** When the operator made it final; null while DRAFT. */
  finalAt: Date | null;
}

/**
 * MUT-1065: FINAL only when the latest status row says so for these exact texts: a row made final for other fingerprints
 * (a text edited under the same version, which the release rules forbid) reads as DRAFT, so nobody accepts unseen words.
 */
export function partnerTermsStatusOf(row: PartnerTermsStatusRecord | null, current: typeof CURRENT_PARTNER_TERMS = CURRENT_PARTNER_TERMS): PartnerTermsStatusView {
  const final = row !== null && row.termsVersion === current.version && row.state === 'FINAL' && PARTNER_TERMS_LOCALES.every((l) => row.textSha256[l] === current.sha256[l]);
  return { version: current.version, state: final ? 'FINAL' : 'DRAFT', finalAt: final ? row.createdAt : null };
}
