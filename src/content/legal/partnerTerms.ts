import type { LegalLanguage } from './language';
import type { TermsText } from './terms';

/**
 * MUT-585 (epic MUT-579): the partner program's terms, one frozen file per version and language
 * (`partner-terms/<YYYY-MM-DD>.<ar|en|he>.json`, the shape of the terms of service). A new text is a new version: the
 * server's CURRENT_PARTNER_TERMS names it and pins each file's sha256 (`partner-terms.test.ts` keeps the two in step),
 * and every partner accepts it again. The site renders Arabic and English; Hebrew is kept for the review.
 */
/**
 * MUT-1065: the hashed file holds the wording only. Whether it is in force (the draft line, or "In force from <date>") is
 * the API's status, rendered by the page, so the operator making it final never changes the file or its fingerprint.
 */
export type PartnerTermsText = Omit<TermsText, 'updated'>;

const FILES = import.meta.glob<{ default: PartnerTermsText }>('./partner-terms/*.json');

/** The newest version, which `/partner-terms` shows. */
export const LATEST_PARTNER_TERMS_VERSION: string =
  [...new Set(Object.keys(FILES).map((path) => /(\d{4}-\d{2}-\d{2})\./.exec(path)?.[1] ?? ''))].filter(Boolean).sort().reverse()[0] ?? '';

/** The latest text in `language`; null when there is none. */
export async function loadPartnerTerms(language: LegalLanguage): Promise<PartnerTermsText | null> {
  const load = FILES[`./partner-terms/${LATEST_PARTNER_TERMS_VERSION}.${language}.json`];
  return load ? (await load()).default : null;
}
