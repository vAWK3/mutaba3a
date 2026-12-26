/**
 * MUT-692 (plans T1, T2): the help centre's content format. One file per page, `src/content/help/pages/<slug>.json`,
 * every language inside (ADR-377 §5). The build reads only these files; the Markdown drafts in `content/help/` are
 * converted into them by hand. Type imports only, so `node --test` loads it as is.
 */

/** The help centre's languages: Arabic first, Hebrew only under /he/help (MUT-682, MUT-692). */
export type HelpLanguage = 'ar' | 'en' | 'he';

/** Arabic and English always; Hebrew exactly when the page lists it. */
export interface HelpText {
  ar: string;
  en: string;
  he?: string;
}

/** `howto`: a guide file from `src/content/guides` (MUT-678), not a page file. */
export type HelpPageType = 'explainer' | 'qa' | 'howto';
export type HelpCluster = 'allocation' | 'documents' | 'receipts';
export type HelpStatus = 'draft' | 'published';

/** The only place a threshold or an amount may appear: dated, attributed to the authority, linked to its source. */
export interface DatedRule {
  kind: 'dated-rule';
  text: HelpText;
  /** YYYY-MM-DD: the date the rule is stated as of. */
  asOf: string;
  /** One of the page's `sources[].url`. */
  source: string;
}

export type HelpBlock =
  | { kind: 'h2'; text: HelpText }
  | { kind: 'p'; text: HelpText }
  | { kind: 'list'; ordered?: boolean; items: HelpText[] }
  | { kind: 'note'; text: HelpText }
  | DatedRule;

export interface HelpQuestion {
  q: HelpText;
  a: HelpText;
}

export interface HelpSource {
  /** https, on an allow-listed authority host (gov.il). */
  url: string;
  label: HelpText;
  authority: 'tax-authority' | 'other';
}

/** What a how-to page adds: the guide's hero and ordered steps, its note and what to do when stuck (MUT-678). */
export interface HelpHowTo {
  /** Guide scene names (`guide-tax-hero`, `guide-tax-1`): decoration, drawn per direction. */
  hero?: string;
  steps: Array<{ text: HelpText; scene?: string }>;
  note?: HelpText;
  ifStuck?: HelpText;
  /** `on-request`: the page says the feature is available on request (invoicing is per-account until MUT-736). */
  availability?: 'on-request';
}

export interface HelpPage {
  slug: string;
  type: HelpPageType;
  cluster: HelpCluster;
  status: HelpStatus;
  /** The languages the page is written in, Arabic first. */
  languages: HelpLanguage[];
  title: HelpText;
  description: HelpText;
  /** The one-sentence answer, first on the page. */
  lead: HelpText;
  blocks: HelpBlock[];
  /** Q and A pages only: each question gets its own anchor (#q1…). */
  qa?: HelpQuestion[];
  sources: HelpSource[];
  /** A page that states a tax rule: it shows its last-reviewed date (MUT-698) and cannot publish without a review. */
  citesRule: boolean;
  /** Other help pages, by slug; a slug not published in the page's language is left out of the rail. */
  related: string[];
  /** How-to pages only (type `howto`): built from the guide file, `blocks` is empty. */
  howto?: HelpHowTo;
}

/** One recorded review (MUT-698, `src/content/help/reviews.json`, append-only). */
export interface HelpReview {
  page: string;
  languages: HelpLanguage[];
  date: string;
  reviewer: string;
  ticket: string;
  note: string;
  /**
   * MUT-2272 (epic MUT-2250, ADR-661): an entry pulled from the review desk (scripts/reviews/pull.mjs) carries the
   * approval it comes from, the approved version's hash and the name and professional title the reviewer consented to
   * show. From REVIEW_DECISION_CUTOFF on, every entry must.
   */
  decisionId?: string;
  versionHash?: string;
  reviewerName?: Partial<Record<HelpLanguage, string>>;
  reviewerTitle?: Partial<Record<HelpLanguage, string>>;
}
