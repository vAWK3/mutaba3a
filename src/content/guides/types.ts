/**
 * MUT-674: one guide, as `src/content/guides/<id>.json` holds it. The same file serves the portal's drawer, the
 * website's help pages (MUT-678) and the phone (MUT-677), so it is plain JSON: no code, no i18n keys, copy inline.
 */

import type { HelpFeature } from './features';

/** Where a guide is shown: the portal's drawer, the phone app, the public website's help pages. */
export type GuideSurface = 'portal' | 'phone' | 'web';

/** A line in each language. Arabic and English are required; Hebrew is for the website's pages only (MUT-689, MUT-2262). */
export interface LocalizedText {
  ar: string;
  en: string;
  he?: string;
}

export interface GuideStep {
  text: LocalizedText;
  /** A scene name from `assets/illustrations/source/` (the plain name; the `-rtl` drawing is picked by direction). Left out only by a phone-only guide whose picture is not drawn (MUT-2608). */
  scene?: string;
}

export interface GuideSource {
  /** https only: a guide never links to a page that can run script or downgrade the connection. */
  url: string;
  label: LocalizedText;
  /** ISO date (`YYYY-MM-DD`) a person last checked the page against this guide. Required for a Tax Authority (gov.il) page: no rule shows without its source and review date (MUT-1243). */
  reviewedAt?: string;
}

export interface Guide {
  /** The file's name without `.json`: the `?guide=` value and the analytics value. */
  id: string;
  surfaces: GuideSurface[];
  /** The features this guide explains: what the portal's "?" Help drawer lists for a page or a drawer (MUT-1243). */
  features?: HelpFeature[];
  title: LocalizedText;
  lead: LocalizedText;
  /** Left out only by a phone-only guide whose picture is not drawn (MUT-2608). */
  hero?: string;
  steps: GuideStep[];
  note?: LocalizedText;
  /** What to do when it goes wrong: one or two lines, shown after the note. */
  ifStuck?: LocalizedText;
  source?: GuideSource;
  /**
   * `on-request`: on the website the page says the feature is available on request (invoicing is per-account until
   * MUT-736). The portal ignores it, it already gates by account. Removed from the file when the feature is for everyone.
   */
  availability?: 'on-request';
}
