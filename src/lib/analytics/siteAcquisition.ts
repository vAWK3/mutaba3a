import { sanitizeSiteAcquisition, type SiteAcquisition, type SiteFrom, type SiteLang, type SiteTool } from '../../../server/src/analytics/site-acquisition';
import type { Referral } from './refKind';

export { sanitizeSiteAcquisition, SITE_AI_SOURCES, SITE_REF_KINDS, type SiteAcquisition, type SiteFrom, type SiteTool } from '../../../server/src/analytics/site-acquisition';

/**
 * MUT-2266 (epic MUT-2248, ADR-703): the site page that brought a sign-up, cookieless and with no banner. The website
 * writes it into its links to the portal as query parameters (enums only); the portal takes them off the address at
 * its start and keeps them in `sessionStorage` for this tab only (never a cookie, never `localStorage`), and the
 * sign-up sends them as `acquisition`, then forgets them. The server is the authority on the lists
 * (server/src/analytics/site-acquisition.ts, pure); a bad value is dropped here and there.
 *
 * The site's language rides as `site_lang`, apart from `lang` (the portal's interface language, which falls back to
 * English while the portal's Hebrew is off, MUT-686).
 */
const PARAMS = { from: 'from', tool: 'tool', lang: 'site_lang', ref_kind: 'ref_kind', ai_source: 'ai_source', utm_campaign: 'utm_campaign' } as const;
const STORAGE_KEY = 'mtb3a.siteAcquisition';

export interface SiteLinkInput {
  from: SiteFrom;
  lang: SiteLang;
  referral: Referral;
  tool?: SiteTool;
  /** utm_campaign of the visit's own link, when it is one of ours. */
  campaign?: string | null;
}

/** The query (no `?`) a site link into the portal carries; empty when the input doesn't pass the lists. */
export function siteAcquisitionQuery(input: SiteLinkInput): string {
  const acquisition = sanitizeSiteAcquisition({ from: input.from, lang: input.lang, tool: input.tool, utm_campaign: input.campaign ?? undefined, ...input.referral });
  if (!acquisition) return '';
  const params = new URLSearchParams();
  for (const [field, param] of Object.entries(PARAMS)) {
    const value = acquisition[field as keyof SiteAcquisition];
    if (value) params.set(param, value);
  }
  return params.toString();
}

/** `href` with the site's acquisition appended (it keeps its own query). */
export function withSiteAcquisition(href: string, input: SiteLinkInput): string {
  const query = siteAcquisitionQuery(input);
  if (!query) return href;
  return `${href}${href.includes('?') ? '&' : '?'}${query}`;
}

/** The validated acquisition a portal address carries, or null. */
export function siteAcquisitionOf(search: string): SiteAcquisition | null {
  const params = new URLSearchParams(search);
  const raw = Object.fromEntries(Object.entries(PARAMS).map(([field, param]) => [field, params.get(param) ?? undefined]));
  return sanitizeSiteAcquisition(raw);
}

interface LocationLike {
  pathname: string;
  search: string;
  hash: string;
}
interface HistoryLike {
  state: unknown;
  replaceState(data: unknown, unused: string, url?: string): void;
}
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function tabStorage(): StorageLike | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/**
 * At the portal's start, before the router reads the URL: keeps a site link's acquisition for this tab and takes the
 * parameters off the address (like `takeLinkedLanguage`), so a reload, a bookmark or a shared address never carries them.
 * Only `utm_campaign`'s value is kept, and only when it is ours; the other utm_* go too.
 */
export function takeSiteAcquisition(location: LocationLike = window.location, history: HistoryLike = window.history, storage: StorageLike | null = tabStorage()): SiteAcquisition | null {
  const params = new URLSearchParams(location.search);
  // `from` and `tool` are also the portal's own parameters (a report's first month, the carry-over's source): they
  // belong to the site only on a site link, which always says its language.
  const fromSite = params.has(PARAMS.lang);
  const named = [...Object.values(PARAMS), 'utm_source', 'utm_medium', 'utm_content'].filter((p) => params.has(p) && (fromSite || (p !== PARAMS.from && p !== PARAMS.tool)));
  if (named.length === 0) return null;
  const acquisition = siteAcquisitionOf(location.search);
  if (acquisition) {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(acquisition));
    } catch {
      // Storage off (a private window): the sign-up simply goes without it.
    }
  }
  for (const p of named) params.delete(p);
  const rest = params.toString();
  history.replaceState(history.state, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  return acquisition;
}

/** What this tab keeps for its sign-up, re-validated; null when nothing (or something unreadable) is kept. */
export function keptSiteAcquisition(storage: StorageLike | null = tabStorage()): SiteAcquisition | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw ? sanitizeSiteAcquisition(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** After the sign-up was accepted: nothing stays behind. */
export function forgetSiteAcquisition(storage: StorageLike | null = tabStorage()): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to forget.
  }
}
