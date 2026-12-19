/**
 * MUT-2266 (epic MUT-2248, ADR-703): which site page brought a sign-up, cookieless. The website's links into the portal
 * carry these as query parameters; the portal keeps them for the sign-up tab and sends them with POST /v1/signups; the
 * SIGNUP link and then the account keep only what passes here. Enums only: never a referrer, a URL, a path, an IP or
 * free text. Pure and import-free, so the portal and the site read the same lists (src/lib/analytics/siteAcquisition.ts).
 */
export const SITE_FROM = ['home', 'tool', 'feature', 'blog', 'help', 'answer', 'places'] as const;
export type SiteFrom = (typeof SITE_FROM)[number];
export const SITE_LANGS = ['ar', 'en', 'he'] as const;
export type SiteLang = (typeof SITE_LANGS)[number];
/** The site's calculators (`landing_tool_viewed.tool`). */
export const SITE_TOOLS = ['vat', 'due_date'] as const;
export type SiteTool = (typeof SITE_TOOLS)[number];
/** The same lists as src/lib/analytics/refKind.ts (MUT-2265); a root test keeps them equal. */
export const SITE_REF_KINDS = ['search', 'ai', 'social', 'site', 'direct', 'other'] as const;
export type SiteRefKind = (typeof SITE_REF_KINDS)[number];
export const SITE_AI_SOURCES = ['chatgpt', 'perplexity', 'gemini', 'copilot', 'claude', 'other'] as const;
export type SiteAiSource = (typeof SITE_AI_SOURCES)[number];
/** Our own campaign slugs (src/content/download-config.ts StoreCampaign); any other utm_campaign is dropped. */
export const SITE_CAMPAIGNS = ['mutaba3a-landing', 'mutaba3a-portal', 'mutaba3a-site-tool', 'mutaba3a-site-feature', 'mutaba3a-site-blog'] as const;
export type SiteCampaign = (typeof SITE_CAMPAIGNS)[number];

export interface SiteAcquisition {
  from: SiteFrom;
  lang: SiteLang;
  ref_kind: SiteRefKind;
  /** Only with from=tool. */
  tool?: SiteTool;
  /** Only with ref_kind=ai. */
  ai_source?: SiteAiSource;
  utm_campaign?: SiteCampaign;
}

const pick = <T extends string>(values: readonly T[], value: unknown): T | undefined =>
  typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : undefined;

/**
 * The validated shape, or null when `from`, `lang` or `ref_kind` is missing or unknown. An optional field that is not on
 * its list (or doesn't belong: a tool off a tool page, an assistant without ref_kind=ai) is dropped; unknown keys are
 * dropped. Nothing here ever throws: a bad value never costs the person their sign-up.
 */
export function sanitizeSiteAcquisition(raw: unknown): SiteAcquisition | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const from = pick(SITE_FROM, input.from);
  const lang = pick(SITE_LANGS, input.lang);
  const refKind = pick(SITE_REF_KINDS, input.ref_kind);
  if (!from || !lang || !refKind) return null;
  const tool = from === 'tool' ? pick(SITE_TOOLS, input.tool) : undefined;
  const aiSource = refKind === 'ai' ? pick(SITE_AI_SOURCES, input.ai_source) : undefined;
  const campaign = pick(SITE_CAMPAIGNS, input.utm_campaign);
  return { from, lang, ref_kind: refKind, ...(tool ? { tool } : {}), ...(aiSource ? { ai_source: aiSource } : {}), ...(campaign ? { utm_campaign: campaign } : {}) };
}

/**
 * `site_signup_attributed`'s properties (docs/analytics/events.json serverEvents): the stored enums, nothing else. The
 * contract's enum values are snake_case, so the campaign slug travels as `mutaba3a_site_tool`.
 */
export function siteSignupEventProperties(acquisition: SiteAcquisition): Record<string, string> {
  const { utm_campaign: campaign, ...rest } = acquisition;
  return { ...rest, ...(campaign ? { utm_campaign: campaign.replaceAll('-', '_') } : {}) };
}

export const SITE_SIGNUP_EVENT = 'site_signup_attributed';

// ---- MUT-2268: the leads summary and the weekly pulse line -------------------------------------------------------

/** One site-attributed account, as the summary counts it: no id, no name, no address. */
export interface SiteSignupFact {
  acquisition: SiteAcquisition;
  /** The account issued its first document (a DOCUMENT_ISSUED usage event). */
  documented: boolean;
  /** The account pays for a plan (a Stripe subscription that is active or past due; a trial is not paying). */
  paying: boolean;
}

/** Stripe statuses that mean the account pays now (a trial does not). */
export const PAYING_SUBSCRIPTION_STATUSES: readonly string[] = ['active', 'past_due'];

export type SiteSignupDimension = 'from' | 'tool' | 'lang' | 'ref_kind' | 'ai_source';
export const SITE_SIGNUP_DIMENSIONS: readonly SiteSignupDimension[] = ['from', 'tool', 'lang', 'ref_kind', 'ai_source'];

export interface SiteSignupBucket {
  value: string;
  signups: number;
  documented: number;
  paying: number;
}

export interface SiteSignupSummary {
  since: string;
  signups: number;
  documented: number;
  paying: number;
  /** Per dimension, the most sign-ups first, then by value. A dimension an account lacks (tool, ai_source) is not counted there. */
  by: Record<SiteSignupDimension, SiteSignupBucket[]>;
  /** Page kind + tool + language, the pulse line's "top" (e.g. `tool vat ar`). */
  pages: SiteSignupBucket[];
}

function bucketize(facts: readonly SiteSignupFact[], keyOf: (fact: SiteSignupFact) => string | undefined): SiteSignupBucket[] {
  const buckets = new Map<string, SiteSignupBucket>();
  for (const fact of facts) {
    const value = keyOf(fact);
    if (value === undefined) continue;
    const bucket = buckets.get(value) ?? { value, signups: 0, documented: 0, paying: 0 };
    bucket.signups += 1;
    if (fact.documented) bucket.documented += 1;
    if (fact.paying) bucket.paying += 1;
    buckets.set(value, bucket);
  }
  return [...buckets.values()].sort((a, b) => b.signups - a.signups || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
}

const pageOf = (a: SiteAcquisition) => [a.from, a.tool, a.lang].filter(Boolean).join(' ');

/** Counts only: the aggregate the operator endpoint answers and the pulse line reads. */
export function summarizeSiteSignups(facts: readonly SiteSignupFact[], since: string): SiteSignupSummary {
  const by = Object.fromEntries(SITE_SIGNUP_DIMENSIONS.map((d) => [d, bucketize(facts, (f) => f.acquisition[d])])) as Record<SiteSignupDimension, SiteSignupBucket[]>;
  return {
    since,
    signups: facts.length,
    documented: facts.filter((f) => f.documented).length,
    paying: facts.filter((f) => f.paying).length,
    by,
    pages: bucketize(facts, (f) => pageOf(f.acquisition)),
  };
}

/**
 * The weekly pulse line (MUT-2268 AC2): "Site sign-ups this week: 3 (top: tool vat ar 2, chatgpt 1)". The top page, and
 * the top AI assistant when any sign-up came from one. Operator-facing (English, like the rest of the Pulse).
 */
export function siteSignupsPulseLine(summary: Pick<SiteSignupSummary, 'signups' | 'pages' | 'by' | 'documented' | 'paying'>): string {
  if (summary.signups === 0) return 'Site sign-ups this week: 0';
  const top = [summary.pages[0], summary.by.ai_source[0]].filter((b): b is SiteSignupBucket => b !== undefined).map((b) => `${b.value} ${b.signups}`);
  return `Site sign-ups this week: ${summary.signups} (top: ${top.join(', ')}; first document ${summary.documented}, paying ${summary.paying})`;
}
