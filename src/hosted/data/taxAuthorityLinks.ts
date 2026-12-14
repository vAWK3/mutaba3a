import type { TrackChoice } from './taxIdentityRules';

/**
 * MUT-1948 (Basel, 2026-12-14): the Israel Tax Authority's own page for each income-tax track, opened from the (i) beside
 * the choice (in place of the two explainer lines). One place to change if gov.il moves a page.
 */
export const TRACK_INFO_URL: Readonly<Record<TrackChoice, string>> = {
  // Individuals and business owners who are not a company: the annual report (Form 1301).
  REGULAR: 'https://www.gov.il/he/departments/topics/annual-reports-1301/govil-landing-page',
  // The small business owner (בעל עסק זעיר) reform: no full annual report.
  SMALL_BUSINESS: 'https://www.gov.il/he/departments/topics/income-tax-small-business-owner-24/govil-landing-page',
};
